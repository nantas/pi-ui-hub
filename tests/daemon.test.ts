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

test('GET /open/:uid marks unread brief as read, pushes SSE updates, redirects to /cards/:uid, and leaves decisions pending', limits, async t => {
  isolate(t);
  const { info, stop } = await startServer();
  t.after(stop);
  const decisionOlder = await publish(info, 'A', { cardId: 'dec-1', kind: 'decision', title: 'Approve rollout' });
  await new Promise(resolve => setTimeout(resolve, 15));
  const briefOlder = await publish(info, 'A', { cardId: 'brief-1', kind: 'brief', title: 'Older summary' });
  await new Promise(resolve => setTimeout(resolve, 15));
  const briefNewer = await publish(info, 'A', { cardId: 'brief-2', kind: 'brief', title: 'Newer pipeline summary' });
  const decision = decisionOlder;
  const brief = briefNewer;

  // Decisions sort before briefs even when briefs are newer; within each group, newest sorts first.
  const initialSummary = await call<Summary>(info, '/api/sessions/A/summary');
  assert.equal(initialSummary.pendingDecisions, 1);
  assert.equal(initialSummary.unreadBriefs, 2);
  assert.deepEqual(initialSummary.items.map(item => [item.cardId, item.kind]), [
    ['dec-1', 'decision'],
    ['brief-2', 'brief'],
    ['brief-1', 'brief'],
  ]);

  const stream = events(info, 'A', t.signal);
  const firstEvent = (await stream.next()).value!;
  assert.equal(firstEvent.event, 'session.summary');
  assert.equal(firstEvent.data.items.length, 3);

  // Speculative prefetch headers (Sec-Purpose, Purpose, X-Moz) must not mark a brief as read.
  const prefetchHeaders: Record<string, string>[] = [
    { 'Sec-Purpose': 'prefetch' },
    { Purpose: 'prefetch' },
    { 'X-Moz': 'prefetch' },
  ];
  for (const headers of prefetchHeaders) {
    const prefetch = await fetch(`${info.localUrl}/open/${brief.uid}`, {
      redirect: 'manual',
      headers,
    });
    assert.equal(prefetch.status, 302);
    assert.equal(prefetch.headers.get('location'), `/cards/${brief.uid}`);
    assert.equal((await call<Summary>(info, '/api/sessions/A/summary')).unreadBriefs, 2);
  }

  // Real navigation on a brief marks it read, emits card.read then updated session.summary, and redirects.
  const openBrief = await fetch(`${info.localUrl}/open/${brief.uid}`, { redirect: 'manual' });
  assert.equal(openBrief.status, 302);
  assert.equal(openBrief.headers.get('location'), `/cards/${brief.uid}`);
  assert.equal(openBrief.headers.get('cache-control'), 'no-store');

  const readEvent = (await stream.next()).value!;
  assert.equal(readEvent.event, 'card.read');
  assert.equal(readEvent.data.uid, brief.uid);
  assert.equal(readEvent.data.status, 'read');

  const afterRead = (await stream.next()).value!;
  assert.equal(afterRead.event, 'session.summary');
  const afterSummary = afterRead.data as Summary;
  assert.equal(afterSummary.unreadBriefs, 1);
  assert.equal(afterSummary.pendingDecisions, 1);
  assert.deepEqual(afterSummary.items.map(item => item.uid), [decision.uid, briefOlder.uid]);

  // Closing a brief notifies subscribers via card.closed before session.summary.
  await publish(info, 'A', { cardId: 'brief-2', kind: 'brief', action: 'close', html: undefined });
  const closedEvent = (await stream.next()).value!;
  assert.equal(closedEvent.event, 'card.closed');
  assert.equal(closedEvent.data.uid, brief.uid);
  const afterClose = (await stream.next()).value!;
  assert.equal(afterClose.event, 'session.summary');

  // Clicking a decision opens /cards/:uid but keeps it pending.
  const openDecision = await fetch(`${info.localUrl}/open/${decision.uid}`, { redirect: 'manual' });
  assert.equal(openDecision.status, 302);
  assert.equal(openDecision.headers.get('location'), `/cards/${decision.uid}`);
  assert.equal((await call<Summary>(info, '/api/sessions/A/summary')).pendingDecisions, 1);

  // Unknown card returns 404.
  const missing = await fetch(`${info.localUrl}/open/nonexistent`, { redirect: 'manual' });
  assert.equal(missing.status, 404);

  await stream.return(undefined);
});

test('ensureDaemon automatically restarts an outdated daemon, preserves local-only bindHost across client envs, and refuses copied metadata without matching lock', limits, async t => {
  const home = isolate(t);
  const { spawn } = await import('node:child_process');
  const { copyFileSync, mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const legacyScript = `
    import { createServer } from 'node:http';
    import { writeFileSync } from 'node:fs';
    import { join } from 'node:path';
    const home = process.env.PI_UI_HUB_HOME;
    const startedAt = new Date().toISOString();
    const server = createServer((req, res) => {
      if (req.url === '/api/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ version: 1, pid: process.pid, startedAt }));
        return;
      }
      res.writeHead(404).end();
    });
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      // Simulate v0.1.1 where first start used PI_UI_HUB_HOST=127.0.0.1 while config.json still saved 0.0.0.0.
      writeFileSync(join(home, 'config.json'), JSON.stringify({ preferredPort: port, bindHost: '0.0.0.0' }));
      writeFileSync(join(home, 'daemon.lock'), JSON.stringify({ pid: process.pid, createdAt: Date.now() }));
      writeFileSync(join(home, 'daemon.json'), JSON.stringify({
        version: 1, pid: process.pid, bindHost: '127.0.0.1', port,
        localUrl: 'http://127.0.0.1:' + port, lanUrls: [], localIPCKey: 'legacy', startedAt,
      }));
      process.stdout.write('READY\\n');
    });
    process.once('SIGTERM', () => server.close(() => process.exit(0)));
  `;
  const legacy = spawn(process.execPath, ['--input-type=module', '-e', legacyScript], {
    cwd: home,
    env: { ...process.env, PI_UI_HUB_HOME: home },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(() => {
    if (legacy.pid && alive(legacy.pid)) process.kill(legacy.pid, 'SIGTERM');
  });
  await new Promise<void>((resolve, reject) => {
    legacy.once('error', reject);
    legacy.stdout.on('data', chunk => {
      if (String(chunk).includes('READY')) resolve();
    });
  });

  const legacyPid = legacy.pid!;
  assert.ok(alive(legacyPid));

  // A copied state directory containing daemon.json (even alongside a copied daemon.lock with the same PID)
  // must NOT signal the original daemon running in another directory.
  const copiedHome = mkdtempSync(join(tmpdir(), 'pi-ui-hub-copy-'));
  t.after(() => rmSync(copiedHome, { recursive: true, force: true }));
  copyFileSync(join(home, 'daemon.json'), join(copiedHome, 'daemon.json'));
  const copiedEnv: NodeJS.ProcessEnv = { ...process.env, PI_UI_HUB_HOME: copiedHome };
  delete copiedEnv.PI_UI_HUB_HOST;
  delete copiedEnv.PI_UI_HUB_PORT;
  await assert.rejects(
    promisify(execFile)(process.execPath, ['--input-type=module', '-e', `
      import { ensureDaemon } from './src/daemon/bootstrap.ts';
      await ensureDaemon();
    `], { env: copiedEnv, timeout: 12000 }),
    /Refusing to restart outdated UI Hub PID/,
  );
  assert.ok(alive(legacyPid));

  copyFileSync(join(home, 'daemon.lock'), join(copiedHome, 'daemon.lock'));
  await assert.rejects(
    promisify(execFile)(process.execPath, ['--input-type=module', '-e', `
      import { ensureDaemon } from './src/daemon/bootstrap.ts';
      await ensureDaemon();
    `], { env: copiedEnv, timeout: 12000 }),
    /Refusing to restart outdated UI Hub PID/,
  );
  assert.ok(alive(legacyPid));

  // An upgrading client WITHOUT PI_UI_HUB_HOST set must preserve the running daemon's 127.0.0.1 restriction.
  const upgradeEnv: NodeJS.ProcessEnv = { ...process.env, PI_UI_HUB_HOME: home };
  delete upgradeEnv.PI_UI_HUB_HOST;
  delete upgradeEnv.PI_UI_HUB_PORT;
  const upgradeResult = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', `
    import { ensureDaemon } from './src/daemon/bootstrap.ts';
    console.log(JSON.stringify(await ensureDaemon()));
  `], { env: upgradeEnv, timeout: 12000 });
  const upgraded = JSON.parse(upgradeResult.stdout) as DaemonInfo;
  assert.notEqual(upgraded.pid, legacyPid);
  assert.ok(alive(upgraded.pid));
  assert.ok(!alive(legacyPid));
  assert.equal(upgraded.bindHost, '127.0.0.1');
  assert.deepEqual(upgraded.lanUrls, []);
  assert.ok(upgraded.capabilities?.includes('summary-items'));
  assert.ok(upgraded.capabilities?.includes('open-link'));
  assert.ok(upgraded.capabilities?.includes('session-roadmaps'));
  assert.ok(upgraded.capabilities?.includes('card-links'));
  assert.ok(upgraded.capabilities?.includes('local-host-images'));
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
