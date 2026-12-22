---
name: pi-ui-hub
description: Use present_ui for a LAN briefing, an interactive comparison or calculator, or a decision that can arrive later while work continues.
---

# Author a Pi UI Hub card

Use plain conversation for a quick question or a short update. Choose `brief` for information people can read without replying. Choose `decision` when a selection, trade-off or editable plan should return to this session.

Call `present_ui` with a stable `card_id`, descriptive `title`, `kind`, non-empty `summary_markdown` and an `html` fragment. Include the question, options, recommendation and consequences in the summary so it stands alone in exported history. Keep sensitive information out of LAN-visible content. Reuse the ID to revise the same card. Use `action: "close"` with its ID, title, kind and summary to retire it without HTML.

Use the host's light/dark palette (`--ui-bg`, `--ui-surface`, `--ui-text`, `--ui-muted`, `--ui-border`, `--ui-accent`, `--ui-ok`, `--ui-warn`, `--ui-danger`) and typography (`--ui-font`, `--ui-mono`). Arrange content with `.ui-stack` and `.ui-grid`. Style content with `.ui-card`, `.ui-kpi`, `.ui-table`, `.ui-badge` and `.ui-callout`. Label inputs and use `.ui-control` and `.ui-btn` for touch-friendly controls.

Keep all assets and calculations local. Put JavaScript in `script` and JSON defaults in `initial_state`. Read `window.ui.state`. Call `window.ui.setDraft({ day: "Friday" })` on a change so the host can preview and submit the draft. Call `window.ui.commit(window.ui.state, "Friday works")` only on an explicit user action. The host also supplies a note field and submit buttons. Height adjusts automatically, or call `window.ui.resize()`.

Share the returned URL and continue independent work. A published decision is still pending. Wait for the owning session's `pi-ui-hub/commit` follow-up before acting on the choice. Check `action`, `committedState` and `note`. A dismissal conveys no approval.
