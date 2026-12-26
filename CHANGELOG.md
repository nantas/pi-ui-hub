# Changelog

## [0.3.3] - 2026-12-26

- Allow cards and host pages to load `<img>` assets from same-host local HTTP(S) ports (`127.0.0.1`, `localhost`, and the daemon's active non-internal IPv4 addresses matching `bindHost`) in both the host HTTP CSP header and the sandboxed iframe `<meta>` CSP, while keeping third-party/external image hosts, `connect-src 'none'`, `font-src 'none'`, `form-action 'none'`, and the opaque iframe origin blocked.
- Advertise the `local-host-images` daemon capability so existing clients automatically restart older daemons on upgrade.

## [0.3.2] - 2026-12-23

- Add optional host-rendered `links` (`{ label, url, group?, note? }`, strictly `http://` or `https://`) to `present_ui`, rendered above the card iframe with automatic `card-links` daemon capability upgrade.
- Allow safe external links inside card iframes to open new tabs via `sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"` while keeping the opaque origin and strict `default-src 'none'; connect-src 'none'` CSP intact.
- Prioritize RFC1918 LAN IPv4 addresses ahead of virtual/TUN (`198.18.0.0/15`) and link-local (`169.254.0.0/16`) addresses in advertised `lanUrls`.
- Document clickable-reference presentation guidelines in `skills/pi-ui-hub/SKILL.md`.

## [0.3.1] - 2026-12-23

- Open pending and recently read cards from the TUI dock using the same LAN address as `present_ui`. Clickable tags and plain links fall back to loopback when the daemon advertises no LAN address.

## [0.3.0] - 2026-12-23

- Add a session-scoped `ui_task` roadmap with silent progress updates, project navigation and distinct pending and unread counts.
- Move resolved messages to paginated history and support delivery-aware archiving, restoration and decision snapshots. Existing records acquire rebuildable indexes on first use.
- Align the reading column, tables and controls, fold navigation on phones and refresh the live plan without resetting drafts.
- The LAN interface now shows session roadmaps and past answers, including notes. Restrict access to trusted readers.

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
