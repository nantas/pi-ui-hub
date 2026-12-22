# Pi UI Hub

Pi UI Hub gives Pi sessions on one machine a shared inbox for interactive briefs and decisions. Open a card on your laptop or phone, adjust a draft, then submit a choice. Pi can keep working while the card is open. The reply wakes the session that published it, even if that session has to be resumed later.

**Use a trusted network.** The default listener is `0.0.0.0`. Anyone who can reach it can read session names, project paths and cards, and can submit decisions that trigger Pi turns. The browser uses plain HTTP without authentication. Keep secrets out of cards and avoid exposing the port to the internet. Set `PI_UI_HUB_HOST=127.0.0.1` before the first start for local access only.

## Install and use

Use Node.js 24 or newer and a Node-hosted Pi installation.

```sh
pi install git:github.com/nantas/pi-ui-hub@v0.1.0
```

1. Start Pi or run `/reload`. Type `/ui` to see the daemon PID, the current session's counts and available inbox URLs.
2. Ask Pi to “Use present_ui to compare the release options and let me choose a date.” The bundled [authoring skill](skills/pi-ui-hub/SKILL.md) explains how to build a card.
3. Open the URL in the result or above the editor. For a second device, select a LAN address on the same network. The inbox groups decisions, briefs and resolved cards by session.
4. Review the draft and add a note. **Commit** and **Dismiss** send a snapshot to Pi. **Mark read** clears a brief quietly. If the original session is offline, resume that same session to receive its queued messages.

A repeated card ID updates the existing URL within its session. The tool result keeps the summary and link in session history, so an export stays readable after the card changes or the daemon stops.

## Operation

One detached Node process serves each state directory and survives Pi shutdown. By default `~/.pi/agent/ui-hub/config.json` contains `{"preferredPort":4319,"bindHost":"0.0.0.0"}`. If the preferred port is busy the service saves a free port for next time.

| Environment variable | Effect on a new daemon |
| --- | --- |
| `PI_UI_HUB_HOME` | Select a separate directory for configuration, cards, commits and discovery. |
| `PI_UI_HUB_PORT` | Pin a port without fallback. Use `0` for an OS-assigned port. |
| `PI_UI_HUB_HOST` | Override the bind address. Use `127.0.0.1` for loopback or `0.0.0.0` for LAN access. |

Existing clients reuse a healthy daemon. To change its settings or upgrade its code, close Pi sessions using that directory, verify the PID reported by `/ui` still belongs to the hub, then send that process SIGTERM (`kill -TERM <pid>` on Unix). The next session starts it again. Active sessions reconnect automatically. For removal, run `pi remove git:github.com/nantas/pi-ui-hub@v0.1.0` and stop the daemon separately.

Cards and commit snapshots remain on disk until you remove them. Protect the state directory and its backups, including the local management key in `daemon.json`. See the [protocol and session contract](docs/contract.md) for recovery, isolation and delivery semantics.

## Development

```sh
npm install --ignore-scripts
npm run typecheck
npm test
```

The tests use temporary state directories, real HTTP and SSE sockets, detached Node processes and Pi's SDK loader. The suspended-process regression test uses POSIX signals. The extension uses Pi-provided peers and the daemon uses only Node built-ins. No build step is required.

[MIT license](LICENSE)
