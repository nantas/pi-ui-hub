import { setTimeout as delay } from 'node:timers/promises';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { call, events } from './client.ts';
import { ensureDaemon } from './daemon/bootstrap.ts';
import { formatStatusSummary, sanitizeTitle, UiHubOverlay } from './overlay.ts';
import { cardUrls, isObject, validatePublication, type Commit, type Summary } from './protocol.ts';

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
      const input = { sessionId, sessionName: ctx.sessionManager.getSessionName(), cwd: ctx.cwd,
        cardId, title, kind, summaryMarkdown, html, script, initialState, action };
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
