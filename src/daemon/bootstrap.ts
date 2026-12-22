import { spawn } from 'node:child_process';
import { closeSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import type { DaemonInfo } from '../protocol.ts';
import { atomicWrite, readJson, stateHome } from './store.ts';

export async function probe(home: string) {
  try {
    const info = readJson<DaemonInfo>(join(home, 'daemon.json'));
    if (!info || info.version !== 1 || info.localUrl !== `http://127.0.0.1:${info.port}`) return;
    const response = await fetch(`${info.localUrl}/api/health`, { signal: AbortSignal.timeout(800), redirect: 'error' });
    if (!response.ok) return;
    const health = await response.json();
    if (health.version === 1 && health.pid === info.pid && health.startedAt === info.startedAt) return info;
  } catch { /* First use, stale metadata, or an unavailable daemon. */ }
}

function exclusive(file: string) {
  try {
    const fd = openSync(file, 'wx', 0o600);
    try { writeFileSync(fd, JSON.stringify({ pid: process.pid, createdAt: Date.now() })); }
    finally { closeSync(fd); }
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    return false;
  }
}

function reapDeadOwner(file: string) {
  try {
    const observed = statSync(file);
    const raw = readFileSync(file, 'utf8');
    let pid: number | undefined;
    try { pid = JSON.parse(raw).pid; } catch { /* A writer may still be filling the file. */ }
    if (pid && Number.isSafeInteger(pid) && pid > 0) {
      try { process.kill(pid, 0); return; } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ESRCH') return;
      }
    } else if (Date.now() - observed.mtimeMs < 3000) return;
    // Serialize reclamation so a late contender cannot unlink the next owner's lock.
    const claim = `${file}.${observed.ino}.reap`;
    if (!exclusive(claim)) return;
    try {
      const current = statSync(file);
      if (current.ino === observed.ino && current.birthtimeMs === observed.birthtimeMs && readFileSync(file, 'utf8') === raw) {
        rmSync(file);
      }
    } finally { rmSync(claim, { force: true }); }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

export async function ensureDaemon(): Promise<DaemonInfo> {
  const home = stateHome();
  const lock = join(home, 'daemon.lock');
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const running = await probe(home);
    if (running) return running;
    if (!exclusive(lock)) {
      reapDeadOwner(lock);
      await delay(75);
      continue;
    }
    try {
      const attached = await probe(home);
      if (attached) return attached;
      const entry = fileURLToPath(new URL('./main.mjs', import.meta.url));
      const child = spawn(process.execPath, [entry], { detached: true, stdio: 'ignore', cwd: home,
        env: { ...process.env, PI_UI_HUB_HOME: home } });
      let failure: Error | undefined;
      child.once('error', error => { failure = error; });
      child.unref();
      // Retain ownership through the daemon lifetime. A slow health probe must
      // never give another process permission to write the same snapshots.
      try {
        if (child.pid) atomicWrite(lock, { pid: child.pid, createdAt: Date.now() });
      } catch (error) {
        child.kill();
        throw error;
      }
      while (Date.now() < deadline) {
        await delay(60);
        if (failure) throw failure;
        if (child.exitCode !== null || child.signalCode) throw new Error(`UI Hub failed to start. Check the host, port and ${home}.`);
        const ready = await probe(home);
        if (ready && ready.pid === child.pid) return ready;
      }
      child.kill();
    } finally {
      if (readJson<{ pid: number }>(lock)?.pid === process.pid) rmSync(lock, { force: true });
    }
  }
  throw new Error(`Timed out waiting for UI Hub in ${home}`);
}
