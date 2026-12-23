import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { call, events } from './client.ts';
import { ensureDaemon } from './daemon/bootstrap.ts';
import { formatStatusSummary, sanitizeTitle, UiHubOverlay } from './overlay.ts';
import { cardUrls, isObject, normalizeCardLinks, validatePublication, type CardLink, type Commit, type Summary, type Task } from './protocol.ts';
import { normalizeRemote } from './remote.ts';

function origin(cwd: string) {
  try {
    const remote = execFileSync('git', ['config', '--get', 'remote.origin.url'], {
      cwd, encoding: 'utf8', timeout: 1200, maxBuffer: 8192, stdio: ['ignore', 'pipe', 'ignore'],
    });
    return remote.includes(':') ? normalizeRemote(remote) : undefined;
  } catch { return undefined; }
}

const step = {
  id: Type.String({ minLength: 1, maxLength: 100 }),
  status: Type.Enum(['pending', 'working', 'need_you', 'done'] as const, { type: 'string' }),
};
const taskParameters = Type.Object({
  action: Type.Enum(['get', 'set', 'update', 'complete'] as const, { type: 'string' }),
  revision: Type.Optional(Type.String({ maxLength: 100, description: 'Use the latest task revision to reject stale writes.' })),
  goal: Type.Optional(Type.String()),
  background: Type.Optional(Type.String()),
  plan: Type.Optional(Type.Array(Type.Object({ ...step, title: Type.String() }), {
    minItems: 1, maxItems: 100, description: 'Full plan, required for set. Replaces the plan on update.',
  })),
  steps: Type.Optional(Type.Array(Type.Object(step), { description: 'Change only these step statuses by stable id.' })),
  activity: Type.Optional(Type.String()),
  constraints: Type.Optional(Type.Array(Type.String())),
  needYou: Type.Optional(Type.String({ description: 'What requires the reader now. Clear with an empty string.' })),
});

const registered = Symbol.for('pi-ui-hub.registered');
const customType = 'pi-ui-hub/commit';

const parameters = Type.Object({
  card_id: Type.String({ minLength: 1 }),
  title: Type.String({
    minLength: 1,
    description: 'Short descriptive title stating what this briefing or decision is about (shown directly in the TUI pending list).',
  }),
  kind: Type.Enum(['brief', 'decision'] as const, { type: 'string' }),
  summary_markdown: Type.String({ minLength: 1, description: 'Self-contained static summary for the session history.' }),
  links: Type.Optional(Type.Array(Type.Object({
    label: Type.String({ minLength: 1, description: 'Short clickable link label.' }),
    url: Type.String({ minLength: 1, description: 'Absolute http:// or https:// URL.' }),
    group: Type.Optional(Type.String({ description: 'Optional free-form group label (e.g. Workbench, GitHub, Docs).' })),
    note: Type.Optional(Type.String({ description: 'Optional short context for the link.' })),
  }), {
    maxItems: 50,
    description: 'Optional host-rendered clickable links (rendered above the card iframe with no popup restrictions).',
  })),
  html: Type.Optional(Type.String({ description: 'Required to publish. An HTML fragment inside an isolated iframe.' })),
  script: Type.Optional(Type.String()),
  initial_state: Type.Optional(Type.Unsafe<Record<string, unknown>>({
    type: 'object',
    additionalProperties: {},
    description: 'Initial JSON object exposed as window.ui.state.',
  })),
  action: Type.Optional(Type.Enum(['publish', 'close'] as const, { type: 'string', default: 'publish' })),
});

function decodeInitialState(value: unknown) {
  if (value === undefined) return undefined;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); }
    catch { throw new Error('initial_state must contain valid JSON'); }
  }
  if (!isObject(value)) throw new Error('initial_state must be a JSON object');
  return value;
}

function decodeLinks(value: unknown): CardLink[] | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); }
    catch { throw new Error('links must contain valid JSON'); }
  }
  return normalizeCardLinks(value);
}

function format(commit: Commit) {
  const verb = commit.action === 'dismiss' ? 'Dismissed' : 'Committed';
  return `**${verb} ${commit.kind} — ${commit.title}** (${commit.cardId})\n\n` +
    `Submitted state\n\n    ${JSON.stringify(commit.committedState)}\n\n` +
    (commit.note ? `Note\n\n${commit.note}\n\n` : '') + `Commit ${commit.commitSeq} · ${commit.committedAt}`;
}

async function subscribe(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
  sessionId: string,
  overlay: UiHubOverlay | undefined,
  signal: AbortSignal,
) {
  const appended = new Set<string>();
  const sent = new Set<string>();
  for (const entry of ctx.sessionManager.getEntries()) {
    if ((entry.type !== 'custom' && entry.type !== 'custom_message') || entry.customType !== customType) continue;
    const payload = entry.type === 'custom' ? entry.data : entry.details;
    if (isObject(payload) && payload.sessionId === sessionId && typeof payload.commitId === 'string') {
      (entry.type === 'custom' ? appended : sent).add(payload.commitId);
    }
  }
  let reported = false;
  while (!signal.aborted) {
    try {
      const info = await ensureDaemon();
      for await (const event of events(info, sessionId, signal)) {
        if (signal.aborted || ctx.sessionManager.getSessionId() !== sessionId) return;
        if (event.event === 'card.closed') {
          overlay?.forgetRead(event.data.uid);
          continue;
        }
        if (event.event === 'card.read') {
          overlay?.markReadInTurn(event.data, info);
          continue;
        }
        if (event.event === 'session.summary') {
          overlay?.updateSummary(event.data, info);
          continue;
        }
        const payload = event.data;
        if (payload.sessionId !== sessionId) continue;
        if (!appended.has(payload.commitId)) {
          pi.appendEntry(customType, payload);
          appended.add(payload.commitId);
        }
        if (!sent.has(payload.commitId)) {
          pi.sendMessage({ customType, content: format(payload), display: true, details: payload },
            { triggerTurn: true, deliverAs: 'followUp' });
          sent.add(payload.commitId);
        }
        await call(info, `/api/commits/${payload.commitId}/ack`, {});
        reported = false;
      }
    } catch (error) {
      if (!signal.aborted && !reported && ctx.hasUI) {
        ctx.ui.notify(`UI Hub reconnecting. ${String(error)}`, 'warning');
        reported = true;
      }
    }
    await delay(1000, undefined, { signal, ref: false }).catch(() => {});
  }
}

export default function uiHub(pi: ExtensionAPI) {
  const globals = globalThis as Record<symbol, unknown>;
  if (globals[registered]) return;
  globals[registered] = true;
  let active: { id: string; controller: AbortController; ctx: ExtensionContext; overlay?: UiHubOverlay } | undefined;

  function detach() {
    active?.controller.abort();
    active?.overlay?.dispose();
    active = undefined;
  }
  function bind(_: unknown, ctx: ExtensionContext) {
    detach();
    const id = ctx.sessionManager.getSessionId();
    const controller = new AbortController();
    const overlay = ctx.hasUI ? new UiHubOverlay(ctx.ui) : undefined;
    active = { id, ctx, controller, overlay };
    void subscribe(pi, ctx, id, overlay, controller.signal);
  }
  pi.on('session_start', bind);
  // Older hosts emit a separate switch event. Current Pi reloads the extension on switch.
  (pi.on as (event: string, listener: typeof bind) => void)('session_switch', bind);
  pi.on('agent_start', (_event, ctx) => {
    if (active?.id === ctx.sessionManager.getSessionId()) {
      active.overlay?.hideReadFromPreviousTurn();
    }
  });
  pi.on('session_shutdown', () => {
    detach();
    delete globals[registered];
  });

  pi.registerTool({
    name: 'present_ui', label: 'Present UI',
    description: 'Publish or close a LAN briefing or decision. Returns a URL immediately. A later human submission wakes this session.',
    parameters,
    async execute(_callId, params, _signal, _onUpdate, ctx) {
      const sessionId = ctx.sessionManager.getSessionId();
      const { card_id: cardId, title, kind, summary_markdown: summaryMarkdown, html, script,
        action = 'publish' } = params;
      const initialState = decodeInitialState(params.initial_state);
      const links = decodeLinks(params.links);
      const input = { sessionId, sessionName: ctx.sessionManager.getSessionName(), cwd: ctx.cwd,
        gitRemote: origin(ctx.cwd), cardId, title, kind, summaryMarkdown, links, html, script, initialState, action };
      validatePublication(input);
      if (!active) bind(undefined, ctx);
      const info = await ensureDaemon();
      const { uid, status, summary } = await call<{ uid: string; status: string; summary: Summary }>(info, '/api/cards', input);
      if (active?.id === sessionId) {
        if (action === 'close') active.overlay?.forgetRead(uid);
        active.overlay?.updateSummary(summary, info);
      }
      const details = { status, cardId, uid, sessionId, kind, title, action, ...cardUrls(info, uid), summaryMarkdown };
      return { content: [{ type: 'text', text: `${title} (${status})\n${details.url}\n\n${summaryMarkdown}` }], details };
    },
  });

  pi.registerTool({
    name: 'ui_task', label: 'Session roadmap',
    description: 'Read or maintain the current Pi session roadmap. Get on resume, set a verified goal and plan in a new session. Update observed progress quietly. Complete only when the work is finished.',
    promptGuidelines: [
      'For multi-step work, read ui_task on resume or after compaction. On handoff verify progress and set a new plan in this session. Update it at milestones and after decisions. Complete only when the goal is met.',
      'Use need_you only for an actual dependency. Use present_ui for a briefing or decision. A reply requesting more work leaves the task open.',
    ],
    parameters: taskParameters,
    async execute(_callId, params, _signal, _onUpdate, ctx) {
      const sessionId = ctx.sessionManager.getSessionId();
      const data = params.action === 'get' ? undefined : { ...params,
        sessionName: ctx.sessionManager.getSessionName(), cwd: ctx.cwd, gitRemote: origin(ctx.cwd) };
      const info = await ensureDaemon();
      const details = await call<{ task: Task | null }>(info, `/api/sessions/${encodeURIComponent(sessionId)}/task`, data);
      return { content: [{ type: 'text', text: JSON.stringify(details) }], details };
    },
  });

  pi.registerCommand('ui', {
    description: 'Show UI Hub status, pending items and inbox links',
    async handler(_, ctx) {
      const info = await ensureDaemon();
      const id = ctx.sessionManager.getSessionId();
      const summary = await call<Summary>(info, `/api/sessions/${encodeURIComponent(id)}/summary`);
      const items = (summary.items ?? []).slice(0, 6).map(item =>
        `  ${item.kind === 'decision' ? '!' : '○'} ${sanitizeTitle(item.title)} — ${cardUrls(info, item.uid).url}`);
      ctx.ui.notify(
        [`UI Hub online · PID ${info.pid} · session ${id}`, formatStatusSummary(summary), ...items, ...info.lanUrls, info.localUrl].join('\n'),
        'info',
      );
    },
  });
}
