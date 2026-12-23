import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Card, CardDetail, Commit, Publication, Snapshot, State, Summary, SummaryItem, Task } from '../protocol.ts';
import { normalizeRemote } from '../remote.ts';
import { Conflict, reviseTask } from './task.ts';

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

function directory(path: string) {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  return readdirSync(path).filter(name => name.endsWith('.json'));
}

// The source file is authoritative. An interrupted second rename leaves a stale fingerprint.
function collection<T, M>(home: string, name: string, project: (value: T) => M) {
  const dir = join(home, name);
  const index = join(home, 'index', name);
  mkdirSync(index, { recursive: true, mode: 0o700 });
  const rows = new Map<string, M>();
  function stamp(file: string) {
    const stat = statSync(join(dir, file), { bigint: true });
    return `1:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`;
  }
  function cache(file: string, value: T) {
    const row = project(value);
    rows.set(file.slice(0, -5), row);
    try { atomicWrite(join(index, file), { stamp: stamp(file), row }); }
    catch { /* A cache write failure must not undo a successful publication or receipt. */ }
  }
  for (const file of directory(dir)) {
    let cached;
    try { cached = readJson<{ stamp: string; row: M }>(join(index, file)); }
    catch { /* Rebuild corrupt metadata. */ }
    if (cached?.row && cached.stamp === stamp(file)) rows.set(file.slice(0, -5), cached.row);
    else cache(file, readJson<T>(join(dir, file))!);
  }
  function write(id: string, value: T) {
    atomicWrite(join(dir, `${id}.json`), value);
    cache(`${id}.json`, value);
    return value;
  }
  function read(id: string) {
    if (!rows.has(id)) throw new Error('Unknown record');
    return readJson<T>(join(dir, `${id}.json`))!;
  }
  return { rows, write, read };
}

type Receipt = Snapshot & { publication?: Card };
function receiptRow({ committedState, note, publication, ...row }: Receipt) {
  return { ...row, hasPublication: !!publication };
}
type ReceiptRow = ReturnType<typeof receiptRow>;
function cardRow({ html, script, initialState, links, publicationTask, ...row }: Card): Card {
  return { ...row, summaryMarkdown: row.summaryMarkdown.slice(0, 1024) };
}

function isOpen(card: Card) { return card.status === 'unread' || card.status === 'pending'; }
function eligible(card: Card) { return !isOpen(card) && card.deliveryStatus !== 'pending_delivery'; }

export function openStore(home: string) {
  const taskDir = join(home, 'tasks');
  const tasks = new Map<string, Task>();
  for (const name of directory(taskDir)) {
    const task = readJson<Task>(join(taskDir, name))!;
    tasks.set(task.sessionId, task);
  }
  function saveTask(task: Task) {
    const id = createHash('sha256').update(task.sessionId).digest('hex');
    atomicWrite(join(taskDir, `${id}.json`), task);
    tasks.set(task.sessionId, task);
    return task;
  }

  const records = collection(home, 'cards', cardRow);
  const cards = records.rows;
  const receipts = collection(home, 'commits', receiptRow);
  const snapshots = [...receipts.rows.values()].sort((a, b) => a.commitSeq - b.commitSeq);
  let seq = snapshots.at(-1)?.commitSeq ?? 0;
  const pending = new Map<string, Receipt>();
  const versions = new Map<string, Map<string, ReceiptRow>>();
  let sorted: Card[] | undefined;

  // Only the projection can lag a durable receipt. Keep its fields visible to every
  // reader until the next successful write, ACK retry or restart repairs the file.
  const deferred = new Map<string, Pick<Card, 'status' | 'deliveryStatus' | 'updatedAt' | 'archived'>>();
  function readCard(uid: string) {
    return { ...records.read(uid), ...deferred.get(uid) };
  }

  function save(card: Card) {
    if (eligible(card) && !card.restored && tasks.get(card.sessionId)?.status === 'done') card.archived = true;
    sorted = undefined;
    records.write(card.uid, card);
    deferred.delete(card.uid);
    return card;
  }

  // The receipt is authoritative if the daemon stopped between the two renames.
  function resolve(snapshot: ReceiptRow) {
    let history = versions.get(snapshot.uid);
    if (!history) versions.set(snapshot.uid, history = new Map());
    history.set(snapshot.revision, snapshot);
    const card = cards.get(snapshot.uid);
    if (card?.revision !== snapshot.revision) return;
    const status = card.status === 'closed' ? 'closed' : snapshot.action === 'dismiss' ? 'dismissed' : 'committed';
    if (card.status !== status || card.deliveryStatus !== snapshot.deliveryStatus || deferred.has(card.uid)) {
      const updatedAt = card.status === status ? card.updatedAt : snapshot.committedAt;
      const next = { ...readCard(card.uid), status, deliveryStatus: snapshot.deliveryStatus, updatedAt } satisfies Card;
      try { save(next); }
      catch {
        cards.set(card.uid, cardRow(next));
        deferred.set(card.uid, { status, deliveryStatus: next.deliveryStatus, updatedAt, archived: next.archived });
      }
    }
  }
  for (const snapshot of snapshots) {
    resolve(snapshot);
    if (snapshot.deliveryStatus === 'pending_delivery') pending.set(snapshot.commitId, receipts.read(snapshot.commitId));
  }
  function finish(sessionId?: string) {
    for (const card of cards.values()) {
      if ((!sessionId || card.sessionId === sessionId) && !card.archived && !card.restored && eligible(card)
          && tasks.get(card.sessionId)?.status === 'done') save(readCard(card.uid));
    }
  }
  finish();

  function list() {
    return sorted ??= [...cards.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  function summary(sessionId: string): Summary {
    const open = [...cards.values()].filter(card => card.sessionId === sessionId && isOpen(card))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const latest = open[0];
    const items: SummaryItem[] = open
      .sort((a, b) => Number(a.status === 'unread') - Number(b.status === 'unread'))
      .map(({ uid, cardId, title, kind, status, updatedAt }) => ({ uid, cardId, title, kind, status, updatedAt }));
    const unreadBriefs = open.filter(card => card.status === 'unread').length;
    return { unreadBriefs, pendingDecisions: open.length - unreadBriefs, latest: latest && { uid: latest.uid, title: latest.title }, items };
  }

  function task(sessionId: string, input: State) {
    const next = saveTask(reviseTask(sessionId, input, tasks.get(sessionId)));
    if (next.status === 'done') finish(sessionId);
    return next;
  }

  function publish(input: Publication) {
    const { sessionId, sessionName, cwd, cardId, title, kind, summaryMarkdown, links, html, script, initialState, action } = input;
    const existing = [...cards.values()].find(c => c.sessionId === sessionId && c.cardId === cardId);
    const updatedAt = new Date().toISOString();
    if (action === 'close') return existing && save({ ...readCard(existing.uid), status: 'closed', updatedAt });
    // For a legacy receipt this is the last chance to retain its matching publication.
    const previous = existing && versions.get(existing.uid)?.get(existing.revision);
    if (existing && previous && !previous.hasPublication) {
      const snapshot = { ...receipts.read(previous.commitId), publication: readCard(existing.uid) };
      receipts.write(previous.commitId, snapshot);
      if (pending.has(previous.commitId)) pending.set(previous.commitId, snapshot);
      previous.hasPublication = true;
    }
    return save({ sessionId, sessionName, cwd, cardId, title, kind, summaryMarkdown,
      ...(links?.length ? { links } : {}), html, script, initialState, action,
      gitRemote: normalizeRemote(input.gitRemote), publicationTask: tasks.get(sessionId),
      uid: existing?.uid ?? randomUUID(), revision: randomUUID(), updatedAt, status: kind === 'decision' ? 'pending' : 'unread' });
  }

  function markRead(card: Card): Card | undefined {
    if (card.status !== 'unread') return undefined;
    return save({ ...readCard(card.uid), status: 'read', updatedAt: new Date().toISOString() });
  }

  function commit(card: Card, action: Commit['action'], committedState: State, note: string) {
    const current = cards.get(card.uid);
    if (current?.revision !== card.revision || current.archived || versions.get(card.uid)?.has(card.revision) ||
        !['pending', 'unread', 'read'].includes(current.status)) throw new Conflict('Card already resolved');
    const { uid, cardId, sessionId, title, kind, revision } = card;
    const snapshot: Receipt = { uid, cardId, sessionId, title, kind, revision, action, committedState, note,
      commitId: randomUUID(), commitSeq: ++seq, committedAt: new Date().toISOString(), deliveryStatus: 'pending_delivery',
      publication: readCard(uid) };
    receipts.write(snapshot.commitId, snapshot);
    pending.set(snapshot.commitId, snapshot);
    resolve(receiptRow(snapshot));
    return snapshot;
  }

  function ack(commitId: string) {
    const snapshot = pending.get(commitId);
    if (!snapshot) {
      const delivered = receipts.rows.get(commitId);
      if (delivered && deferred.has(delivered.uid)) resolve(delivered);
      return;
    }
    const delivered = receipts.write(commitId, { ...snapshot, deliveryStatus: 'delivered' });
    pending.delete(commitId);
    resolve(receiptRow(delivered));
    return snapshot.sessionId;
  }

  function archive(card: Card, archived: boolean) {
    if (!eligible(card)) throw new Conflict('Resolve the card and wait for delivery first');
    return save({ ...readCard(card.uid), archived, restored: !archived });
  }

  function archiveSession(current: Task, archived: boolean) {
    const owned = list().filter(card => card.sessionId === current.sessionId);
    if (archived && (owned.some(card => !eligible(card)) || [...pending.values()].some(p => p.sessionId === current.sessionId))) {
      throw new Conflict('Resolve outstanding messages and wait for delivery first');
    }
    for (const card of owned) if (!!card.archived !== archived) archive(card, archived);
    return saveTask({ ...current, archived, revision: randomUUID() });
  }

  function detail(uid: string, revision?: string, panel = false): CardDetail | undefined {
    const row = cards.get(uid);
    if (!row) return;
    const history = versions.get(uid);
    const match = history?.get(revision ?? row.revision);
    const historical = revision !== undefined && revision !== row.revision;
    if (historical && !match) return;
    const task = tasks.get(row.sessionId);
    if (panel) return { card: row, task, historical, versions: [] };
    const receipt = match && receipts.read(match.commitId);
    const card = historical && receipt ? {
      ...receipt.publication, uid, revision: receipt.revision, sessionId: receipt.sessionId, cardId: receipt.cardId,
      title: receipt.title, kind: receipt.kind, cwd: receipt.publication?.cwd ?? '', summaryMarkdown: receipt.publication?.summaryMarkdown ?? '',
      status: receipt.action === 'commit' ? 'committed' as const : 'dismissed' as const,
      updatedAt: receipt.committedAt, deliveryStatus: receipt.deliveryStatus,
    } : readCard(uid);
    const entries = [...history?.values() ?? []].reverse().map(({ revision, title, action, committedAt, deliveryStatus }) =>
      ({ revision, title, action, committedAt, deliveryStatus }));
    return { card, task, historical, answer: receipt && payload(receipt), versions: entries };
  }
  return { cards, list, pending, summary, publish, markRead, commit, ack, tasks, task, archive, archiveSession, detail };
}

export function payload(snapshot: Receipt): Commit {
  const { uid, cardId, sessionId, title, kind, commitId, commitSeq, action, committedState, note, committedAt } = snapshot;
  return { uid, cardId, sessionId, title, kind, commitId, commitSeq, action, committedState, note, committedAt };
}
