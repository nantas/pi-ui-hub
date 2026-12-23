# Pi UI Hub

Pi UI Hub gives Pi sessions on one machine a shared inbox for interactive briefs and decisions. Open a card on your laptop or phone, adjust a draft, then submit a choice. Pi can keep working while the card is open. The reply wakes the session that published it, even if that session has to be resumed later.

**Use a trusted network.** The default listener is `0.0.0.0`. Anyone who can reach it can read session names, project paths, roadmaps, cards, submitted choices and notes. They can also archive eligible items and submit decisions that trigger Pi turns. The browser uses plain HTTP without authentication. Keep secrets out of cards and avoid exposing the port to the internet. Set `PI_UI_HUB_HOST=127.0.0.1` before the first start for local access only.

## Install and use

Use Node.js 24 or newer and a Node-hosted Pi installation.

```sh
pi install git:github.com/nantas/pi-ui-hub@v0.3.1
```

1. Start Pi or run `/reload`. Type `/ui` to see the daemon PID, the current session's counts and available inbox URLs.
2. Ask Pi to “Use present_ui to compare the release options and let me choose a date.” The bundled [authoring skill](skills/pi-ui-hub/SKILL.md) explains how to build a card.
3. Use the live tree dock above the editor to inspect pending counts and open each card via its dedicated clickable tag (`去决策 ↗` / `查看 ↗`). Dock links use the first advertised LAN address, just like `present_ui`. When no LAN address is available, they use loopback. Use `/ui` to see all addresses. The inbox shows pending decisions in red and unread briefs in blue. Select a project to filter by Git origin, or use **All projects**.
4. Clicking a brief link in the TUI dock opens `/open/:uid`, marks the brief `read` immediately so the pending count updates in real time, and keeps the dimmed row visible until the next turn. On a decision, review the draft and add an optional note. **Submit decision** and **Dismiss** send a snapshot to Pi. If the original session is offline, resume that same session to receive its queued messages.

A repeated card ID updates the existing URL within its session. The tool result keeps the summary and link in session history, so an export stays readable after the card changes or the daemon stops.

## Follow a session

Open **Active sessions** to see goals and steps even before a card arrives. On a card, the side panel shows current progress. On a phone, expand the goal to see the plan. **Plan when published** preserves the context for that revision. The decision receipt shows the submitted values and notes. When a card is republished, use **Other decisions** to revisit earlier answers.

Ask Pi to keep a roadmap for multi-step work. The agent uses `ui_task` to read, set, update and complete it. Each session owns one plan. A new session checks the handoff and sets its own plan. Sessions with the same normalized Git origin share a navigation entry. Other sessions group by their working directory.

**History** holds processed messages. Completing a roadmap archives eligible messages, including late replies once delivered. Use **Archive message** or **Archive session** to file items manually, then **Restore** in **Archive** to bring them back. Restoring keeps decisions and read status intact. Search applies to the selected view and indexed text. See [session roadmaps](docs/session-roadmaps.md) for the design.

## Writing a briefing or decision

Write the answer someone needs after time away. Open every card with a `.ui-lede` paragraph inside `.ui-prose`. State the conclusion or the precise decision and your recommendation. Explain what you investigated and the turning point in connected paragraphs. Put the takeaway first in `summary_markdown` too. Long excerpts expand in place. The detail page includes the full static summary.

Introduce a table, calculator or choice only after explaining the question it answers. Keep figures that change the reader's judgment in the text. Avoid nested cards and opening KPI tiles. Collect wave IDs, test results, dependency and file counts, commit SHAs and commands in a collapsed `<details class="ui-evidence">` at the end. See the [authoring example](skills/pi-ui-hub/SKILL.md) and [browser contract](docs/contract.md).

## Operation

One detached Node process serves each state directory and survives Pi shutdown. By default `~/.pi/agent/ui-hub/config.json` contains `{"preferredPort":4319,"bindHost":"0.0.0.0"}`. If the preferred port is busy the service saves a free port for next time.

| Environment variable | Effect on a new daemon |
| --- | --- |
| `PI_UI_HUB_HOME` | Select a separate directory for configuration, cards, commits and discovery. |
| `PI_UI_HUB_PORT` | Pin a port without fallback. Use `0` for an OS-assigned port. |
| `PI_UI_HUB_HOST` | Override the bind address. Use `127.0.0.1` for loopback or `0.0.0.0` for LAN access. |

Existing clients reuse a healthy compatible daemon. When an upgraded extension detects an older daemon from the same state directory lacking required capabilities, it stops that verified PID with `SIGTERM` and restarts the daemon automatically. To change settings manually, close Pi sessions using that directory, verify the PID reported by `/ui` still belongs to the hub, then send that process SIGTERM (`kill -TERM <pid>` on Unix). The next session starts it again. Active sessions reconnect automatically. For removal, run `pi remove git:github.com/nantas/pi-ui-hub@v0.3.1` and stop the daemon separately.

Roadmaps, cards and receipts remain on disk. Archiving changes visibility and keeps links valid. The first start indexes existing records. Later starts reuse the index and load large bodies on demand. Protect the state directory and its backups, including the local management key in `daemon.json`. See the [protocol and session contract](docs/contract.md) for recovery, isolation and delivery semantics.

## Development

```sh
npm install --ignore-scripts
npm run typecheck
npm test
```

The tests use temporary state directories, real HTTP and SSE sockets, detached Node processes and Pi's SDK loader. The suspended-process regression test uses POSIX signals. The extension uses Pi-provided peers and the daemon uses only Node built-ins. No build step is required.

[MIT license](LICENSE)
