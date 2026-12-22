# Changelog

## [0.2.0] - 2026-12-22

- Replace the three-line plain-text widget with a live tree dock above the editor (`UiHubOverlay`) showing real-time Chinese pending totals, up to 6 indented rows (decisions before briefs, overflow folding, `Ctrl+O` expansion, and heading-click collapse), descriptive titles, and dedicated OSC-8 clickable action tags (`去决策 ↗` / `查看 ↗`) without exposing raw URLs.
- Add `GET /open/:uid` as the click-entry redirect to `/cards/:uid` so clicking an unread brief marks it `read` immediately, emits `card.read` and `session.summary` over SSE, keeps the read brief dimmed with strikethrough for the rest of the turn, and hides it automatically on the next turn (`agent_start`).
- Extend `Summary` with sorted `items`, advertise daemon `capabilities` in `daemon.json` and `/api/health`, and automatically restart an older daemon from the same state directory on upgrade.

## [0.1.1] - 2026-12-22

- Style pressed versus unpressed toggle buttons (`aria-pressed`, `aria-selected`, `data-active`) and checked `.ui-choice` rows with unmistakable visual contrast, and preserve host `#note` feedback when sandboxed scripts pass empty note strings.

## [0.1.0] - 2026-12-22

- Publish interactive briefs and decisions from Pi without waiting for a response.
- Review cards in a shared LAN inbox with sandboxed views and static summaries.
- Route submissions to the owning session, including after a restart or offline period.
- See active counts and card links above the Pi editor and in `/ui`.
