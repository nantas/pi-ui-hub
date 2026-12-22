import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { call, events } from '../src/client.ts';
import { ensureDaemon } from '../src/daemon/bootstrap.ts';
import { startServer } from '../src/daemon/server.ts';
import { readJson } from '../src/daemon/store.ts';
import type { DaemonInfo, Summary } from '../src/protocol.ts';
import { alive, eventually, isolate, post, publish, snapshot } from './helpers.ts';

const limits = { timeout: 15000 };

test('concurrent bootstrap reclaims a dead lock, detaches once and survives the original clients', limits, async t => {
  const home = isolate(t);
  writeFileSync(join(home, 'daemon.lock'), JSON.stringify({ pid: 2147483647, createdAt: 0 }));
  const client = async () => {
    const result = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', `
      import { ensureDaemon } from './src/daemon/bootstrap.ts';
      const info = await ensureDaemon();
      console.log(JSON.stringify([info.pid, info.port]));
    `], { timeout: 12000 });
    return JSON.parse(result.stdout);
  };
  const [a, b] = await Promise.all([client(), client()]);
  assert.deepEqual(a, b);
  const file = join(home, 'daemon.json');
  assert.equal(statSync(file).mode & 0o777, 0o600);
  const info = readJson<DaemonInfo>(file)!;
  assert.deepEqual(a, [info.pid, info.port]);
  assert.ok(alive(info.pid));
  assert.deepEqual(await ensureDaemon(), info);
  assert.equal((await (await fetch(info.localUrl + '/api/health')).json()).pid, info.pid);
  assert.equal((await publish(info, 'B')).status, 'published');
});

test('an unresponsive live owner cannot be replaced by a second writer', limits, async t => {
  const home = isolate(t);
  const owner = await ensureDaemon();
  process.kill(owner.pid, 'SIGSTOP');
  const resume = setTimeout(() => process.kill(owner.pid, 'SIGCONT'), 3200);
  try {
    const result = await ensureDaemon();
    assert.equal(result.pid, owner.pid);
    assert.equal(readJson<DaemonInfo>(join(home, 'daemon.json'))?.pid, owner.pid);
  } finally {
    clearTimeout(resume);
    process.kill(owner.pid, 'SIGCONT');
    if (readJson<DaemonInfo>(join(home, 'daemon.json'))?.pid !== owner.pid) {
      process.kill(owner.pid, 'SIGTERM');
      await eventually(() => !alive(owner.pid));
    }
  }
});

test('busy configured port falls back and persists, while an explicit pin fails', limits, async t => {
  const home = isolate(t);
  const busy = await startServer();
  t.after(busy.stop);
  process.env.PI_UI_HUB_PORT = String(busy.info.port);
  await assert.rejects(startServer(), { code: 'EADDRINUSE' });
  delete process.env.PI_UI_HUB_PORT;
  const path = join(home, 'config.json');
  writeFileSync(path, JSON.stringify({ preferredPort: busy.info.port }));
  const other = await startServer();
  t.after(other.stop);
  assert.notEqual(other.info.port, busy.info.port);
  assert.equal(readJson<{ preferredPort: number }>(path)?.preferredPort, other.info.port);
});

test('identical card IDs stay isolated and only the owner receives a commit', limits, async t => {
  isolate(t);
  const { info, stop } = await startServer();
  t.after(stop);
  const a = await publish(info, 'A');
  const b = await publish(info, 'B');
  assert.notEqual(a.uid, b.uid);
  assert.equal((await publish(info, 'A', { title: 'Revised' })).uid, a.uid);
  const streamA = events(info, 'A', t.signal);
  const streamB = events(info, 'B', t.signal);
  for (const stream of [streamA, streamB]) {
    assert.equal((await stream.next()).value?.data.pendingDecisions, 1);
  }
  const response = await post(info, a.uid, { committedState: { day: 7 }, note: 'Ship' });
  assert.equal(response.status, 200);
  assert.equal((await streamA.next()).value?.data.pendingDecisions, 0);
  const event = (await streamA.next()).value!;
  assert.equal(event.event, 'card.committed');
  assert.equal(event.data.sessionId, 'A');
  assert.equal(event.data.title, 'Revised');
  assert.deepEqual(event.data.committedState, { day: 7 });
  assert.equal((await post(info, a.uid, {})).status, 409);
  // A subsequent B-only update is a barrier: any leaked A event would precede it.
  await publish(info, 'B', { cardId: 'notes', kind: 'brief' });
  const marker = (await streamB.next()).value!;
  assert.equal(marker.event, 'session.summary');
  assert.equal(marker.data.pendingDecisions, 1);
  assert.equal(marker.data.unreadBriefs, 1);
  await Promise.all([streamA.return(undefined), streamB.return(undefined)]);
});

test('offline decisions and dismissals replay in order across restart until individually acknowledged', limits, async t => {
  const home = isolate(t);
  const first = await startServer();
  const ids = [];
  try {
    for (const action of ['commit', 'dismiss']) {
      const card = await publish(first.info, 'A');
      const response = await post(first.info, card.uid, { action, committedState: { choice: action } });
      const result = await response.json();
      assert.match(result.message, /Queued.*Session A/);
      assert.equal(result.deliveryStatus, 'pending_delivery');
      assert.equal(snapshot(home, result.commitId).deliveryStatus, 'pending_delivery');
      ids.push(result.commitId);
    }
  } finally { await first.stop(); }
  const { info, stop } = await startServer();
  t.after(stop);
  const stream = events(info, 'A', t.signal);
  assert.equal((await stream.next()).value?.event, 'session.summary');
  const commits = [(await stream.next()).value!, (await stream.next()).value!];
  assert.deepEqual(commits.map(e => e.data.commitId), ids);
  assert.deepEqual(commits.map(e => e.data.action), ['commit', 'dismiss']);
  assert.deepEqual(commits.map(e => e.data.commitSeq), [1, 2]);
  await stream.return(undefined);
  for (const id of ids) assert.equal(snapshot(home, id).deliveryStatus, 'pending_delivery');
  await call(info, `/api/commits/${ids[0]}/ack`, {});
  assert.equal(snapshot(home, ids[0]).deliveryStatus, 'delivered');
  const reconnect = events(info, 'A', t.signal);
  await reconnect.next();
  assert.equal((await reconnect.next()).value!.data.commitId, ids[1]);
  await call(info, `/api/commits/${ids[1]}/ack`, {});
  assert.equal(snapshot(home, ids[1]).deliveryStatus, 'delivered');
  await reconnect.return(undefined);
  assert.equal((await call<Summary>(info, '/api/sessions/A/summary')).pendingDecisions, 0);
});
