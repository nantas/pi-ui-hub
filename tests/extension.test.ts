import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  discoverAndLoadExtensions,
  SessionManager,
  type ExtensionCommandContext,
  type ExtensionToolContext,
  type Theme,
} from '@earendil-works/pi-coding-agent';
import { validateToolArguments, type ToolCall } from '@earendil-works/pi-ai';
import {
  getOsc8LinkAtColumn,
  stripTerminalSequences,
  visibleWidth,
  type Component,
  type TUI,
} from '@earendil-works/pi-tui';
import { ensureDaemon } from '../src/daemon/bootstrap.ts';
import { startServer } from '../src/daemon/server.ts';
import { readJson } from '../src/daemon/store.ts';
import type { Card, Commit } from '../src/protocol.ts';
import { alive, eventually, isolate, post, publish, snapshot } from './helpers.ts';

function fakeTheme(): Theme {
  return {
    fg: (_color: string, text: string) => text,
    bg: (_color: string, text: string) => text,
    bold: (text: string) => text,
    italic: (text: string) => text,
    underline: (text: string) => text,
    inverse: (text: string) => text,
    strikethrough: (text: string) => `~~${text}~~`,
  } as unknown as Theme;
}

function context(cwd: string, sessionManager: SessionManager) {
  const widgets: (string[] | undefined)[] = [];
  const notifications: string[] = [];
  const theme = fakeTheme();
  let component: Component | undefined;
  const capture = () => {
    widgets.push(component ? [...component.render(100)] : undefined);
  };
  const tui = {
    requestRender() { capture(); },
  } as unknown as TUI;
  const ctx = { cwd, sessionManager, hasUI: true, ui: {
    theme,
    setWidget(
      key: string,
      content: string[] | ((tui: TUI, theme: Theme) => Component) | undefined,
      options?: { placement?: string },
    ) {
      assert.equal(key, 'pi-ui-hub');
      if (typeof content === 'function') {
        assert.equal(options?.placement, 'aboveEditor');
        component = content(tui, theme);
        capture();
      } else if (Array.isArray(content)) {
        component = undefined;
        widgets.push(content);
      } else {
        component = undefined;
        widgets.push(undefined);
      }
    },
    notify(message: string) { notifications.push(message); },
  } } as unknown as ExtensionToolContext & ExtensionCommandContext;
  return { ctx, widgets, notifications };
}

test('Pi SDK loads only one extension, publishes immediately, routes follow-ups, clears the widget and reloads', { timeout: 15000 }, async t => {
  const home = isolate(t);
  const cwd = join(home, 'project');
  const agentDir = join(home, 'agent');
  mkdirSync(cwd);
  mkdirSync(agentDir);
  const { info, stop } = await startServer();
  const manager = SessionManager.inMemory(cwd);
  manager.appendSessionInfo('Release');
  const sessionId = manager.getSessionId();
  const { ctx, widgets, notifications } = context(cwd, manager);
  const load = async () => {
    const loaded = await discoverAndLoadExtensions([resolve('./src/index.ts')], cwd, agentDir);
    assert.deepEqual(loaded.errors, []);
    assert.equal(loaded.extensions.length, 1);
    return loaded;
  };
  const { extensions: [extension], runtime } = await load();
  const shutdown = extension.handlers.get('session_shutdown')![0];
  try {
    assert.deepEqual([...extension.tools.keys()], ['present_ui', 'ui_task']);
    assert.deepEqual([...extension.commands.keys()], ['ui']);
    const duplicate = (await load()).extensions[0];
    assert.equal(duplicate.tools.size, 0);
    assert.equal(duplicate.commands.size, 0);
    assert.equal(duplicate.handlers.size, 0);

    const deliveries: { payload: Commit; text: string }[] = [];
    runtime.appendEntry = (name, payload) => {
      assert.equal(name, 'pi-ui-hub/commit');
      manager.appendCustomEntry(name, payload);
    };
    runtime.sendMessage = (message, options) => {
      assert.equal(manager.getEntries().at(-1)?.type, 'custom');
      assert.equal(message.customType, 'pi-ui-hub/commit');
      assert.equal(message.display, true);
      assert.deepEqual(options, { triggerTurn: true, deliverAs: 'followUp' });
      const payload = message.details as Commit;
      const text = String(message.content);
      deliveries.push({ payload, text });
      manager.appendCustomMessageEntry(message.customType, text, true, payload);
    };
    await extension.handlers.get('session_start')![0]({ type: 'session_start', reason: 'startup' }, ctx);
    const config = join(home, 'gitconfig');
    writeFileSync(config, '[remote "origin"]\n  url = https://user:secret@EXAMPLE.com/org/repo.git?token=secret\n');
    const original = process.env.GIT_CONFIG_GLOBAL;
    process.env.GIT_CONFIG_GLOBAL = config;
    t.after(() => {
      if (original === undefined) delete process.env.GIT_CONFIG_GLOBAL;
      else process.env.GIT_CONFIG_GLOBAL = original;
    });
    const task = extension.tools.get('ui_task')!.definition;
    const runTask = async (args: ToolCall['arguments'], owner = ctx) => {
      const validated = validateToolArguments(task, { type: 'toolCall', name: 'ui_task', id: 'task', arguments: args });
      return (await task.execute('task', validated, undefined, undefined, owner)).details as { task: import('../src/protocol.ts').Task | null };
    };
    assert.equal((await runTask({ action: 'get' })).task, null);
    const { task: current } = await runTask({ action: 'set', goal: 'Ship', plan: [{ id: 'a', title: 'Build', status: 'working' }] });
    assert.equal(current?.sessionId, sessionId);
    assert.equal(current?.sessionName, 'Release');
    assert.equal(current?.cwd, cwd);
    assert.equal(current?.gitRemote, 'example.com/org/repo');
    assert.equal((await runTask({ action: 'get' }, context(cwd, SessionManager.inMemory(cwd)).ctx)).task, null);
    await assert.rejects(runTask({ action: 'update', steps: [{ id: 'missing', status: 'done' }] }), /step/);
    assert.equal((await runTask({ action: 'update', steps: [{ id: 'a', status: 'done' }] })).task?.plan[0].title, 'Build');
    const tool = extension.tools.get('present_ui')!.definition;
    const input = { card_id: 'plan', title: 'Choose a date\nfor release', kind: 'decision', summary_markdown: 'Ship on **Friday**?', html: '<p>Pick a day</p>' };
    const execute = (overrides = {}) => tool.execute('id', { ...input, ...overrides }, undefined, undefined, ctx);
    await assert.rejects(execute({ summary_markdown: ' ' }), /summaryMarkdown/);
    await assert.rejects(execute({ html: '' }), /html/);
    // No commit exists until execute resolves and hands us the opaque URL.
    const result = await execute();
    const details = result.details as { uid: string; url: string };
    assert.deepEqual(details, { cardId: 'plan', title: input.title, kind: 'decision', action: 'publish',
      status: 'published', sessionId, uid: details.uid, summaryMarkdown: input.summary_markdown,
      url: `${info.localUrl}/cards/${details.uid}`, localUrl: `${info.localUrl}/cards/${details.uid}`, lanUrls: [] });
    assert.deepEqual(result.content, [{ type: 'text', text: `${input.title} (published)\n${details.url}\n\n${input.summary_markdown}` }]);
    const saved = readJson<Card>(join(home, 'cards', `${details.uid}.json`))!;
    assert.equal(saved.gitRemote, 'example.com/org/repo');
    assert.doesNotMatch(JSON.stringify(saved), /secret/);
    assert.equal(deliveries.length, 0);
    const activeLines = widgets.at(-1)!;
    assert.match(stripTerminalSequences(activeLines[0]), /UI Hub \(1\) · 1 待决策/);
    assert.match(stripTerminalSequences(activeLines[1]), /Choose a date for release.*去决策/);
    await extension.commands.get('ui')!.handler('', ctx);
    const uiNotice = notifications.at(-1)!;
    assert.match(uiNotice, /online.*\n1 条待处理（1 待决策）\n  ! Choose a date for release — http/);
    assert.doesNotMatch(uiNotice, /Choose a date\nfor release/);
    const committedState = { day: 'Friday' };
    const response = await post(info, details.uid, { committedState, note: 'After lunch' });
    const { commitId } = await response.json();
    await eventually(() => snapshot(home, commitId).deliveryStatus === 'delivered');
    const expected = { commitId, commitSeq: 1, uid: details.uid, cardId: 'plan', sessionId, title: input.title,
      kind: 'decision', action: 'commit', committedState, note: 'After lunch', committedAt: snapshot(home, commitId).committedAt };
    assert.deepEqual(deliveries[0].payload, expected);
    assert.match(deliveries[0].text, /Friday[\s\S]*After lunch/);
    const entry = manager.getEntries().find(e => e.type === 'custom');
    assert.deepEqual(entry?.data, expected);
    assert.equal(widgets.at(-1), undefined);

    const brief = await execute({
      card_id: 'notes', kind: 'brief', title: '周报汇总',
      links: [{ label: 'PR #58', url: 'https://github.com/iaa-games/shelf-up/pull/58', group: 'GitHub', note: 'Merged' }],
    });
    const briefUid = (brief.details as { uid: string }).uid;
    const savedBrief = readJson<Card>(join(home, 'cards', `${briefUid}.json`))!;
    assert.deepEqual(savedBrief.links, [{ label: 'PR #58', url: 'https://github.com/iaa-games/shelf-up/pull/58', group: 'GitHub', note: 'Merged' }]);
    const briefHtml = await (await fetch(`${info.localUrl}/cards/${briefUid}`)).text();
    assert.ok(briefHtml.includes('class="card-links"'));
    assert.ok(briefHtml.includes('href="https://github.com/iaa-games/shelf-up/pull/58"'));
    await assert.rejects(execute({ card_id: 'bad-link', links: [{ label: 'Bad', url: 'docs/spec.md' }] }), /http\(s\) URL/);
    const briefLines = widgets.at(-1)!;
    assert.match(stripTerminalSequences(briefLines[0]), /UI Hub \(1\) · 1 未读简报/);
    assert.match(stripTerminalSequences(briefLines[1]), /周报汇总.*查看/);
    const oscLink = getOsc8LinkAtColumn(briefLines[1], visibleWidth(briefLines[1]) - 2);
    if (oscLink) assert.equal(oscLink, `${info.localUrl}/open/${briefUid}`);

    // Clicking the dedicated /open/:uid link marks the brief read immediately and keeps it dimmed until next turn.
    const openRes = await fetch(`${info.localUrl}/open/${briefUid}`, { redirect: 'manual' });
    assert.equal(openRes.status, 302);
    assert.equal(openRes.headers.get('location'), `/cards/${briefUid}`);
    await eventually(() => {
      const latest = widgets.at(-1);
      return !!latest && stripTerminalSequences(latest[0]).includes('UI Hub (0) · 本轮已读 1');
    });
    assert.match(stripTerminalSequences(widgets.at(-1)![1]), /✓ ~~周报汇总~~.*已读/);

    // Next turn hides previously read briefs and unmounts the widget.
    await extension.handlers.get('agent_start')![0]({ type: 'agent_start' }, ctx);
    assert.equal(widgets.at(-1), undefined);

    // Closing a brief that was marked read in this turn removes it even when closed from another client via SSE.
    const brief2 = await execute({ card_id: 'notes-2', kind: 'brief', title: '临时简报' });
    const brief2Uid = (brief2.details as { uid: string }).uid;
    assert.equal((await fetch(`${info.localUrl}/open/${brief2Uid}`, { redirect: 'manual' })).status, 302);
    await eventually(() => {
      const latest = widgets.at(-1);
      return !!latest && stripTerminalSequences(latest[0]).includes('UI Hub (0) · 本轮已读 1');
    });
    await publish(info, sessionId, { cardId: 'notes-2', kind: 'brief', action: 'close', html: undefined });
    await eventually(() => widgets.at(-1) === undefined);

    await execute();
    const closed = await execute({ action: 'close', html: undefined });
    assert.equal((closed.details as { status: string }).status, 'closed');
    assert.equal(widgets.at(-1), undefined);
    assert.equal(deliveries.length, 1);

    await shutdown({ type: 'session_shutdown', reason: 'reload' }, ctx);
    assert.equal((await ensureDaemon()).pid, info.pid);
    const reloaded = (await load()).extensions[0];
    assert.deepEqual([...reloaded.tools.keys()], ['present_ui', 'ui_task']);
    assert.deepEqual([...reloaded.commands.keys()], ['ui']);
    await reloaded.handlers.get('session_start')![0]({ type: 'session_start', reason: 'reload' }, ctx);
    const resumed = await reloaded.tools.get('ui_task')!.definition.execute('task', { action: 'get' }, undefined, undefined, ctx);
    assert.equal((resumed.details as { task: import('../src/protocol.ts').Task }).task.plan[0].status, 'done');
    assert.equal((await runTask({ action: 'complete' })).task?.status, 'done');
    const other = context(cwd, SessionManager.inMemory(cwd));
    await reloaded.handlers.get('session_switch')![0]({ type: 'session_switch' }, other.ctx);
    await eventually(() => other.widgets.length > 0);
    assert.equal(other.widgets.at(-1), undefined);
    await reloaded.handlers.get('session_shutdown')![0]({ type: 'session_shutdown', reason: 'quit' }, other.ctx);
    assert.equal((globalThis as Record<symbol, unknown>)[Symbol.for('pi-ui-hub.registered')], undefined);
  } finally {
    await shutdown({ type: 'session_shutdown', reason: 'quit' }, ctx);
    await stop();
  }
});

test('present_ui preserves open initial_state objects and decodes bridge JSON through Pi validation', { timeout: 15000 }, async t => {
  const home = isolate(t);
  const { stop } = await startServer();
  const { ctx } = context(home, SessionManager.inMemory(home));
  const { extensions: [extension], errors } = await discoverAndLoadExtensions([resolve('./src/index.ts')], home, home);
  assert.deepEqual(errors, []);
  try {
    const tool = extension.tools.get('present_ui')!.definition;
    const execute = async (initial_state: ToolCall['arguments'][string]) => {
      const args = validateToolArguments(tool, {
        type: 'toolCall', id: 'state', name: 'present_ui',
        arguments: { card_id: 'damage', kind: 'brief', title: 'Damage calculator',
          summary_markdown: 'Compare base damage.', html: '<p>Damage</p>', initial_state },
      });
      const result = await tool.execute('state', args, undefined, undefined, ctx);
      const { uid, status } = result.details as { uid: string; status: string };
      assert.equal(status, 'published');
      return readJson<Card>(join(home, 'cards', `${uid}.json`))!.initialState;
    };
    const initial = { baseDmg: 42, nested: { ok: true }, tags: ['fast'] };
    assert.deepEqual(await execute(initial), initial);
    const strRes = await tool.execute('raw-str', {
      card_id: 'damage-str', kind: 'brief', title: 'Damage calculator',
      summary_markdown: 'Compare base damage.', html: '<p>Damage</p>',
      initial_state: '{"baseDmg":42}' as unknown as Record<string, unknown>,
    }, undefined, undefined, ctx);
    const strUid = (strRes.details as { uid: string }).uid;
    assert.deepEqual(readJson<Card>(join(home, 'cards', strUid + '.json'))!.initialState, { baseDmg: 42 });
    const schema = JSON.parse(JSON.stringify(tool.parameters)).properties.initial_state;
    assert.equal(schema.type, 'object');
    assert.deepEqual(schema.additionalProperties, {});
    assert.ok(!('anyOf' in schema));
    assert.ok(!('patternProperties' in schema));
    for (const invalid of [[1, 2], 'not JSON', 42, true]) {
      await assert.rejects(execute(invalid), /initial_state/);
    }
    const linksArgs = validateToolArguments(tool, {
      type: 'toolCall', id: 'links-arr', name: 'present_ui',
      arguments: {
        card_id: 'links-card', kind: 'brief', title: 'Links card',
        summary_markdown: 'Inspect links.', html: '<p>Links</p>',
        links: [{ label: 'Workbench', url: 'http://10.23.5.101:51773/tests/colliders.html', group: 'Review', note: 'Live 3D' }],
      },
    });
    const linksRes = await tool.execute('links-arr', linksArgs, undefined, undefined, ctx);
    const linksUid = (linksRes.details as { uid: string }).uid;
    assert.deepEqual(readJson<Card>(join(home, 'cards', `${linksUid}.json`))!.links, [
      { label: 'Workbench', url: 'http://10.23.5.101:51773/tests/colliders.html', group: 'Review', note: 'Live 3D' },
    ]);
    const strLinksRes = await tool.execute('links-str', {
      card_id: 'links-str-card', kind: 'brief', title: 'Stringified links',
      summary_markdown: 'Inspect bridge JSON links.', html: '<p>Links</p>',
      links: JSON.stringify([{ label: 'PR #58', url: 'https://github.com/iaa-games/shelf-up/pull/58' }]) as unknown as import('../src/protocol.ts').CardLink[],
    }, undefined, undefined, ctx);
    const strLinksUid = (strLinksRes.details as { uid: string }).uid;
    assert.deepEqual(readJson<Card>(join(home, 'cards', `${strLinksUid}.json`))!.links, [
      { label: 'PR #58', url: 'https://github.com/iaa-games/shelf-up/pull/58' },
    ]);
  } finally {
    await extension.handlers.get('session_shutdown')![0]({ type: 'session_shutdown', reason: 'quit' }, ctx);
    await stop();
  }
});

test('Pi reconnects through a detached daemon and acknowledges a replay without a duplicate turn', { timeout: 15000 }, async t => {
  const home = isolate(t);
  const instance = await startServer();
  const manager = SessionManager.inMemory(home);
  const { ctx } = context(home, manager);
  const { extensions: [extension], runtime, errors } = await discoverAndLoadExtensions([resolve('./src/index.ts')], home, home);
  assert.deepEqual(errors, []);
  let entries = 0;
  let turns = 0;
  let stopped: Promise<void> | undefined;
  runtime.appendEntry = () => { entries++; };
  runtime.sendMessage = () => {
    turns++;
    // Drop the connection after Pi accepted the follow-up, before it could ACK.
    stopped = instance.stop();
  };
  try {
    const { uid } = await publish(instance.info, manager.getSessionId());
    const { commitId } = await (await post(instance.info, uid, { action: 'dismiss' })).json();
    await extension.handlers.get('session_start')![0]({ type: 'session_start', reason: 'resume' }, ctx);
    await eventually(() => stopped !== undefined);
    await stopped;
    assert.equal(snapshot(home, commitId).deliveryStatus, 'pending_delivery');
    await eventually(() => snapshot(home, commitId).deliveryStatus === 'delivered');
    assert.equal(entries, 1);
    assert.equal(turns, 1);
    const daemon = await ensureDaemon();
    assert.notEqual(daemon.pid, process.pid);
    await extension.handlers.get('session_shutdown')![0]({ type: 'session_shutdown', reason: 'quit' }, ctx);
    assert.ok(alive(daemon.pid));
  } finally {
    await extension.handlers.get('session_shutdown')![0]({ type: 'session_shutdown', reason: 'quit' }, ctx);
    await (stopped ?? instance.stop());
  }
});
