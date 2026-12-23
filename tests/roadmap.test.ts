import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { join } from 'node:path';
import fs, { rmSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { normalizeRemote } from '../src/remote.ts';
import { call, events } from '../src/client.ts';
import { startServer } from '../src/daemon/server.ts';
import { atomicWrite, openStore, readJson } from '../src/daemon/store.ts';
import type { Card, Task } from '../src/protocol.ts';
import { isolate, post, publish } from './helpers.ts';

const path = '/api/sessions/A/task';
const initial = { action: 'set', cwd: '/demo', goal: 'Ship', background: 'Release', constraints: ['No downtime'],
  plan: [{ id: 'build', title: 'Build', status: 'working' }, { id: 'deploy', title: 'Deploy', status: 'pending' }] };

// Fail only the canonical rename, even when tests run as a privileged user.
function failWrites(t: TestContext, dir: string) {
  const rename = fs.renameSync;
  const spy = t.mock.method(fs, 'renameSync', (from: fs.PathLike, to: fs.PathLike) => {
    if (String(to).startsWith(dir + '/')) throw Object.assign(new Error('Read-only directory'), { code: 'EACCES' });
    rename(from, to);
  });
  syncBuiltinESMExports();
  return () => { spy.mock.restore(); syncBuiltinESMExports(); };
}

test('a durable answer is accepted and delivered exactly once per live submission even if the card write fails', { timeout: 15000 }, async t => {
  const home = isolate(t);
  const { info, stop } = await startServer();
  const { uid } = await publish(info, 'A');
  const stream = events(info, 'A', t.signal);
  await stream.next();
  try {
    const allowReceipts = failWrites(t, join(home, 'commits'));
    try { assert.equal((await post(info, uid, { note: 'Failed' })).status, 500); }
    finally { allowReceipts(); }
    const allowCards = failWrites(t, join(home, 'cards'));
    try {
      const response = await post(info, uid, { note: 'Accepted' });
      assert.equal(response.status, 200);
      assert.equal((await stream.next()).value!.data.pendingDecisions, 0);
      assert.equal((await stream.next()).value!.data.note, 'Accepted');
      assert.equal((await post(info, uid, { note: 'Duplicate' })).status, 409);
      assert.equal((await (await fetch(`${info.localUrl}/cards/${uid}`)).text()).includes('Accepted'), true);
    } finally { allowCards(); }
  } finally { await stream.return(undefined); await stop(); }
  const restarted = openStore(home);
  assert.equal(restarted.list()[0].status, 'committed');
  assert.deepEqual([...restarted.pending.values()].map(r => r.note), ['Accepted']);
  assert.equal(restarted.detail(uid)?.answer?.note, 'Accepted');
});

test('durable ACK immediately updates list and detail, retry repairs disk without replay', { timeout: 15000 }, t => {
  const home = isolate(t);
  const store = openStore(home);
  store.task('A', initial);
  const card = store.publish({ sessionId: 'A', cwd: '/demo', cardId: 'x', title: 'Ask', kind: 'decision', summaryMarkdown: 'Ask', html: 'Ask' })!;
  const receipt = store.commit(card, 'commit', {}, 'Yes');
  store.task('A', { action: 'complete' });
  assert.equal(store.list()[0].deliveryStatus, 'pending_delivery');
  const allowCards = failWrites(t, join(home, 'cards'));
  try {
    store.ack(receipt.commitId);
    assert.equal(store.pending.size, 0);
    assert.equal(store.list()[0].deliveryStatus, 'delivered');
    assert.equal(store.detail(card.uid)?.card.archived, true);
    assert.throws(() => store.commit(card, 'commit', {}, 'Again'), /resolved/);
  } finally { allowCards(); }
  store.ack(receipt.commitId);
  assert.equal(readJson<Card>(join(home, 'cards', card.uid + '.json'))?.archived, true);
  assert.equal(openStore(home).pending.size, 0);
});

test('ordinary progress preserves manual session archive across restart', { timeout: 15000 }, t => {
  const home = isolate(t);
  const store = openStore(home);
  store.archiveSession(store.task('A', initial), true);
  assert.equal(store.task('A', { action: 'update', activity: 'Built' }).archived, true);
  assert.equal(openStore(home).tasks.get('A')?.archived, true);
});

test('task writes require auth, validate steps and guard concurrent revisions', { timeout: 15000 }, async t => {
  isolate(t);
  const { info, stop } = await startServer();
  t.after(stop);
  for (const method of ['GET', 'POST']) assert.equal((await fetch(info.localUrl + path, { method })).status, 401);
  const task = (args?: object) => call<{ task: Task | null }>(info, path, args && { cwd: '/demo', ...args });
  assert.equal((await task()).task, null);
  for (const plan of [[], [...initial.plan, initial.plan[0]], [{ ...initial.plan[0], status: 'bad' }]]) {
    await assert.rejects(task({ ...initial, plan }), /400/);
  }
  const first = (await task(initial)).task!;
  const second = (await task({ action: 'update', revision: first.revision, steps: [{ id: 'build', status: 'done' }], activity: 'Built' })).task!;
  assert.deepEqual(second.constraints, initial.constraints);
  assert.deepEqual(second.plan[1], initial.plan[1]);
  await assert.rejects(task({ action: 'complete', revision: first.revision }), /409/);
  assert.deepEqual((await task({ action: 'update', plan: [initial.plan[1]] })).task?.plan, [initial.plan[1]]);
});

test('completion waits for resolution and delivery, restore survives restart and republishing preserves answers', { timeout: 15000 }, async t => {
  const home = isolate(t);
  const { info, stop } = await startServer();
  const card = (uid: string) => readJson<Card>(join(home, 'cards', uid + '.json'))!;
  const archive = (uid: string, revision: string, op = 'archive', origin = info.localUrl) => fetch(`${info.localUrl}/api/cards/${uid}/${op}`, {
    method: 'POST', headers: { origin }, body: JSON.stringify({ revision }),
  });
  let uid: string, revision: string, brief: string;
  try {
    await call(info, path, initial);
    uid = (await publish(info, 'A')).uid;
    brief = (await publish(info, 'A', { cardId: 'notes', kind: 'brief' })).uid;
    revision = card(uid).revision;
    await call(info, path, { action: 'complete', cwd: '/demo', activity: 'Shipped' });
    assert.equal(card(uid).publicationTask?.goal, 'Ship');
    assert.equal((await archive(uid, revision)).status, 409);
    assert.equal((await archive(brief, card(brief).revision)).status, 409);
    const { commitId } = await (await post(info, uid, { revision, committedState: { answer: 7 }, note: 'Later' })).json();
    assert.equal((await archive(uid, revision)).status, 409);
    await call(info, `/api/commits/${commitId}/ack`, {});
    assert.ok(card(uid).archived);
    await post(info, brief, {}, 'read');
    assert.ok(card(brief).archived);
    assert.equal((await archive(brief, card(brief).revision, 'restore', 'null')).status, 403);
    assert.equal((await archive(brief, revision, 'restore')).status, 409);
    assert.equal((await archive(brief, card(brief).revision, 'restore')).status, 200);
    await publish(info, 'A', { html: '<p>New</p>' });
    assert.equal((await post(info, uid, { revision })).status, 409);
  } finally { await stop(); }
  rmSync(join(home, 'index'), { recursive: true, force: true });
  const store = openStore(home);
  assert.equal(store.cards.get(uid)?.status, 'pending');
  assert.equal(store.cards.get(brief)?.status, 'read');
  assert.ok(!store.cards.get(brief)?.archived);
  assert.equal(store.cards.get(uid)?.html, undefined);
  const old = store.detail(uid, revision)!;
  assert.equal(old.card.html, '<p>Choose a day</p>');
  assert.equal(old.answer?.note, 'Later');
  assert.deepEqual(old.answer?.committedState, { answer: 7 });
  assert.equal(old.task?.status, 'done');
  assert.equal(store.pending.size, 0);
});

test('a late ACK cannot resolve the new publication and close after completion archives only its revision', { timeout: 15000 }, async t => {
  const home = isolate(t);
  const { info, stop } = await startServer();
  t.after(stop);
  await call(info, path, initial);
  const { uid } = await publish(info, 'A');
  const card = () => readJson<Card>(join(home, 'cards', `${uid}.json`))!;
  const first = card();
  const { commitId } = await (await post(info, uid, { revision: first.revision, note: 'More work' })).json();
  assert.equal((await call<{ task: Task }>(info, path)).task.status, 'working');
  await publish(info, 'A', { title: 'Again' });
  await call(info, path, { action: 'complete' });
  await call(info, `/api/commits/${commitId}/ack`, {});
  assert.notEqual(card().revision, first.revision);
  assert.equal(card().status, 'pending');
  assert.ok(!card().archived);
  assert.equal(card().deliveryStatus, undefined);
  await publish(info, 'A', { action: 'close' });
  assert.ok(card().archived);
  assert.equal(card().status, 'closed');
});

test('legacy records recover from stale metadata and warm listing skips card bodies and delivered receipts', { timeout: 15000 }, async t => {
  const home = isolate(t);
  const { info, stop } = await startServer();
  let uid: string, revision: string, commitId: string;
  try {
    ({ uid } = await publish(info, 'legacy'));
    const cardFile = join(home, 'cards', `${uid}.json`);
    const old = readJson<Card>(cardFile)!;
    revision = old.revision;
    ({ commitId } = await (await post(info, uid, { note: 'Legacy answer' })).json());
    await call(info, `/api/commits/${commitId}/ack`, {});
    // Simulate the old format and a shutdown between the receipt and card renames.
    const receiptFile = join(home, 'commits', `${commitId}.json`);
    const receipt = readJson<Record<string, unknown>>(receiptFile)!;
    delete receipt.publication;
    atomicWrite(receiptFile, receipt);
    atomicWrite(cardFile, old);
  } finally { await stop(); }
  assert.equal(openStore(home).cards.get(uid)?.status, 'committed');
  const spy = t.mock.method(fs, 'readFileSync');
  syncBuiltinESMExports();
  try {
    const warm = openStore(home);
    assert.equal(warm.list()[0].deliveryStatus, 'delivered');
    assert.equal(warm.detail(uid, undefined, true)?.card.html, undefined);
    assert.ok(spy.mock.calls.length >= 2);
    for (const entry of spy.mock.calls) assert.match(String(entry.arguments[0]), /\/index\//);
    warm.publish({ sessionId: 'legacy', cardId: 'plan', title: 'New', kind: 'brief', cwd: '/demo', summaryMarkdown: 'New', html: 'New' });
    const history = warm.detail(uid, revision)!;
    assert.equal(history.answer?.note, 'Legacy answer');
    assert.equal(history.card.html, '<p>Choose a day</p>');
    assert.equal(history.card.publicationTask, undefined);
  } finally {
    spy.mock.restore();
    syncBuiltinESMExports();
  }
});

test('origin grouping strips credentials and retains only safe remote coordinates', () => {
  assert.equal(normalizeRemote('git@example.org:/srv/org/repo.git'), 'example.org/srv/org/repo');
  for (const value of ['git@example.org:org/repo.git', 'ssh://git@Example.org:22/org/repo',
    'https://user:token@example.org/org/repo.git?secret=1#key', 'example.org/org/repo']) {
    assert.equal(normalizeRemote(value), 'example.org/org/repo');
  }
  for (const value of ['/tmp/local', '../repo', 'file:///tmp/local', undefined, 'https://host']) {
    assert.equal(normalizeRemote(value), undefined);
  }
});

test('session archive requires current revision and same Origin, public stream contains invalidations only', { timeout: 15000 }, async t => {
  isolate(t);
  const { info, stop } = await startServer();
  t.after(stop);
  const stream = await fetch(`${info.localUrl}/api/public/events`, { signal: t.signal });
  const reader = stream.body!.pipeThrough(new TextDecoderStream()).getReader();
  assert.equal((await reader.read()).value, ': connected\n\n');
  const expectChange = async () => assert.equal((await reader.read()).value, 'event: inbox.changed\ndata: {}\n\n');
  const { task } = await call<{ task: Task }>(info, path, initial);
  await expectChange();
  const { uid } = await publish(info, 'A');
  await expectChange();
  const archive = (revision: string, origin?: string) => fetch(`${info.localUrl}/api/sessions/A/archive`, {
    method: 'POST', headers: origin ? { origin } : {}, body: JSON.stringify({ revision }),
  });
  assert.equal((await archive(task.revision)).status, 403);
  assert.equal((await archive(task.revision, info.localUrl)).status, 409);
  const { commitId } = await (await post(info, uid, { note: 'Private answer' })).json();
  await expectChange();
  assert.equal((await archive(task.revision, info.localUrl)).status, 409);
  await call(info, `/api/commits/${commitId}/ack`, {});
  await expectChange();
  assert.equal((await archive('old', info.localUrl)).status, 409);
  assert.equal((await archive(task.revision, info.localUrl)).status, 200);
  await expectChange();
  assert.equal((await call<{ task: Task }>(info, path)).task.archived, true);
  await reader.cancel();
});
