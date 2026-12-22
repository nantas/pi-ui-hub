import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { call } from '../src/client.ts';
import { readJson } from '../src/daemon/store.ts';
import type { DaemonInfo, Publication, Snapshot } from '../src/protocol.ts';

export async function eventually(check: () => boolean) {
  for (let n = 0; n < 150; n++) {
    if (check()) return;
    await delay(20);
  }
  assert.ok(check(), `Timed out waiting for ${check}`);
}

export function alive(pid: number) {
  try { process.kill(pid, 0); return true; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false;
    throw error;
  }
}

export function isolate(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'pi-ui-hub-'));
  const overrides = { PI_UI_HUB_HOME: home, PI_UI_HUB_PORT: '0', PI_UI_HUB_HOST: '127.0.0.1' };
  const previous = Object.keys(overrides).map(key => [key, process.env[key]] as const);
  Object.assign(process.env, overrides);
  t.after(async () => {
    const info = readJson<DaemonInfo>(join(home, 'daemon.json'));
    if (info && info.pid !== process.pid && alive(info.pid)) {
      process.kill(info.pid, 'SIGTERM');
      await eventually(() => !alive(info.pid));
    }
    rmSync(home, { recursive: true, force: true });
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  return home;
}

export function publish(info: DaemonInfo, sessionId: string, overrides: Partial<Publication> = {}) {
  return call<{ uid: string; status: string }>(info, '/api/cards', {
    sessionId, sessionName: `Session ${sessionId}`, cwd: '/demo', cardId: 'plan', kind: 'decision',
    title: 'Release plan', summaryMarkdown: 'Choose the release date.', html: '<p>Choose a day</p>', ...overrides,
  });
}

export async function post(info: DaemonInfo, uid: string, data: object, action = 'commit') {
  return fetch(`${info.localUrl}/api/cards/${uid}/${action}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
}

export function snapshot(home: string, id: string) {
  return readJson<Snapshot>(join(home, 'commits', `${id}.json`))!;
}
