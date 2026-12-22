export const base = `
:root {
  color-scheme: light dark;
  --ui-bg: #f5f7f6; --ui-surface: #fff; --ui-border: #ccd6d1;
  --ui-text: #152923; --ui-muted: #52645e; --ui-accent: #006852; --ui-on-accent: #fff;
  --ui-ok: #166634; --ui-warn: #924307; --ui-danger: #b52e30;
  --ui-font: system-ui, sans-serif; --ui-mono: ui-monospace, monospace;
  font: 100%/1.55 var(--ui-font); color: var(--ui-text); background: var(--ui-bg);
  caret-color: var(--ui-accent); accent-color: var(--ui-accent);
  scrollbar-color: var(--ui-muted) var(--ui-bg);
}
@media(prefers-color-scheme:dark) {
  :root {
    --ui-bg: #121917; --ui-surface: #1a2522; --ui-border: #3e514a;
    --ui-text: #e7f2ed; --ui-muted: #acbfb8; --ui-accent: #7de0bc; --ui-on-accent: #112920;
    --ui-ok: #86dca1; --ui-warn: #ffba79; --ui-danger: #ff9e9e;
  }
}
* { box-sizing: border-box; min-width: 0 }
body { margin: 0; overflow-wrap: anywhere }
::selection { background: var(--ui-accent); color: var(--ui-on-accent) }
:focus-visible { outline: 3px solid var(--ui-accent); outline-offset: 3px }
a { color: var(--ui-accent); text-underline-offset: .18em }
code, pre { font: .88rem/1.6 var(--ui-mono); white-space: pre-wrap }
h1,h2,h3,p { margin: 0; text-wrap: pretty }
h1,h2,h3 { line-height: 1.2; letter-spacing: -.025em; text-wrap: balance }
.ui-stack, .ui-grid { display: grid; gap: 1rem }
.ui-grid { grid-template-columns: repeat(auto-fit, minmax(min(14rem, 100%), 1fr)) }
.ui-card, .ui-callout { background: var(--ui-surface); border: 1px solid var(--ui-border); border-radius: 12px; padding: 1rem }
.ui-callout, .ui-badge { color: var(--ui-accent); background: color-mix(in srgb, currentColor 9%, var(--ui-surface)) }
.ui-kpi { font-weight: 650; font-size: 1.75rem; letter-spacing: -.03em }
.ui-table { width: 100%; border-collapse: collapse; text-align: left }
.ui-table :is(th,td) { padding: .62rem; border-bottom: 1px solid var(--ui-border) }
.ui-table, .ui-kpi, time { font-variant-numeric: tabular-nums }
.ui-badge { display: inline-block; border-radius: .4rem; padding: .2rem .55rem; font-size: .82rem; font-weight: 600 }
.ui-control, .ui-btn { font: inherit; border-radius: .5rem; padding: .6rem .9rem; min-height: 44px }
.ui-control { width: 100%; color: inherit; background: var(--ui-surface); border: 1px solid var(--ui-muted) }
input[type=range] { width: 100%; padding-inline: 0 }
input:is([type=checkbox],[type=radio]) { width: 1.2rem; height: 1.2rem; vertical-align: middle }
.ui-btn { background: var(--ui-accent); color: var(--ui-on-accent); border: 1px solid transparent; font-weight: 600; cursor: pointer }
.ui-btn:hover:not(:disabled) { filter: brightness(1.12) }
.ui-btn:disabled { opacity: .6; cursor: wait }
`;

export const host = base + `
body { max-width: 60rem; margin: auto; padding: 0 clamp(1rem, 5vw, 3rem) 3rem }
nav, .row, .actions { display: flex; align-items: center; flex-wrap: wrap; gap: .75rem }
nav, .row { justify-content: space-between }
nav { min-height: 4rem; border-bottom: 1px solid var(--ui-border); margin-bottom: 2rem }
nav a { font-weight: 650; text-decoration: none }
h1 { font-size: clamp(1.8rem, 5vw, 2.4rem) }
h2 { font-size: 1.25rem; margin: 2.5rem 0 .75rem }
h2 span { font-variant-numeric: tabular-nums; color: var(--ui-muted); margin-left: .35rem }
h3 { font-size: 1rem; margin: 1.4rem 0 .35rem; font-weight: 600 }
small, time, .empty, code, nav span { color: var(--ui-muted); font-size: .86rem }
h3 code, .project { display: block; font-weight: 400; letter-spacing: normal; margin-top: .25rem }
.row { padding: .95rem .6rem; text-decoration: none; border-top: 1px solid var(--ui-border); background: var(--ui-surface) }
.row:hover { background: color-mix(in srgb, var(--ui-accent) 7%, var(--ui-surface)) }
.row strong { flex: 1 1 16rem; font-weight: 600 }
.pending { color: var(--ui-warn) }
iframe { width: 100%; border: none; display: block; height: 280px }
details { padding: .6rem 0 }
summary { cursor: pointer; color: var(--ui-accent); font-weight: 550 }
pre { max-height: 22rem; overflow: auto }
header { margin-bottom: 1rem }
footer { margin-top: 1rem; padding-top: 1rem; border-top: 1px solid var(--ui-border) }
.secondary { background: var(--ui-surface); color: var(--ui-text); border-color: var(--ui-border) }
#feedback { color: var(--ui-ok); font-weight: 600 }
#feedback.error { color: var(--ui-danger) }
@media (max-width: 36rem) { .row strong { flex-basis: 100% } .actions .ui-btn { flex: auto } }
`;
