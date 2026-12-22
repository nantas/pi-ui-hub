export const base = `
:root {
  color-scheme: light dark;
  --ui-bg: #f9fafc; --ui-surface: #eef2f7; --ui-border: #c9d2df;
  --ui-text: #182637; --ui-muted: #546477; --ui-accent: #2155a1; --ui-on-accent: #f9fbff;
  --ui-ok: #216447; --ui-warn: #8b4b18; --ui-danger: #a12e39;
  --ui-font: system-ui, 'PingFang SC', 'Microsoft YaHei', sans-serif;
  --ui-heading: Charter, Georgia, 'Songti SC', 'Noto Serif CJK SC', serif;
  --ui-mono: ui-monospace, 'SFMono-Regular', Consolas, monospace;
  --measure: 42rem;
  font: 100%/1.55 var(--ui-font); font-variant-numeric: tabular-nums;
  color: var(--ui-text); background: var(--ui-bg);
  caret-color: var(--ui-accent); accent-color: var(--ui-accent);
  scrollbar-color: var(--ui-muted) var(--ui-bg);
}
@media(prefers-color-scheme:dark) {
  :root {
    --ui-bg: #151c25; --ui-surface: #202c3b; --ui-border: #415064;
    --ui-text: #e6edf7; --ui-muted: #afbed1; --ui-accent: #a4c8ff; --ui-on-accent: #142438;
    --ui-ok: #88d5b3; --ui-warn: #f1bc88; --ui-danger: #ffadb4;
  }
}
* { box-sizing: border-box; min-width: 0 }
body { margin: 0; overflow-wrap: anywhere }
::selection { background: var(--ui-accent); color: var(--ui-on-accent) }
:focus-visible { outline: 2px solid var(--ui-accent); outline-offset: 3px }
a { color: var(--ui-accent); text-underline-offset: .18em }
code, pre { font: .9em/1.6 var(--ui-mono); white-space: pre-wrap }
code { background: var(--ui-surface); padding: .1em .25em; border-radius: .2rem }
h1,h2,h3,p,dl,dd,pre { margin: 0 }
p { text-wrap: pretty }
h1,h2,h3 { line-height: 1.3; text-wrap: balance }
h1 { font: bold 2.375rem/1.25 var(--ui-heading); letter-spacing: -.02em }
h2 { font-size: 1.25rem }
h3 { font-size: 1.125rem }
summary { color: var(--ui-muted); font: 500 .9375rem/1.5 var(--ui-font); padding: .7rem 0; cursor: pointer }
summary:hover, details[open] > summary { color: var(--ui-accent) }
.ui-badge { display: inline-block; padding: .13rem .5rem; border-radius: .25rem; font: 600 .8125rem/1.5 var(--ui-font);
  color: var(--ui-muted); background: color-mix(in srgb, currentColor 9%, var(--ui-bg)) }
.ui-btn, .ui-control { font: 1rem/1.45 var(--ui-font); border-radius: .375rem; padding: .62rem 1rem; min-height: 44px }
.ui-control { width: 100%; color: inherit; background: var(--ui-bg); border: 1px solid var(--ui-muted) }
.ui-control:enabled:hover { border-color: var(--ui-accent) }
.ui-control::placeholder { color: var(--ui-muted) }
.ui-btn { font-weight: 600; cursor: pointer; color: var(--ui-on-accent); background: var(--ui-accent); border: 1px solid transparent }
.ui-btn.secondary, :is(button,.ui-btn):is([aria-pressed="false"],[aria-selected="false"],[data-active="false"]) {
  color: var(--ui-text); background: transparent; border: 1px solid var(--ui-border); font-weight: 500
}
.ui-btn.secondary { color: var(--ui-accent); font-weight: 600 }
:is(button,.ui-btn):is([aria-pressed="true"],[aria-selected="true"],[data-active="true"]) {
  color: var(--ui-on-accent); background: var(--ui-accent); border: 1px solid var(--ui-accent); font-weight: 650
}
.ui-btn:enabled:hover { background: color-mix(in srgb, var(--ui-accent) 85%, var(--ui-text)) }
:is(.ui-btn.secondary,button[aria-pressed="false"],.ui-btn[aria-pressed="false"],button[aria-selected="false"],.ui-btn[aria-selected="false"],button[data-active="false"],.ui-btn[data-active="false"]):enabled:hover {
  color: var(--ui-accent); background: var(--ui-surface); border-color: currentColor
}
.ui-btn:enabled:active { opacity: .8 }
:disabled { opacity: .65; cursor: not-allowed }
@media (max-width: 36rem) { h1 { font-size: 1.875rem } }
`;

export const sandbox = base + `
body { display: flow-root; padding: 6px max(6px, (100% - var(--measure)) / 2); font-size: 1.125rem; line-height: 1.72 }
article, .ui-prose { line-height: 1.72 }
:is(body,article,section,.ui-prose,.ui-evidence) > :where(p,ul,ol,blockquote,pre,table,fieldset,div,details,section,article) + * { margin-block-start: 1em }
:where(body,article,.ui-prose,section) > label { display: block; font-weight: 500 }
:where(body,article,.ui-prose,section) > :is(h2,h3):not(:first-child) { margin-top: 1.6em }
h2,h3 { margin-bottom: .5em }
h2 { font-size: 1.375rem }
h3 { font-size: 1.1875rem }
.ui-lede { font-size: 1.25rem; font-weight: 500; line-height: 1.72; color: var(--ui-text) }
ul,ol { padding-inline-start: 1.45em; margin-block-end: 0 }
li + li { margin-top: .4em }
blockquote { margin-inline: 1.25em; color: var(--ui-muted); font-family: var(--ui-heading) }
hr { border: 0; border-top: 1px solid var(--ui-border); margin: 2rem 0 }
pre { background: var(--ui-surface); padding: .875rem; overflow: auto }
img,svg,video,canvas { max-width: 100%; height: auto }
.ui-wide { margin-inline: calc(50% - 50vw + 6px); overflow-x: auto }
.ui-evidence { margin-top: 1.75rem; color: var(--ui-muted); font-size: .9375rem; border-top: 1px solid var(--ui-border) }
.ui-evidence > summary + * { margin-top: .25rem }
.ui-stack,.ui-grid { display: grid; gap: 1rem }
:is(.ui-stack,.ui-grid) > * { margin-block: 0 }
.ui-grid { grid-template-columns: repeat(auto-fit, minmax(min(14rem, 100%), 1fr)) }
.ui-card,.ui-callout { background: var(--ui-surface); padding: 1rem 1.25rem; border-radius: .75rem }
.ui-callout { color: var(--ui-accent) }
.ui-kpi { font-size: 1.375rem; font-weight: 650 }
.ui-stat-row { display: flex; flex-wrap: wrap; gap: .5rem 1.5rem; color: var(--ui-accent); font-size: 1rem; font-weight: 600 }
.ui-stat-row > * { display: inline-flex; align-items: baseline; gap: .45rem }
.ui-stat-row span { color: var(--ui-muted); font-weight: 450 }
.ui-table { width: 100%; border-collapse: collapse; font-size: 1rem; text-align: start }
.ui-table :is(th,td) { padding: .65rem .5rem; border-bottom: 1px solid var(--ui-border); text-align: inherit; vertical-align: top }
.ui-table th { background: var(--ui-surface) }
.ui-options { padding: 0; margin-inline: 0; border: 0; display: grid; gap: .5rem }
.ui-options legend { font-weight: 600; padding: 0 0 .6rem }
label.ui-control { display: grid; gap: .35rem; padding: .75rem 1rem; background: var(--ui-surface); border-color: var(--ui-border) }
.ui-choice { display: flex; align-items: center; gap: .8rem; padding: .75rem 1rem; border: 1px solid var(--ui-border);
  border-radius: .375rem; min-height: 44px; font-size: 1rem; cursor: pointer }
.ui-choice:hover { background: var(--ui-surface) }
.ui-choice:is(.is-selected,:has(:checked)) {
  color: var(--ui-text); background: color-mix(in srgb, var(--ui-accent) 13%, var(--ui-bg));
  border: 2px solid var(--ui-accent); padding: calc(.75rem - 1px) calc(1rem - 1px)
}
.ui-choice:has(:disabled) { cursor: not-allowed; color: var(--ui-muted) }
input[type=range] { width: 100%; min-height: 44px; margin: 0; padding: 0; cursor: pointer }
input:is([type=checkbox],[type=radio]) { flex: none; width: 1.2rem; height: 1.2rem; margin: 0; vertical-align: middle }
@media (max-width: 36rem) { body { font-size: 1.0625rem } .ui-lede { font-size: 1.1875rem } }
`;

export const host = base + `
body { max-width: 64rem; margin: auto; padding: 0 1.5rem 4rem }
.masthead, .digest, nav { max-width: 48rem; margin: auto }
.masthead, nav, .byline, .headline, .actions { display: flex; align-items: center; gap: .6rem 1rem; flex-wrap: wrap }
.masthead, nav { border-bottom: 1px solid var(--ui-text); padding: 1.25rem 0 }
.masthead { align-items: baseline; font-weight: 600; padding-top: 2.5rem }
.masthead h1 { font-size: 2.875rem }
#live, time { margin-left: auto; font-size: .875rem; color: var(--ui-muted); font-weight: 400 }
.digest h2 { font-size: 1.0625rem; margin: 2rem 0 0; padding-bottom: .75rem; border-bottom: 1px solid var(--ui-border) }
.digest h2 span { color: var(--ui-muted); margin-left: .35rem; font-weight: 400 }
.empty { margin-top: 1rem; color: var(--ui-muted) }
.row { display: block; padding: 1.25rem 0; color: inherit; text-decoration: none }
.row + .row { border-top: 1px solid var(--ui-border) }
.byline { font-size: .875rem; color: var(--ui-muted); gap: .25rem .8rem; margin-top: .75rem }
.byline strong { color: var(--ui-text) }
.headline { margin-bottom: .375rem; align-items: baseline }
.headline h3 { font: bold 1.5625rem/1.35 var(--ui-heading); flex: 1 }
.row:is(:hover,:focus-visible) h3 { color: var(--ui-accent); text-decoration: underline; text-underline-offset: .2em; text-decoration-thickness: 1px }
.pending { color: var(--ui-warn) }
.unread, nav .ui-badge { color: var(--ui-accent) }
.excerpt { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; line-height: 1.72; max-width: var(--measure) }
.path { display: block; color: var(--ui-muted); margin-top: .125rem; font-size: .8125rem; overflow: hidden; white-space: nowrap; text-overflow: ellipsis }
nav { font-size: .9375rem; gap: .5rem .875rem; padding-block: .875rem }
nav a { display: inline-flex; align-items: center; gap: .35rem; min-height: 44px; font-weight: 600; text-decoration: none }
nav a:hover { text-decoration: underline }
.memo > :is(h1,footer,details) { max-width: var(--measure); margin-inline: auto }
.memo h1 { margin-block: 2.5rem 1.25rem }
iframe { display: block; width: 100%; height: 18rem; border: 0 }
.source { font-size: .9375rem; color: var(--ui-muted) }
.source h2 { font-size: 1rem; margin: 1.25rem 0 .5rem }
.source p { white-space: pre-wrap; line-height: 1.72 }
dl { display: grid; grid-template-columns: fit-content(42%) 1fr; gap: .4rem 1.25rem }
dt { color: var(--ui-muted) }
footer { margin-top: 1rem; padding-top: 1.5rem; border-top: 1px solid var(--ui-border) }
#preview { margin: 1rem 0; font-weight: 550 }
#preview:empty::before { content: 'No choices yet.'; color: var(--ui-muted); font-weight: 400; grid-column: 1 / -1 }
#raw pre { max-height: 20rem; overflow: auto; background: var(--ui-surface); padding: .75rem }
footer label { display: block; margin-top: 1.25rem; font-size: .9375rem }
textarea { margin: .5rem 0 1rem; resize: vertical; display: block }
#feedback { color: var(--ui-ok); font-weight: 600 }
#feedback:not(:empty) { margin-bottom: .5rem }
#feedback.error { color: var(--ui-danger); margin-top: .75rem }
@media (prefers-reduced-motion:no-preference) { iframe[data-sized] { transition: height 160ms cubic-bezier(.16,1,.3,1) } }
@media (max-width: 46rem) {
  body { padding-inline: 1.25rem }
  iframe { width: calc(100% + 12px); margin-inline: -6px }
  .masthead { padding-top: 1.5rem }
  .masthead h1 { font-size: 2.375rem }
  .headline h3 { font-size: 1.375rem }
  .memo h1 { margin-block: 1.75rem 1rem }
  time { flex-basis: 100%; font-size: .8125rem }
  nav time { text-align: right }
  .actions { gap: .5rem }
}
`;
