import assert from 'node:assert/strict';
import test from 'node:test';
import { sortLanAddresses, startServer } from '../src/daemon/server.ts';
import { validatePublication } from '../src/protocol.ts';
import { hostCsp, localHostImageSources, sandboxCsp } from '../src/web/sandbox.ts';
import { isolate, post, publish } from './helpers.ts';

test('management routes require the local key and public pages never disclose it', { timeout: 10000 }, async t => {
  isolate(t);
  const { info, stop } = await startServer();
  t.after(stop);
  for (const path of ['/api/cards', '/api/sessions/A/events', '/api/sessions/A/summary', '/api/commits/id/ack']) {
    for (const headers of [new Headers(), new Headers({ 'X-Pi-Local-Key': 'wrong' })]) {
      const res = await fetch(info.localUrl + path, { method: path.includes('sessions') ? 'GET' : 'POST', headers, signal: t.signal });
      assert.equal(res.status, 401);
    }
  }
  const { uid } = await publish(info, 'A');
  for (const path of ['/', '/api/health', `/cards/${uid}`]) {
    const response = await fetch(info.localUrl + path);
    assert.equal(response.status, 200);
    assert.ok(!(await response.text()).includes(info.localIPCKey));
  }
  const publicEvents = await fetch(`${info.localUrl}/api/public/events`, { signal: t.signal });
  assert.equal(publicEvents.headers.get('Content-Type'), 'text/event-stream');
  const stream = publicEvents.body!.getReader();
  await stream.read();
  await publish(info, 'B');
  assert.equal(new TextDecoder().decode((await stream.read()).value), 'event: inbox.changed\ndata: {}\n\n');
  await stream.cancel();
});

test('untrusted HTML, script, summary and state stay inside the isolated view', { timeout: 10000 }, async t => {
  isolate(t);
  const { info, stop } = await startServer();
  t.after(stop);
  const hostile = '"></iframe><script>parent.bad = true</script>';
  const { uid } = await publish(info, 'A', { title: hostile, summaryMarkdown: hostile, html: hostile,
    script: 'const sample = "</script>";', initialState: { sample: hostile } });
  const inbox = await (await fetch(info.localUrl)).text();
  for (const field of ['Pending Decisions', 'Unread Briefs', 'Resolved', 'Session A', '/demo', '/api/public/events', uid]) {
    assert.ok(inbox.includes(field), field);
  }
  assert.ok(!inbox.includes(hostile));
  assert.equal(inbox.match(/<script>/g)?.length, 1);
  assert.equal(inbox.match(/<\/script>/g)?.length, 1);
  assert.ok(!inbox.includes('</iframe>'));
  const cardRes = await fetch(`${info.localUrl}/cards/${uid}`);
  assert.equal(cardRes.headers.get('content-security-policy'), hostCsp([]));
  const page = await cardRes.text();
  const frame = /<iframe sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" srcdoc="([^"]+)" title=/.exec(page);
  assert.ok(frame);
  assert.doesNotMatch(page, /allow-same-origin/);
  assert.equal(page.match(/<\/iframe>/g)?.length, 1);
  assert.equal(page.match(/<\/script>/g)?.length, 1);
  assert.ok(!page.includes(hostile));
  const document = frame[1].replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
  assert.ok(document.includes(hostile));
  assert.ok(document.includes('const sample = "<\\/script>";'));
  assert.ok(document.includes(`http-equiv="Content-Security-Policy" content="${sandboxCsp([])}"`));
  for (const field of ['--ui-bg', '--ui-surface', '--ui-accent', 'prefers-color-scheme:dark', '.ui-stack', '.ui-grid',
    '.ui-card', '.ui-kpi', '.ui-table', '.ui-badge', '.ui-control', '.ui-btn', '.ui-callout', 'window.ui',
    '.ui-prose', '.ui-lede', '.ui-options', '.ui-choice', '.ui-wide', '.ui-stat-row', '.ui-evidence',
    'setDraft(patch)', 'commit(payload', 'resize(height)', 'ResizeObserver', 'parent.postMessage']) assert.ok(document.includes(field), field);
  for (const field of ['Static summary', 'Review draft', 'event.source !== frame.contentWindow', "event.origin !== 'null'",
    'data?.uid !== uid', 'data.nonce !== nonce', 'data-action="commit"', 'data-action="dismiss"']) assert.ok(page.includes(field), field);
  const before = /revision = "([^"]+)"/.exec(page)![1];
  await publish(info, 'A');
  assert.equal((await post(info, uid, { revision: before })).status, 409);
  assert.equal((await post(info, uid, { committedState: [] })).status, 400);
  assert.equal((await post(info, uid, {}, 'read')).status, 409);
  const brief = await publish(info, 'B', { kind: 'brief' });
  assert.match(await (await fetch(`${info.localUrl}/cards/${brief.uid}`)).text(), /data-action="read"/);
});

test('inbox excerpts preserve meaning and escape plain text after removing Markdown', { timeout: 10000 }, async t => {
  isolate(t);
  const { info, stop } = await startServer();
  t.after(stop);
  await publish(info, 'A', {
    cwd: '/work/forest/', sessionName: 'Combat & design',
    summaryMarkdown: '## **结论**\n\n保留 `hit_stop`，见 [对比](https://example.com/results)。\n- *Keep* <script> & 2 < 3.'
  });
  const inbox = await (await fetch(info.localUrl)).text();
  for (const field of ['>forest<', '/work/forest/', 'Combat &amp; design',
    '结论 保留 hit_stop，见 对比。 Keep &lt;script&gt; &amp; 2 &lt; 3.']) assert.ok(inbox.includes(field), field);
  assert.ok(!inbox.includes('https://example.com/results'));
});

test('briefs offer only a read action and decisions expose draft review until resolved', { timeout: 10000 }, async t => {
  isolate(t);
  const { info, stop } = await startServer();
  t.after(stop);
  const page = async (uid: string) => (await (await fetch(`${info.localUrl}/cards/${uid}`)).text()).split('<script>')[0];
  const brief = await publish(info, 'A', { kind: 'brief' });
  const unread = await page(brief.uid);
  assert.ok(unread.includes('Mark as read'));
  assert.ok(!/data-action="(commit|dismiss)"|<textarea|Review draft|id="preview"/.test(unread));
  assert.equal((await post(info, brief.uid, {}, 'read')).status, 200);
  const read = await page(brief.uid);
  assert.ok(read.includes('Back to inbox'));
  assert.ok(!read.includes('data-action='));
  assert.equal((await post(info, brief.uid, {})).status, 200);
  const decision = await publish(info, 'B', { initialState: { day: 'Monday', plan: { retry: true } } });
  const pending = await page(decision.uid);
  for (const field of ['Decision', 'Review draft', 'Raw JSON', '<textarea', 'Submit decision', 'Dismiss']) {
    assert.ok(pending.includes(field), field);
  }
  assert.ok(!pending.includes('data-action="read"'));
  assert.equal((await post(info, decision.uid, { action: 'dismiss' })).status, 200);
  const dismissed = await page(decision.uid);
  assert.ok(dismissed.includes('Dismissed'));
  assert.ok(!dismissed.includes('data-action='));
});

test('sandbox stylesheet distinguishes active vs inactive toggle buttons and preserves host notes over empty iframe notes', { timeout: 10000 }, async t => {
  isolate(t);
  const { info, stop } = await startServer();
  t.after(stop);
  const { uid } = await publish(info, 'A', { html: '<button class="ui-btn" aria-pressed="true">A</button><button class="ui-btn" aria-pressed="false">B</button>' });
  const raw = await (await fetch(info.localUrl + '/cards/' + uid)).text();
  assert.ok(raw.includes('[aria-pressed="false"]'));
  assert.ok(raw.includes('[aria-pressed="true"]'));
  assert.ok(raw.includes("typeof note === 'string' && note.trim() ? note : document.getElementById('note')?.value"));
});

test('card links validate strictly, render orthogonally above the iframe, and preserve strict iframe CSP', { timeout: 10000 }, async t => {
  isolate(t);
  const { info, stop } = await startServer();
  t.after(stop);
  const { uid } = await publish(info, 'A', {
    links: [
      { label: 'PR #58', url: 'https://github.com/iaa-games/shelf-up/pull/58', group: 'GitHub', note: 'Closes #57' },
      { label: 'Workbench', url: 'http://10.23.5.101:51773/tests/colliders.html?sku=dagashi_hand_drum', group: 'Review' },
      { label: 'Docs & Notes', url: 'http://10.23.5.101:51773/__dev/doc?path=README.md' },
    ],
  });
  const html = await (await fetch(`${info.localUrl}/cards/${uid}`)).text();
  const navIdx = html.indexOf('<nav class="card-links"');
  const frameIdx = html.indexOf('<iframe sandbox=');
  assert.ok(navIdx > 0 && frameIdx > navIdx, 'host links bar should render above the iframe');
  assert.ok(html.includes('href="https://github.com/iaa-games/shelf-up/pull/58" target="_blank" rel="noopener noreferrer"'));
  assert.ok(html.includes('href="http://10.23.5.101:51773/tests/colliders.html?sku=dagashi_hand_drum" target="_blank" rel="noopener noreferrer"'));
  assert.ok(html.includes('GitHub') && html.includes('Review') && html.includes('Closes #57'));

  for (const badUrl of ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,hi', 'docs/spec.md', '/relative/path']) {
    assert.throws(() => validatePublication({
      sessionId: 'S', cwd: '/tmp', cardId: 'bad', title: 'Bad', kind: 'brief',
      summaryMarkdown: 'summary', html: '<p>ok</p>',
      links: [{ label: 'Bad', url: badUrl }],
    }), /http\(s\) URL/);
  }
});

test('sortLanAddresses prioritizes RFC1918 LAN addresses ahead of TUN and link-local ranges', () => {
  assert.deepEqual(
    sortLanAddresses(['198.18.0.1', '169.254.10.2', '10.23.5.101', '192.168.1.20', '10.23.5.101']),
    ['10.23.5.101', '192.168.1.20', '198.18.0.1', '169.254.10.2'],
  );
});

test('localHostImageSources allows loopback and validated local IPv4 hosts while rejecting external or malformed entries', () => {
  const defaultSources = localHostImageSources();
  assert.equal(
    defaultSources,
    'data: blob: http://127.0.0.1:* http://localhost:* https://127.0.0.1:* https://localhost:*',
  );
  const lanSources = localHostImageSources([
    '10.10.10.77',
    '10.10.10.77',
    '192.168.1.20',
    '999.1.1.1',
    'evil.example.com',
    '10.10.10.77; script-src *',
  ]);
  assert.equal(
    lanSources,
    'data: blob: http://127.0.0.1:* http://localhost:* https://127.0.0.1:* https://localhost:* http://10.10.10.77:* https://10.10.10.77:* http://192.168.1.20:* https://192.168.1.20:*',
  );
  assert.ok(!lanSources.includes('evil.example.com'));
  assert.ok(!lanSources.includes('999.1.1.1'));
  assert.ok(!lanSources.includes('script-src'));
});

test('LAN-bound server allows same-host local-port images in both host header and iframe CSP', { timeout: 10000 }, async t => {
  isolate(t);
  process.env.PI_UI_HUB_HOST = '0.0.0.0';
  const { info, stop } = await startServer();
  t.after(stop);
  const lanIps = info.lanUrls.map(url => new URL(url).hostname);
  const { uid } = await publish(info, 'A', {
    html: `<img src="http://${lanIps[0] ?? '127.0.0.1'}:5193/preview.png" alt="preview">`,
  });
  const res = await fetch(`${info.localUrl}/cards/${uid}`);
  assert.equal(res.status, 200);
  const headerCsp = res.headers.get('content-security-policy') ?? '';
  assert.equal(headerCsp, hostCsp(lanIps));
  const page = await res.text();
  const frame = /srcdoc="([^"]+)"/.exec(page);
  assert.ok(frame);
  const document = frame[1].replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
  assert.ok(document.includes(`http-equiv="Content-Security-Policy" content="${sandboxCsp(lanIps)}"`));
  for (const ip of lanIps) {
    assert.ok(headerCsp.includes(`http://${ip}:* https://${ip}:*`), ip);
    assert.ok(document.includes(`http://${ip}:* https://${ip}:*`), ip);
  }
  assert.ok(document.includes("default-src 'none'"));
  assert.ok(document.includes("connect-src 'none'"));
  assert.ok(document.includes("font-src 'none'"));
  assert.ok(document.includes("form-action 'none'"));
});
