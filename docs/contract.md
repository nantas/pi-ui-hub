# Pi UI Hub protocol v1

The Node daemon owns session roadmaps, cards, commits and delivery state. Pi owns the conversation and its audit entries. Browsers render the inbox and keep intermediate drafts locally.

## Discovery and ownership

The state root is `PI_UI_HUB_HOME` or `~/.pi/agent/ui-hub`. `config.json` stores `preferredPort` (default `4319`) and `bindHost` (default `0.0.0.0`). `PI_UI_HUB_HOST` and `PI_UI_HUB_PORT` override them. A busy preferred port falls back to an OS-assigned port and saves the result. A pinned port must be available. Port `0` explicitly requests an available port.

The daemon atomically replaces `daemon.json` with mode `0600`. Its fields are `version: 1`, `capabilities` (`["summary-items", "open-link", "session-roadmaps", "card-links", "local-host-images"]`), `pid`, `bindHost`, `port`, `localUrl`, `lanUrls`, `localIPCKey` and `startedAt` (UTC ISO timestamp). `localUrl` is `http://127.0.0.1:<port>`. LAN URLs use non-internal IPv4 interfaces, sorting RFC1918 private addresses ahead of virtual/TUN (`198.18.0.0/15`) and link-local (`169.254.0.0/16`) ranges. Keep the management key private.

Clients probe `GET /api/health` over loopback with an 800 ms timeout and check `version`, `pid`, `startedAt` and required `capabilities` against discovery metadata. If a healthy daemon in the same state directory lacks required capabilities, the client serializes an upgrade lock, verifies that `daemon.lock` in that directory is owned by the same PID and that the running process's working directory matches that state directory (refusing to signal with a manual-upgrade diagnostic otherwise), persists the daemon's `bindHost` into `config.json` so upgrading clients cannot widen a local-only listener, sends `SIGTERM`, waits for it to exit and restarts the daemon cleanly. If needed, a client creates `daemon.lock` exclusively, repeats discovery, starts a detached Node child and transfers lock ownership to its PID. A live owner retains the lock even during a slow probe. Contenders reclaim dead owners and wait for health before using the daemon. Pi shutdown aborts its subscription. The daemon keeps running.

## HTTP and SSE

Use JSON objects with `Content-Type: application/json` for POST bodies. The body limit is 1 MiB. Errors return `{ "error": "..." }` with a non-success HTTP status. Encode path components individually. SSE frames consist of an `event` name and a single JSON `data` line followed by a blank line. Ignore comment heartbeats.

### Management routes

All management requests require `X-Pi-Local-Key` equal to `localIPCKey`. A missing or incorrect key returns 401. Pi uses the loopback URL for these calls.

| Method and route | Effect |
| --- | --- |
| `GET /api/sessions/:sessionId/task` | Return `{ task }` for this session, with `null` for a fresh session. |
| `POST /api/sessions/:sessionId/task` | Apply `set`, `update` or `complete` to the current roadmap. Return `{ task }` and invalidate browser views quietly. |
| `POST /api/cards` | Publish, update in place or close. Returns `{ uid, status, summary }` with status `published` or `closed`. Closing an unknown card returns 404. |
| `GET /api/sessions/:sessionId/summary` | Return `{ pendingDecisions, unreadBriefs, latest?, items }`. `latest` holds the most recent active card's `uid` and `title`. `items` lists active cards ordered with pending decisions before unread briefs, newest first within each group. |
| `GET /api/sessions/:sessionId/events` | Send `session.summary`, replay this session's outstanding `card.committed` events in sequence order and stream subsequent `session.summary`, `card.read`, `card.closed` and `card.committed` changes for this session. |
| `POST /api/commits/:commitId/ack` | Send `{}` after recording and forwarding a commit. This idempotently marks the snapshot `delivered` and removes it from replay. |

A publication body can look like this.

```json
{
  "sessionId": "4f671c93",
  "sessionName": "Release planning",
  "cwd": "/projects/demo",
  "cardId": "schedule",
  "title": "Choose a release day",
  "kind": "decision",
  "summaryMarkdown": "Monday or Friday? Monday leaves time for follow-up.",
  "html": "<article class=\"ui-prose\"><p class=\"ui-lede\">Release on Monday or Friday? I recommend Monday.</p><p>We checked the support schedule. A Friday release reaches users sooner, but Monday gives the team a full week to handle reports. Which day should we reserve?</p><label>Release day<select class=\"ui-control\" id=\"day\"><option>Monday</option><option>Friday</option></select></label></article>",
  "script": "document.getElementById('day').onchange = e => window.ui.setDraft({ day: e.target.value })",
  "initialState": { "day": "Monday" },
  "action": "publish"
}
```

`sessionName`, `initialState`, `script` and `action` are optional. Publishing requires HTML. `(sessionId, cardId)` owns a stable opaque `uid`. Every publication creates a new revision and sets status to `pending` for decisions or `unread` for briefs. Closing retires the active card without generating a submission. Publishing again reopens it.

### Roadmap writes

The Pi tool `ui_task` maps `get` to GET and the other actions to POST. Pi injects identity and working directory. The extension reads the Git origin locally and retains only normalized host and path metadata. A remote groups rows for display only. The client never supplies an ownership field from the tool arguments.

- `set` supplies a nonblank `goal` and a full `plan` of 1–100 steps with unique string IDs, titles and a status of `pending`, `working`, `need_you` or `done`. It starts a fresh roadmap in this session. Optional `activity`, `background`, `constraints` and `needYou` give the reader context.
- `update` preserves omitted task fields. A new `plan` replaces the steps. Alternatively, `steps` updates statuses by existing ID. Unknown or duplicate IDs return 400. Supply `revision` to reject stale edits with 409. The overall status reflects waiting steps, a nonempty `needYou`, or current progress.
- `complete` records completion, clears the request for input and archives eligible messages. A further `set` can start work again. Reload and shutdown preserve state. A handoff to a new Pi session requires a new plan.

### Browser routes

These routes are accessible to anyone who can reach the listener. A LAN submission can wake Pi. Network access is a trust boundary. The iframe's sandbox isolates authored views from the host page. It does not authenticate the person using the browser.

| Method and route | Effect |
| --- | --- |
| `GET /` | Render the outstanding inbox or select `view=active`, `view=history` or `view=archive`. Filter by `project`, `session` and `q`. Pages start at 1 and contain up to 20 rows. |
| `POST /api/cards/:uid/archive` or `/restore` | Require matching Origin and body `{ revision }`. Preserve read or decision status. Reject open cards and undelivered answers with 409. |
| `POST /api/sessions/:id/archive` or `/restore` | Require matching Origin and task revision. Manual archive waits for all outstanding messages and deliveries. Restoration keeps processed messages in history. |
| `GET /api/public/events` | Stream `inbox.changed` with `{}` so browsers can refresh the inbox. No commit payloads are broadcast. |
| `GET /cards/:uid` | Render the isolated card, current plan, publication context, receipt, version links and applicable controls. `?revision=…` selects a past decision. `?panel=roadmap` refreshes only current progress. |
| `GET /open/:uid` | Dedicated click-entry redirect to `/cards/:uid` (`302 Found`, `Cache-Control: no-store`). For real (non-prefetch) navigation on an unread brief, marks the brief `read`, emits `card.read` and `session.summary` to the owning session, and refreshes the inbox. Prefetch headers (`Purpose`, `Sec-Purpose`, `X-Moz`) skip marking read; unmarked GET previews cannot be distinguished from user clicks. Decisions remain `pending`. |
| `POST /api/cards/:uid/read` | Mark a brief `read` without waking Pi. Decisions require commit or dismissal. |
| `POST /api/cards/:uid/commit` | Accept `{ action: "commit" | "dismiss", committedState: object, note: string }`. Return `commitId`, `commitSeq`, `deliveryStatus: "pending_delivery"` and a queue confirmation. |

The host includes `revision` on both POSTs. A stale revision or duplicate final submission returns 409. `action` defaults to `commit`, `committedState` to `{}` and `note` to an empty string. The server gets the owner from the stored card. Read briefs can still receive an explicit submission.

## Reading and decision UX

Start both kinds with a `.ui-lede` paragraph in `.ui-prose`. State the result or the exact question and recommendation. Explain the investigation, turning point and consequence in connected prose. Frame the question before any table, calculator or choice. Include figures only when they inform judgment. Avoid nested cards and opening telemetry tiles. Collect test counts, wave IDs, file and dependency counts, commit SHAs and commands in a final collapsed `<details class="ui-evidence">`. These conventions guide authors. The server accepts existing fragments.

The inbox derives an expandable text excerpt from `summaryMarkdown`, removing common Markdown markers and link destinations before HTML escaping. The detail page preserves the original as text alongside the full path and identifiers. An unread brief offers **Mark as read**. A read brief links back to the inbox. A pending decision shows draft fields, expandable JSON for nested values, a note and **Submit decision** or **Dismiss**. Resolved decisions show the receipt, including submitted values and notes, to readers of the LAN interface. The browser's choice of controls leaves the HTTP routes and explicit sandbox submissions unchanged.

## Sandbox contract

The host escapes all `srcdoc` attribute content and keeps the static summary outside the frame. Optional `links` entries (`{ label, url, group?, note? }`, up to 50 items with strictly `http://` or `https://` URLs) render in a host-side navigation bar above the frame. Model HTML and script run under `<iframe sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox">` with an opaque origin and this CSP (where `<local-host-img-src>` allows `data: blob: http://127.0.0.1:* http://localhost:* https://127.0.0.1:* https://localhost:*` plus `http://<ip>:* https://<ip>:*` for each non-internal local IPv4 interface matching `bindHost`, while blocking all third-party/external origins).

```text
default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src <local-host-img-src>; font-src 'none'; connect-src 'none'; form-action 'none'
```

The host injects adaptive CSS variables and components documented in the [authoring skill](../skills/pi-ui-hub/SKILL.md). Scripts run after the HTML fragment. `window.ui` exposes four members.

| Member | Behavior |
| --- | --- |
| `state` | Local JSON copy of `initial_state`, initially `{}` if omitted. |
| `setDraft(patch)` | Shallow-merge the patch into state and post the updated draft to the host preview. No HTTP request or Pi turn. |
| `commit(payload, note?)` | Post the final JSON object. Omit the payload to use the draft and omit the note to use the host text field. |
| `resize(height?)` | Set a height in CSS pixels, or measure the document. A `ResizeObserver` handles normal changes. |

The host only accepts `postMessage` events from the active iframe window with origin `null`, the matching `uid` and a per-render nonce. The host executes same-origin browser requests. Management credentials never enter the document.

## Pi session contract

`present_ui` accepts `card_id`, `title`, `kind` (`brief` or `decision`), non-empty `summary_markdown`, optional `links` (`[{ label, url, group?, note? }]`), `html` (required for publish), optional `script`, optional object `initial_state` and optional `action` (`publish` by default or `close`). Pi supplies session ID, name and working directory. The tool returns immediately after the daemon's response, with readable text containing the URL and static summary. `details` holds `status`, `cardId`, `uid`, `sessionId`, `kind`, `title`, `action`, `url`, `localUrl`, `lanUrls` and `summaryMarkdown`. The primary URL uses the first advertised LAN address, falling back to loopback when the list is empty. The TUI dock uses this same address for clickable and plain links, with `/open/:uid` for active items and `/cards/:uid` for recently read briefs. Management requests stay on loopback. `/ui` reports status, pending items and inbox links. Above the editor, a live tree widget shows the real-time pending total, up to 6 indented rows (decisions before briefs, overflow folded and expandable via tool expansion or collapsible by clicking the heading), and a dedicated clickable link tag wrapped in OSC 8 targeting `/open/:uid` (falling back to a plain URL when the terminal does not advertise hyperlinks). Briefs marked read stay dimmed with strikethrough for the remainder of the current turn and hide automatically on the next `agent_start`.

Each `card.committed` payload contains `commitId`, `commitSeq`, `uid`, `cardId`, `sessionId`, `title`, `kind`, `action`, `committedState`, `note` and `committedAt`. The action is `commit` or `dismiss`. The daemon writes `commits/<commitId>.json` atomically before notification. This snapshot also records `revision` and `deliveryStatus`. The receipt also preserves the publication and its task context for later display. Only the original delivery fields are sent to Pi. A pre-upgrade receipt cannot reconstruct a body that had already been overwritten. Restart restores the monotonic sequence, reconciles `cards/<uid>.json` against matching revisions and requeues every unacknowledged snapshot.

Roadmaps live in `tasks/` under hashed session filenames. Cards and commits remain authoritative JSON. The `index/` directory holds replaceable summaries bound to source file metadata. Missing or stale summaries rebuild from the corresponding originals. Subsequent starts use summaries to restore state and read outstanding deliveries for replay. Completed sessions automatically archive processed messages on read, close or delivery acknowledgment. A manual restore survives restart for the restored revision.

Delivery is at least once. The extension tracks `commitId` for both records and follow-ups, including entries restored from the session. For a new submission it performs these operations in order.

```ts
pi.appendEntry("pi-ui-hub/commit", payload);
pi.sendMessage(
  { customType: "pi-ui-hub/commit", content: formattedMarkdown, display: true, details: payload },
  { triggerTurn: true, deliverAs: "followUp" }
);
```

Only then does it acknowledge the commit. A lost acknowledgment causes replay to the same session. Acknowledgment means Pi accepted the follow-up, with no guarantee that the resulting model turn has finished.
