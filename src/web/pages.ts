import { randomUUID } from 'node:crypto';
import type { Card, CardDetail, Task } from '../protocol.ts';
import { hostScript, srcdoc } from './sandbox.ts';
import { host } from './styles.ts';

function escape(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function page(title: string, content: string, script: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(title)} · Pi UI Hub</title>
<style>${host}</style></head><body>${content}<script>${script}</script></body></html>`;
}

function project(card: Card) {
  return escape(card.cwd.split(/[\\/]/).filter(Boolean).at(-1) || card.cwd || 'Project');
}

const timestamp = new Intl.DateTimeFormat('en', {
  month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});

function stamp(card: Card) {
  return `<time datetime="${escape(card.updatedAt)}">${timestamp.format(new Date(card.updatedAt))}</time>`;
}

const statuses = { pending: 'Pending', unread: 'Unread', read: 'Read', committed: 'Submitted', dismissed: 'Dismissed', closed: 'Closed' };

function excerpt(markdown: string) {
  // Bound the work per row. This is a text preview, never rendered Markdown.
  const text = markdown.slice(0, 2048)
    .replace(/^\s*(?:#{1,6}|>|[-+*]|\d+\.)\s+/gm, '')
    .replace(/!?\[([^\]\n]*)\]\((?:[^()\n]|\([^()\n]*\))*\)/g, '$1')
    .replace(/[`*]|~~|(?<!\w)_{1,2}|_{1,2}(?!\w)/g, '')
    .replace(/\s+/g, ' ').trim();
  return escape(text);
}

function row(card: Card) {
  const name = card.sessionName || `Session ${card.sessionId.slice(0, 8)}`;
  return `<a class="row" href="/cards/${card.uid}">
<div class="headline"><h3>${escape(card.title)}</h3><span class="ui-badge ${card.status}">${statuses[card.status]}</span></div>
<p class="excerpt">${excerpt(card.summaryMarkdown)}</p>
<div class="byline"><strong>${project(card)}</strong><span title="${escape(card.sessionId)}">${escape(name)}</span>${stamp(card)}</div>
<small class="path" title="${escape(card.cwd)}">${escape(card.cwd)}</small></a>`;
}

function group(title: string, cards: Card[], empty: string) {
  const sessions = Map.groupBy(cards, card => card.sessionId);
  return `<section><h2>${title} <span>${cards.length}</span></h2>` +
    ([...sessions.values()].flat().map(row).join('') || `<p class="empty">${empty}</p>`) + '</section>';
}

export function renderInbox(cards: Card[], tasks: Task[] = [], query = new URLSearchParams()) {
  return page('Inbox', `<header class="masthead"><h1>Inbox</h1><span>Pi UI Hub</span><span id="live" role="status">Connecting…</span></header>
<main class="digest">
${group('Pending Decisions', cards.filter(c => c.status === 'pending'), 'No decisions waiting.')}
${group('Unread Briefs', cards.filter(c => c.status === 'unread'), 'No new briefs.')}
${group('Resolved', cards.filter(c => !['unread', 'pending'].includes(c.status)), 'Read and completed cards will appear here.')}
</main>`, `
const feed = new EventSource('/api/public/events');
const live = document.getElementById('live');
let request;
async function refresh() {
  request?.abort();
  request = new AbortController();
  try {
    const response = await fetch('/', { signal: request.signal });
    const main = new DOMParser().parseFromString(await response.text(), 'text/html').querySelector('main');
    if (!main) throw new Error();
    const focus = document.activeElement.getAttribute('href');
    document.querySelector('main').replaceWith(main);
    if (focus) document.querySelector('a[href="' + focus + '"]')?.focus({ preventScroll: true });
    live.textContent = 'Live';
  } catch (error) { if (error.name !== 'AbortError') live.textContent = 'Refresh failed. Reload the inbox.'; }
}
feed.onopen = refresh;
feed.onerror = () => live.textContent = 'Reconnecting…';
feed.addEventListener('inbox.changed', refresh);`);
}

function actions(card: Card) {
  if (card.status === 'unread') return '<button class="ui-btn secondary" data-action="read">Mark as read</button>';
  if (card.status !== 'pending') return '';
  return `<h2>Review draft</h2>
<dl id="preview" aria-live="polite"></dl>
<details id="raw" hidden><summary>Raw JSON</summary><pre></pre></details>
<label for="note">Note for this session (optional)</label>
<textarea class="ui-control" id="note" rows="2"></textarea>
<div class="actions"><button class="ui-btn" data-action="commit">Submit decision</button>
<button class="ui-btn secondary" data-action="dismiss">Dismiss</button></div>`;
}

export function renderCard(card: Card, detail?: CardDetail, query = new URLSearchParams()) {
  const nonce = randomUUID();
  const open = ['pending', 'unread'].includes(card.status);
  const resolved = !open && card.status !== 'read';
  return page(card.title, `<main class="memo">
<nav><a href="/"><svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M9 4l-6 6 6 6M3 10h14"/></svg>Inbox</a>
<strong>${project(card)}</strong><span class="ui-badge">${card.kind === 'brief' ? 'Brief' : 'Decision'}</span>${stamp(card)}</nav>
<h1>${escape(card.title)}</h1>
<iframe sandbox="allow-scripts" srcdoc="${escape(srcdoc(card, nonce))}" title="${escape(card.title)}"></iframe>
<details class="source"><summary>Source and static summary</summary>
<dl><dt>Project</dt><dd>${escape(card.cwd)}</dd><dt>Session</dt><dd>${escape(card.sessionName || '')} <code>${escape(card.sessionId)}</code></dd>
<dt>Card ID</dt><dd><code>${escape(card.cardId)}</code></dd></dl>
<h2>Static summary</h2><p>${escape(card.summaryMarkdown)}</p></details>
<footer><div id="controls"${resolved ? ' hidden' : ''}>${actions(card)}</div>
<p id="feedback" role="status">${open ? '' : statuses[card.status]}</p>
<a id="back" href="/"${open ? ' hidden' : ''}>Back to inbox</a></footer></main>`, hostScript(card, nonce));
}
