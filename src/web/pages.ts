import { randomUUID } from 'node:crypto';
import type { Card } from '../protocol.ts';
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

function metadata(card: Card) {
  return `${escape(card.sessionName || 'Session')} <small>${escape(card.sessionId)}</small><code class="project">${escape(card.cwd)}</code>`;
}

function stamp(card: Card) {
  return `<time datetime="${card.updatedAt}">${card.updatedAt.slice(0, 16).replace('T', ' ')} UTC</time>`;
}

function badge(card: Card) {
  return `<span class="ui-badge ${card.status}">${card.status}</span>`;
}

function group(title: string, cards: Card[], empty: string) {
  const sessions = Map.groupBy(cards, card => card.sessionId);
  return `<section><h2>${title} <span>${cards.length}</span></h2>` +
    ([...sessions.values()].map(items => `<h3>${metadata(items[0])}</h3>` + items.map(card =>
      `<a class="row" href="/cards/${card.uid}"><strong>${escape(card.title)}</strong>${badge(card)}${stamp(card)}</a>`
    ).join('')).join('') || `<p class="empty">${empty}</p>`) + '</section>';
}

export function renderInbox(cards: Card[]) {
  return page('Inbox', `<nav>Pi UI Hub <span id="live" role="status">Connecting…</span></nav>
<main><h1>Inbox</h1>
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

export function renderCard(card: Card) {
  const nonce = randomUUID();
  const closed = ['closed', 'dismissed', 'committed'].includes(card.status);
  return page(card.title, `<nav><a href="/">Back to inbox</a>${stamp(card)}</nav>
<main><header class="ui-stack"><div>${badge(card)} <small>${card.kind} / ${escape(card.cardId)}</small></div>
<h1>${escape(card.title)}</h1><div>${metadata(card)}</div>
<details><summary>Static summary</summary><pre>${escape(card.summaryMarkdown)}</pre></details></header>
<iframe sandbox="allow-scripts" srcdoc="${escape(srcdoc(card, nonce))}" title="${escape(card.title)}"></iframe>
<footer><div id="controls"${closed ? ' hidden' : ''}>
<details><summary>Review draft</summary><pre id="preview"></pre></details>
<label for="note">Note for this session (optional)</label>
<textarea class="ui-control" id="note" rows="2"></textarea>
<div class="actions">
${card.status === 'unread' ? '<button class="ui-btn" data-action="read">Mark read</button>' : ''}
<button class="ui-btn${card.kind === 'brief' ? ' secondary' : ''}" data-action="commit">Commit</button>
<button class="ui-btn secondary" data-action="dismiss">Dismiss</button></div></div>
<p id="feedback" role="status"></p></footer></main>`, hostScript(card, nonce));
}
