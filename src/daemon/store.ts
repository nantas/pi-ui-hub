import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Card, Commit, Publication, Snapshot, State, Summary, SummaryItem } from '../protocol.ts';

export function stateHome() {
  const home = process.env.PI_UI_HUB_HOME || join(homedir(), '.pi', 'agent', 'ui-hub');
  mkdirSync(home, { recursive: true, mode: 0o700 });
  return home;
}

export function readJson<T>(file: string): T | undefined {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

export function atomicWrite(file: string, data: unknown) {
  const tmp = `${file}.${randomUUID()}.tmp`;
  try {
    writeFileSync(tmp, JSON.stringify(data), { flag: 'wx', mode: 0o600 });
    renameSync(tmp, file);
  } finally {
    rmSync(tmp, { force: true });
  }
}

function load<T>(dir: string): T[] {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return readdirSync(dir).filter(name => name.endsWith('.json')).map(name => readJson<T>(join(dir, name))!);
}

export function openStore(home: string) {
  const cardsDir = join(home, 'cards');
  const commitsDir = join(home, 'commits');
  const cards = new Map(load<Card>(cardsDir).map(card => [card.uid, card]));
  const snapshots = load<Snapshot>(commitsDir).sort((a, b) => a.commitSeq - b.commitSeq);
  let seq = snapshots.at(-1)?.commitSeq ?? 0;
  const pending = new Map<string, Snapshot>();

  function save(card: Card) {
    atomicWrite(join(cardsDir, `${card.uid}.json`), card);
    cards.set(card.uid, card);
    return card;
  }

  // The commit is authoritative if the daemon stopped between the two renames.
  function resolve(snapshot: Snapshot) {
    const card = cards.get(snapshot.uid);
    if (card?.revision !== snapshot.revision || card.status === 'closed') return;
    const status = snapshot.action === 'dismiss' ? 'dismissed' : 'committed';
    if (card.status !== status) save({ ...card, status, updatedAt: snapshot.committedAt });
  }
  for (const snapshot of snapshots) {
    resolve(snapshot);
    if (snapshot.deliveryStatus === 'pending_delivery') pending.set(snapshot.commitId, snapshot);
  }

  function list() {
    return [...cards.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  function summary(sessionId: string): Summary {
    const open = list().filter(card => card.sessionId === sessionId && ['pending', 'unread'].includes(card.status));
    const latest = open[0];
    const items: SummaryItem[] = [...open]
      .sort((a, b) => {
        const aRank = a.status === 'pending' ? 0 : 1;
        const bRank = b.status === 'pending' ? 0 : 1;
        if (aRank !== bRank) return aRank - bRank;
        return b.updatedAt.localeCompare(a.updatedAt);
      })
      .map(({ uid, cardId, title, kind, status, updatedAt }) => ({ uid, cardId, title, kind, status, updatedAt }));
    const unreadBriefs = open.filter(card => card.status === 'unread').length;
    return {
      unreadBriefs,
      pendingDecisions: open.length - unreadBriefs,
      latest: latest && { uid: latest.uid, title: latest.title },
      items,
    };
  }

  function publish(input: Publication) {
    const existing = [...cards.values()].find(c => c.sessionId === input.sessionId && c.cardId === input.cardId);
    const updatedAt = new Date().toISOString();
    if (input.action === 'close') return existing && save({ ...existing, status: 'closed', updatedAt });
    return save({ ...input, uid: existing?.uid ?? randomUUID(), revision: randomUUID(), updatedAt,
      status: input.kind === 'decision' ? 'pending' : 'unread' });
  }

  function markRead(card: Card): Card | undefined {
    if (card.status !== 'unread') return undefined;
    return save({ ...card, status: 'read', updatedAt: new Date().toISOString() });
  }

  function commit(card: Card, action: Commit['action'], committedState: State, note: string) {
    const { uid, cardId, sessionId, title, kind, revision } = card;
    const snapshot: Snapshot = { uid, cardId, sessionId, title, kind, revision, action, committedState, note,
      commitId: randomUUID(), commitSeq: ++seq, committedAt: new Date().toISOString(), deliveryStatus: 'pending_delivery' };
    atomicWrite(join(commitsDir, `${snapshot.commitId}.json`), snapshot);
    pending.set(snapshot.commitId, snapshot);
    resolve(snapshot);
    return snapshot;
  }

  function ack(commitId: string) {
    const snapshot = pending.get(commitId);
    if (!snapshot) return;
    atomicWrite(join(commitsDir, `${commitId}.json`), { ...snapshot, deliveryStatus: 'delivered' });
    pending.delete(commitId);
  }
  return { cards, list, pending, summary, publish, markRead, commit, ack };
}
