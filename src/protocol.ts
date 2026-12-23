export const REQUIRED_CAPABILITIES = ['summary-items', 'open-link', 'session-roadmaps'] as const;
export type DaemonCapability = (typeof REQUIRED_CAPABILITIES)[number];

export interface DaemonInfo {
  version: 1;
  capabilities?: string[];
  pid: number;
  bindHost: string;
  port: number;
  localUrl: string;
  lanUrls: string[];
  localIPCKey: string;
  startedAt: string;
}

export function hasRequiredCapabilities(capabilities: unknown): boolean {
  if (!Array.isArray(capabilities)) return false;
  return REQUIRED_CAPABILITIES.every(capability => capabilities.includes(capability));
}

export type State = Record<string, unknown>;

export interface SessionMetadata {
  sessionId: string;
  sessionName?: string;
  cwd: string;
  gitRemote?: string;
}

export type StepStatus = 'pending' | 'working' | 'need_you' | 'done';
export interface Step {
  id: string;
  title: string;
  status: StepStatus;
}

export interface Task extends SessionMetadata {
  goal: string;
  background: string;
  plan: Step[];
  activity: string;
  constraints: string[];
  needYou: string;
  status: StepStatus;
  revision: string;
  updatedAt: string;
  archived?: boolean;
}

export interface Publication extends SessionMetadata {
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
  archived?: boolean;
  restored?: boolean;
  publicationTask?: Task;
  deliveryStatus?: Snapshot['deliveryStatus'];
  uid: string;
  revision: string;
  updatedAt: string;
  status: 'pending' | 'unread' | 'read' | 'committed' | 'dismissed' | 'closed';
}

export type SummaryItem = Pick<Card, 'uid' | 'cardId' | 'title' | 'kind' | 'status' | 'updatedAt'>;

export interface Summary {
  pendingDecisions: number;
  unreadBriefs: number;
  latest?: Pick<Card, 'uid' | 'title'>;
  items: SummaryItem[];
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

export interface CardDetail {
  card: Card;
  task?: Task;
  historical: boolean;
  answer?: Commit;
  versions: Pick<Snapshot, 'revision' | 'title' | 'action' | 'committedAt' | 'deliveryStatus'>[];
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

function browserBaseUrl(info: DaemonInfo) {
  return info.lanUrls[0] ?? info.localUrl;
}

export function cardUrls(info: DaemonInfo, uid: string) {
  const path = `/cards/${encodeURIComponent(uid)}`;
  const localUrl = info.localUrl + path;
  const lanUrls = info.lanUrls.map(url => url + path);
  return { localUrl, lanUrls, url: browserBaseUrl(info) + path };
}

export function cardOpenUrl(info: DaemonInfo, uid: string) {
  return `${browserBaseUrl(info)}/open/${encodeURIComponent(uid)}`;
}
