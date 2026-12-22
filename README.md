# Pi UI Hub

Pi UI Hub gives Pi sessions on one machine a shared inbox for interactive briefs and decisions. Open a card on your laptop or phone, adjust a draft, then submit a choice. Pi can keep working while the card is open. The reply wakes the session that published it, even if that session has to be resumed later.

**Use a trusted network.** The default listener is `0.0.0.0`. Anyone who can reach it can read session names, project paths and cards, and can submit decisions that trigger Pi turns. The browser uses plain HTTP without authentication. Keep secrets out of cards and avoid exposing the port to the internet. Set `PI_UI_HUB_HOST=127.0.0.1` before the first start for local access only.

## Install and use

Use Node.js 24 or newer and a Node-hosted Pi installation.

```sh
pi install git:github.com/nantas/pi-ui-hub@v0.2.0
```

1. Start Pi or run `/reload`. Type `/ui` to see the daemon PID, the current session's counts and available inbox URLs.
2. Ask Pi to “Use present_ui to compare the release options and let me choose a date.” The bundled [authoring skill](skills/pi-ui-hub/SKILL.md) explains how to build a card.
3. Use the live tree dock above the editor to inspect pending counts and open each card via its dedicated clickable tag (`去决策 ↗` / `查看 ↗`). For a second device, use the LAN address in the tool result or `/ui`. The inbox groups decisions, briefs and resolved cards by session.
4. Clicking a brief link in the TUI dock opens `/open/:uid`, marks the brief `read` immediately so the pending count updates in real time, and keeps the dimmed row visible until the next turn. On a decision, review the draft and add an optional note. **Submit decision** and **Dismiss** send a snapshot to Pi. If the original session is offline, resume that same session to receive its queued messages.

A repeated card ID updates the existing URL within its session. The tool result keeps the summary and link in session history, so an export stays readable after the card changes or the daemon stops.

## Writing a briefing or decision

Write the answer someone needs after time away. Open every card with a `.ui-lede` paragraph inside `.ui-prose`. State the conclusion or the precise decision and your recommendation. Explain what you investigated and the turning point in connected paragraphs. Put the takeaway first in `summary_markdown` too. The inbox shows up to two lines of plain text from it.

Introduce a table, calculator or choice only after explaining the question it answers. Keep figures that change the reader's judgment in the text. Avoid nested cards and opening KPI tiles. Collect wave IDs, test results, dependency and file counts, commit SHAs and commands in a collapsed `<details class="ui-evidence">` at the end. See the [authoring example](skills/pi-ui-hub/SKILL.md) and [browser contract](docs/contract.md).

## Operation

One detached Node process serves each state directory and survives Pi shutdown. By default `~/.pi/agent/ui-hub/config.json` contains `{"preferredPort":4319,"bindHost":"0.0.0.0"}`. If the preferred port is busy the service saves a free port for next time.

| Environment variable | Effect on a new daemon |
| --- | --- |
| `PI_UI_HUB_HOME` | Select a separate directory for configuration, cards, commits and discovery. |
| `PI_UI_HUB_PORT` | Pin a port without fallback. Use `0` for an OS-assigned port. |
| `PI_UI_HUB_HOST` | Override the bind address. Use `127.0.0.1` for loopback or `0.0.0.0` for LAN access. |

Existing clients reuse a healthy compatible daemon. When an upgraded extension detects an older daemon from the same state directory lacking required capabilities, it stops that verified PID with `SIGTERM` and restarts the daemon automatically. To change settings manually, close Pi sessions using that directory, verify the PID reported by `/ui` still belongs to the hub, then send that process SIGTERM (`kill -TERM <pid>` on Unix). The next session starts it again. Active sessions reconnect automatically. For removal, run `pi remove git:github.com/nantas/pi-ui-hub@v0.2.0` and stop the daemon separately.

Cards and commit snapshots remain on disk until you remove them. Protect the state directory and its backups, including the local management key in `daemon.json`. See the [protocol and session contract](docs/contract.md) for recovery, isolation and delivery semantics.

## Development

```sh
npm install --ignore-scripts
npm run typecheck
npm test
```

The tests use temporary state directories, real HTTP and SSE sockets, detached Node processes and Pi's SDK loader. The suspended-process regression test uses POSIX signals. The extension uses Pi-provided peers and the daemon uses only Node built-ins. No build step is required.

[MIT license](LICENSE)
