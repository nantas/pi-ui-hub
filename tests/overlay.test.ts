import assert from 'node:assert/strict';
import test from 'node:test';
import type { ExtensionUIContext, Theme } from '@earendil-works/pi-coding-agent';
import {
  getOsc8LinkAtColumn,
  stripTerminalSequences,
  visibleWidth,
  type Component,
  type TUI,
  type TuiMouseEvent,
} from '@earendil-works/pi-tui';
import { UiHubOverlay, WIDGET_KEY } from '../src/overlay.ts';
import type { DaemonInfo, Summary, SummaryItem } from '../src/protocol.ts';

function fakeTheme(): Theme {
  return {
    fg: (_color: string, text: string) => `\x1b[36m${text}\x1b[39m`,
    bg: (_color: string, text: string) => `\x1b[40m${text}\x1b[49m`,
    bold: (text: string) => `\x1b[1m${text}\x1b[22m`,
    italic: (text: string) => `\x1b[3m${text}\x1b[23m`,
    underline: (text: string) => `\x1b[4m${text}\x1b[24m`,
    inverse: (text: string) => `\x1b[7m${text}\x1b[27m`,
    strikethrough: (text: string) => `\x1b[9m${text}\x1b[29m`,
  } as unknown as Theme;
}

const sampleInfo: DaemonInfo = {
  version: 1,
  capabilities: ['summary-items', 'open-link'],
  pid: 1234,
  bindHost: '0.0.0.0',
  port: 4319,
  localUrl: 'http://127.0.0.1:4319',
  lanUrls: ['http://192.168.1.10:4319', 'http://10.0.0.2:4319'],
  localIPCKey: 'secret',
  startedAt: '2026-12-22T00:00:00.000Z',
};

function makeItem(index: number, kind: 'brief' | 'decision', title: string): SummaryItem {
  return {
    uid: `uid-${index}`,
    cardId: `card-${index}`,
    title,
    kind,
    status: kind === 'decision' ? 'pending' : 'unread',
    updatedAt: `2026-12-22T00:00:0${index}.000Z`,
  };
}

function makeSummary(items: SummaryItem[]): Summary {
  const unreadBriefs = items.filter(item => item.status === 'unread').length;
  const pendingDecisions = items.length - unreadBriefs;
  return {
    pendingDecisions,
    unreadBriefs,
    latest: items[0] && { uid: items[0].uid, title: items[0].title },
    items,
  };
}

function makeUiHarness(toolsExpanded = false) {
  let mounted: Component | undefined;
  let renderRequests = 0;
  const placements: (string | undefined)[] = [];
  const calls: ('mount' | 'clear')[] = [];
  const theme = fakeTheme();
  const tui = {
    requestRender() { renderRequests++; },
  } as unknown as TUI;

  const uiCtx = {
    theme,
    getToolsExpanded: () => toolsExpanded,
    setWidget(
      key: string,
      content: ((tui: TUI, theme: Theme) => Component) | undefined,
      options?: { placement?: string },
    ) {
      assert.equal(key, WIDGET_KEY);
      if (typeof content === 'function') {
        placements.push(options?.placement);
        mounted = content(tui, theme);
        calls.push('mount');
      } else {
        mounted = undefined;
        calls.push('clear');
      }
    },
  } as unknown as ExtensionUIContext;

  return {
    uiCtx,
    theme,
    get mounted() { return mounted; },
    get renderRequests() { return renderRequests; },
    setToolsExpanded(value: boolean) { toolsExpanded = value; },
    placements,
    calls,
  };
}

test('UiHubOverlay renders Chinese tree with dedicated OSC-8 click tags and no raw URLs', () => {
  const harness = makeUiHarness();
  const overlay = new UiHubOverlay(harness.uiCtx, { supportsHyperlinks: () => true });
  const d1 = makeItem(1, 'decision', '确认发布窗口与回滚策略');
  const b1 = makeItem(2, 'brief', '阶段简报：渲染管线重构完成');
  overlay.updateSummary(makeSummary([d1, b1]), sampleInfo);

  assert.deepEqual(harness.placements, ['aboveEditor']);
  assert.ok(harness.mounted);
  const lines = harness.mounted.render(80);
  assert.equal(lines.length, 4); // heading + 2 items + trailing spacer
  assert.equal(lines.at(-1), '');

  const plain = lines.map(line => stripTerminalSequences(line));
  assert.equal(plain[0], '● UI Hub (2) · 1 待决策 · 1 未读简报');
  assert.match(plain[1], /^├─ ! 确认发布窗口与回滚策略  去决策 ↗$/);
  assert.match(plain[2], /^└─ ○ 阶段简报：渲染管线重构完成  查看 ↗$/);
  assert.ok(lines[1].includes('\x1b[4m去决策 ↗\x1b[24m'));
  assert.ok(lines[2].includes('\x1b[4m查看 ↗\x1b[24m'));
  // Raw URL must never appear in visible terminal text when OSC-8 is enabled.
  for (const text of plain) assert.doesNotMatch(text, /http:\/\//);

  // Only the action tag links to the first advertised LAN address.
  assert.equal(getOsc8LinkAtColumn(lines[1], 6), undefined);
  assert.equal(getOsc8LinkAtColumn(lines[1], visibleWidth(lines[1]) - 2), 'http://192.168.1.10:4319/open/uid-1');
  assert.equal(getOsc8LinkAtColumn(lines[2], 6), undefined);
  assert.equal(getOsc8LinkAtColumn(lines[2], visibleWidth(lines[2]) - 2), 'http://192.168.1.10:4319/open/uid-2');
});

test('UiHubOverlay truncates long titles without clipping OSC-8 tags and respects width', () => {
  const harness = makeUiHarness();
  const overlay = new UiHubOverlay(harness.uiCtx, { supportsHyperlinks: () => true });
  const item = makeItem(1, 'brief', '这是一条非常长非常长非常长非常长非常长非常长的简报标题用来验证列宽截断\n带换行');
  overlay.updateSummary(makeSummary([item]), sampleInfo);

  const width = 44;
  const lines = harness.mounted!.render(width);
  for (const line of lines) {
    assert.ok(visibleWidth(line) <= width, `line exceeded width ${width}: ${visibleWidth(line)}`);
  }
  const plainRow = stripTerminalSequences(lines[1]);
  assert.match(plainRow, /…  查看 ↗$/);
  assert.equal(getOsc8LinkAtColumn(lines[1], visibleWidth(lines[1]) - 2), 'http://192.168.1.10:4319/open/uid-1');
});

test('UiHubOverlay falls back to plain open URL when terminal lacks OSC-8 hyperlinks, including 80-column UUID rows', () => {
  const harness = makeUiHarness();
  const overlay = new UiHubOverlay(harness.uiCtx, { supportsHyperlinks: () => false });
  const decisionUuid = '123e4567-e89b-12d3-a456-426614174000';
  const briefUuid = '987e6543-e21b-12d3-a456-426614174999';
  overlay.updateSummary(makeSummary([
    { ...makeItem(1, 'decision', 'LaTeX 中文'), uid: decisionUuid },
    { ...makeItem(2, 'brief', '性能基线对比'), uid: briefUuid },
  ]), { ...sampleInfo, bindHost: '127.0.0.1', lanUrls: [] });

  // At 80 columns, real UUID URLs must stay complete for both decisions and briefs without overflowing width.
  const lines80 = harness.mounted!.render(80);
  for (const line of lines80) {
    assert.ok(visibleWidth(line) <= 80, `80-col line overflowed: ${visibleWidth(line)}`);
  }
  assert.match(
    stripTerminalSequences(lines80[1]),
    new RegExp(`LaTeX 中文.*http://127\\.0\\.0\\.1:4319/open/${decisionUuid}$`),
  );
  assert.match(
    stripTerminalSequences(lines80[2]),
    new RegExp(`http://127\\.0\\.0\\.1:4319/open/${briefUuid}$`),
  );
  assert.equal(getOsc8LinkAtColumn(lines80[1], visibleWidth(lines80[1]) - 2), undefined);

  // On wider terminals, both the action label and full URL appear.
  const lines100 = harness.mounted!.render(100);
  assert.ok(visibleWidth(lines100[1]) <= 100);
  assert.match(
    stripTerminalSequences(lines100[1]),
    new RegExp(`LaTeX 中文  去决策 http://127\\.0\\.0\\.1:4319/open/${decisionUuid}$`),
  );
});

test('plain links retain the entire LAN URL for pending and read rows in 80 columns', () => {
  const harness = makeUiHarness();
  const overlay = new UiHubOverlay(harness.uiCtx, { supportsHyperlinks: () => false });
  const item = { ...makeItem(1, 'brief', '局域网简报'), uid: '123e4567-e89b-12d3-a456-426614174000' };
  const info = { ...sampleInfo, port: 65535, localUrl: 'http://127.0.0.1:65535', lanUrls: ['http://192.168.100.200:65535'] };
  overlay.updateSummary(makeSummary([item]), info);
  for (const route of ['open', 'cards']) {
    const line = harness.mounted!.render(80)[1];
    assert.ok(visibleWidth(line) <= 80);
    assert.ok(stripTerminalSequences(line).endsWith(`http://192.168.100.200:65535/${route}/${item.uid}`));
    if (route === 'open') overlay.markReadInTurn({ ...item, status: 'read' }, info);
  }
});

test('local-only links stay on loopback for both active and read rows', () => {
  const harness = makeUiHarness();
  const overlay = new UiHubOverlay(harness.uiCtx, { supportsHyperlinks: () => true });
  const info = { ...sampleInfo, bindHost: '127.0.0.1', lanUrls: [] };
  const item = { ...makeItem(1, 'brief', '本机简报'), uid: 'a/b' };
  const target = () => {
    const line = harness.mounted!.render(80)[1];
    return getOsc8LinkAtColumn(line, visibleWidth(line) - 2);
  };
  overlay.updateSummary(makeSummary([item]), info);
  assert.equal(target(), 'http://127.0.0.1:4319/open/a%2Fb');
  overlay.markReadInTurn({ ...item, status: 'read' }, info);
  assert.equal(target(), 'http://127.0.0.1:4319/cards/a%2Fb');
});

test('UiHubOverlay caps visible rows at 6, folds overflow, expands on Ctrl+O, and toggles collapse on heading click', () => {
  const harness = makeUiHarness();
  const overlay = new UiHubOverlay(harness.uiCtx, { supportsHyperlinks: () => true });
  const items = [
    makeItem(1, 'decision', '决策一'),
    makeItem(2, 'decision', '决策二'),
    makeItem(3, 'brief', '简报三'),
    makeItem(4, 'brief', '简报四'),
    makeItem(5, 'brief', '简报五'),
    makeItem(6, 'brief', '简报六'),
    makeItem(7, 'brief', '简报七'),
    makeItem(8, 'brief', '简报八'),
  ];
  overlay.updateSummary(makeSummary(items), sampleInfo);

  const compact = harness.mounted!.render(80).map(stripTerminalSequences);
  assert.equal(compact.length, 9); // heading + 6 items + overflow + trailing spacer
  assert.equal(compact[0], '● UI Hub (8) · 2 待决策 · 6 未读简报');
  assert.equal(compact[7], '└─ +2 条未显示（2 未读简报）');
  assert.equal(compact[8], '');

  // Expanding Pi tool outputs (Ctrl+O) shows every item with no overflow line.
  harness.setToolsExpanded(true);
  const expanded = harness.mounted!.render(80).map(stripTerminalSequences);
  assert.equal(expanded.length, 10); // heading + 8 items + trailing spacer
  assert.match(expanded[8], /^└─ ○ 简报八/);
  harness.setToolsExpanded(false);

  // Clicking heading row collapses; clicking item row passes through.
  const baseEvent: TuiMouseEvent = {
    type: 'click', button: 'left', x: 2, y: 0, screenX: 2, screenY: 0,
    width: 80, height: 9, shift: false, alt: false, ctrl: false,
  };
  assert.equal(harness.mounted!.handleMouse?.({ ...baseEvent, y: 1 }), undefined);
  assert.deepEqual(harness.mounted!.handleMouse?.(baseEvent), { handled: true });
  const collapsed = harness.mounted!.render(80).map(stripTerminalSequences);
  assert.deepEqual(collapsed, ['● UI Hub (8) · 2 待决策 · 6 未读简报', '└─ 已折叠 · 点击标题展开', '']);
  assert.deepEqual(harness.mounted!.handleMouse?.(baseEvent), { handled: true });
  assert.equal(harness.mounted!.render(80).length, 9);
});

test('UiHubOverlay keeps clicked read brief visible with strikethrough until next turn', () => {
  const harness = makeUiHarness();
  const overlay = new UiHubOverlay(harness.uiCtx, { supportsHyperlinks: () => true });
  const b1 = makeItem(1, 'brief', '渲染管线报告');
  overlay.updateSummary(makeSummary([b1]), sampleInfo);
  assert.equal(harness.calls.length, 1);

  // Brief is clicked and marked read -> top count immediately becomes 0, row stays visible as read.
  overlay.markReadInTurn({ ...b1, status: 'read' }, sampleInfo);
  overlay.updateSummary(makeSummary([]), sampleInfo);
  assert.ok(harness.mounted);
  assert.ok(harness.renderRequests >= 2);
  const readLines = harness.mounted!.render(80);
  const plain = readLines.map(stripTerminalSequences);
  assert.equal(plain[0], '○ UI Hub (0) · 本轮已读 1');
  assert.equal(plain[1], '└─ ✓ 渲染管线报告  已读 ↗');
  assert.ok(readLines[1].includes('\x1b[9m'));
  assert.equal(getOsc8LinkAtColumn(readLines[1], visibleWidth(readLines[1]) - 2), 'http://192.168.1.10:4319/cards/uid-1');

  // Next turn clears recently read briefs and unmounts the widget.
  overlay.hideReadFromPreviousTurn();
  assert.equal(harness.mounted, undefined);
  assert.equal(harness.calls.at(-1), 'clear');

  // Re-publishing a brief clears its read state cleanly.
  overlay.markReadInTurn({ ...b1, status: 'read' }, sampleInfo);
  overlay.updateSummary(makeSummary([b1]), sampleInfo);
  assert.ok(harness.mounted);
  const reopened = (harness.mounted as Component).render(80).map(stripTerminalSequences);
  assert.equal(reopened[0], '● UI Hub (1) · 1 未读简报');
  assert.match(reopened[1], /^└─ ○ 渲染管线报告  查看 ↗$/);
});
