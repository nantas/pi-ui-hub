---
name: pi-ui-hub
description: Maintain a session roadmap with ui_task for multi-step work, resumption and handoffs. Use present_ui for LAN briefs, interactive comparisons and asynchronous decisions.
---

# Author a Pi UI Hub card

Use conversation for a quick question or short update. Choose `brief` for a reader catching up without replying. Choose `decision` when a trade-off, editable plan or batch of choices should return to this session.

## Keep the roadmap current

1. On resume or after compaction call `ui_task({ action: "get" })`. Check the current goal, constraints and next step against the work. A new session starts empty. Verify the handoff and create a fresh plan in that session.
2. Use `set` for the goal and a short plan of outcomes the reader recognizes. Put the current action in `activity` and durable decisions in `constraints`. Keep paths, command logs and internal dispatch IDs out of step titles. Use only information suitable for everyone who can reach the listener.
3. Call `update` when a step changes, a decision changes the plan, or a blocker appears. Use `steps` to change statuses by ID. Supply a new `plan` when the sequence changes. Use the last returned `revision` when reconciling edits. On conflict read the current plan again. Updates are silent.
4. When progress depends on the reader, describe the exact request in `needYou`. Clear it with an empty string and update waiting steps when work resumes. Keep independent work moving. A request for more changes resolves a decision and leaves the goal open.
5. Call `complete` once the goal is met. Record the final activity and reconcile step statuses. This archives eligible messages. Closing Pi leaves the roadmap in place.

```js
ui_task({
  action: "set",
  goal: "Verify the revised product models",
  plan: [
    { id: "repair", title: "Repair the shells", status: "working" },
    { id: "review", title: "Review the revised samples", status: "pending" }
  ],
  constraints: ["Keep the original colors"]
})
ui_task({
  action: "update",
  steps: [{ id: "repair", status: "done" }, { id: "review", status: "need_you" }],
  activity: "The two revised samples are ready",
  needYou: "Check the underside and window detail"
})
```

Use `present_ui` for the review itself. The host adds the current roadmap automatically. A brief should say what changed since the last update, why it matters and what comes next. A decision should name the request, the reason to decide now, the recommendation and the effect of each choice.

## Write the answer first

Every card must open with concise, connected prose. Write it in the reader's language, as if replacing the best answer in a long Pi conversation. The host supplies the title.

1. Open an `<article class="ui-prose">` with a `<p class="ui-lede">`. State what you investigated or built and the conclusion that matters on return. For a decision, ask the exact question and recommend an answer.
2. Explain the turning point in one or two paragraphs. What changed your mind, what does it mean for the reader, and what consequence would a different choice have?
3. Introduce a table, calculator or option selector only after a sentence explains the question it answers. Use figures with units only where they change the judgment. Never nest cards.
4. Never open with orchestration metrics or KPI tiles. Put wave IDs, test counts, dependency and file counts, commit SHAs and verification commands in a collapsed `<details class="ui-evidence">` at the bottom. Omit it when there is no evidence to show.

For example, a briefing about a missed reply might read like this.

```html
<article class="ui-prose" lang="zh-CN">
  <p class="ui-lede">我们查清了上次回复消失的原因。现在即使 Pi 已经退出，你也可以先提交选择，回到原会话后再接着处理。</p>
  <p>当时手机收到了确认，但会话已经离线。我们把保存决定放在通知会话之前，这样重新打开会话时，还能取回未确认的回复。</p>
  <details class="ui-evidence">
    <summary>如何复查离线提交</summary>
    <code>node --test tests/daemon.test.ts</code>
  </details>
</article>
```

## Make every navigable reference clickable

Any object the reader can inspect or open—PRs, issues, commits, branches, repository docs or source files, live web workbenches, or preview URLs—must be presented as a clickable absolute `http://` or `https://` URL. Never leave bare PR/issue numbers (`PR #58`, `#57`), bare filenames, bare repo-relative paths (`docs/...`, `src/...`), or unreachable machine-local paths (`/var/folders/...`, `/tmp/...`, `/Users/...`, `~/.pi/...`) in a LAN card when a browser-reachable URL exists or the finding belongs inline in the prose.

Pass primary entry points via the optional `links` parameter (`[{ label, url, group?, note? }]`), which the host renders above the card iframe as native clickable links without popup restrictions; keep `group` free-form and orthogonal to the current workflow rather than inventing rigid categories. Links inside card HTML should also use full `http(s)` URLs with `target="_blank" rel="noopener noreferrer"`. When a repository already provides a live web workbench or preview page, link to its managed LAN URL instead of rendering and embedding large multi-image base64 payloads inside the card.

## Publish and collect a decision

Call `present_ui` with a stable `card_id`, a concise descriptive `title` (it appears directly as the one-line summary in the TUI pending dock, so state what the item is about rather than generic labels like "Update" or "Decision"), `kind`, non-empty `summary_markdown` and an `html` fragment. Lead the summary with the takeaway for the inbox excerpt. Include the reasoning and, for a decision, the options, recommendation and consequences so the exported summary stands alone. Keep sensitive information out of LAN-visible content. Reuse the ID to revise the same card. Use `action: "close"` with its ID, title, kind and summary to retire it without HTML.

Use a `fieldset.ui-options` with a `legend` and native inputs inside `label.ui-choice` rows. For preset or filter toggle buttons, set `aria-pressed="true"` on the active `.ui-btn` and `aria-pressed="false"` on inactive `.ui-btn` buttons (show a distinct custom label when manual edits diverge from presets). Show useful figures inline with `.ui-stat-row`. Wrap a wide `.ui-table` in a `.ui-wide` div. The host provides light and dark colors (`--ui-bg`, `--ui-surface`, `--ui-text`, `--ui-muted`, `--ui-border`, `--ui-accent`, `--ui-ok`, `--ui-warn`, `--ui-danger`) and fonts (`--ui-font`, `--ui-mono`). Existing `.ui-stack`, `.ui-grid`, `.ui-card`, `.ui-kpi`, `.ui-badge`, `.ui-callout`, `.ui-control` and `.ui-btn` styles remain available.

Keep assets and calculations local. Card `<img>` elements may load `data:`, `blob:`, or HTTP(S) image URLs hosted on this same machine (`127.0.0.1`, `localhost`, or the daemon's advertised LAN IPv4 addresses on any port); third-party/external image URLs remain blocked by CSP. Put JavaScript in `script` and JSON defaults in `initial_state`. Read `window.ui.state`. On a change, call `window.ui.setDraft({ day: "Friday" })` with readable labels and values. The decision footer previews the draft, collects an optional note and provides submit and dismiss buttons. Use `window.ui.commit(window.ui.state, "Friday works")` only for an explicit final action. Briefs should only need the host's read action. Height adjusts automatically, or call `window.ui.resize()`.

Share the returned URL and continue independent work. Wait for the owning session's `pi-ui-hub/commit` follow-up before acting on a choice. Check `action`, `committedState` and `note`. A dismissal conveys no approval.
