export interface DaemonInfo {
  version: 1;
  pid: number;
  bindHost: string;
  port: number;
  localUrl: string;
  lanUrls: string[];
  localIPCKey: string;
  startedAt: string;
}

export type State = Record<string, unknown>;

export interface Publication {
  sessionId: string;
  sessionName?: string;
  cwd: string;
  cardId: string;
  title: string;
  kind: 'brief' | 'decision';
  summaryMarkdown: string;
  html?: string;
  script?: string;
  initialState?: State;
  action?: 'publish' | 'close';
}

export interface Card extends Publication {
  uid: string;
  revision: string;
  updatedAt: string;
  status: 'pending' | 'unread' | 'read' | 'committed' | 'dismissed' | 'closed';
}

export interface Summary {
  pendingDecisions: number;
  unreadBriefs: number;
  latest?: Pick<Card, 'uid' | 'title'>;
}

export interface Commit extends Pick<Card, 'uid' | 'cardId' | 'sessionId' | 'title' | 'kind'> {
  commitId: string;
  commitSeq: number;
  action: 'commit' | 'dismiss';
  committedState: State;
  note: string;
  committedAt: string;
}

export interface Snapshot extends Commit {
  revision: string;
  deliveryStatus: 'pending_delivery' | 'delivered';
}

export function isObject(value: unknown): value is State {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function validatePublication(p: Publication) {
  for (const key of ['sessionId', 'cardId', 'title', 'summaryMarkdown'] as const) {
    if (typeof p[key] !== 'string' || !p[key].trim()) throw new Error(`${key} is required`);
  }
  if (typeof p.cwd !== 'string' || (p.sessionName !== undefined && typeof p.sessionName !== 'string')) {
    throw new Error('Invalid session metadata');
  }
  if (p.kind !== 'brief' && p.kind !== 'decision') throw new Error('Expected brief or decision');
  if (p.action !== undefined && p.action !== 'publish' && p.action !== 'close') throw new Error('Invalid action');
  if (p.action !== 'close' && (typeof p.html !== 'string' || !p.html.trim())) throw new Error('html is required to publish');
  if (p.script !== undefined && typeof p.script !== 'string') throw new Error('Invalid script');
  if (p.initialState !== undefined && !isObject(p.initialState)) throw new Error('Invalid initial_state');
}

export function cardUrls(info: DaemonInfo, uid: string) {
  const path = `/cards/${uid}`;
  const localUrl = info.localUrl + path;
  const lanUrls = info.lanUrls.map(url => url + path);
  return { localUrl, lanUrls, url: lanUrls[0] ?? localUrl };
}
