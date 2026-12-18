# Agent Deck for Orca — Logi MX Keypad Plugin

A **Logi Actions SDK** plugin for **Logi Options+** that brings [1am/orca-agent-deck](https://github.com/1am/orca-agent-deck) to the **Logitech MX Creative Keypad** (and compatible Loupedeck / MX Creative Console devices) — with full-bleed LCD cards, **local & remote/paired-server Orca Bots**, **Needs You** rollup across bot items & child workers, and an interactive **3-level Bot Deck Dynamic Folder** where you can answer bot decision prompts straight from the keypad.

## Features

- **Full-Bleed MX Keypad Cards**:
  - Uses Logi Actions SDK widget rendering (`IsWidget = true` + native `BitmapBuilder` rasterization) so every key fills its entire 116×116 backlit LCD button edge-to-edge — no shrunk icon box or redundant `"Pane 1"` bottom text.
  - Instant peripheral-vision state colors: **amber-orange** (`NEEDS YOU`), **cobalt blue** + spinner (`WORKING`), **emerald green** (`done`), **crimson** (`ERROR`), **violet** (`AWAITING REPLY`), and crisp white border on the focused pane.
- **Interactive `Orca Bot Deck` Dynamic Folder (`PluginDynamicFolder`)**:
  - Drop one **`Orca Bot Deck`** button on your keypad to drill into a live 3-level workspace:
    1. **All Bots**: Every local and remote/paired-server Bot (sorted `Needs You` first, then `Working`, then `Done`) plus a 1-tap `ANSWER NOW` jump button and `<` / `>` hardware pagination.
    2. **Inside a Bot**: All `Needs You` items (`#num` + option count), active child workers (`WORKING` + spinner, tap to reveal that worker pane in Orca), and `Waiting` items.
    3. **Answer Decision Prompts on Hardware**: Displays every structured reply option from the bot's question with a **`★ REC`** emerald-gold highlight on the recommended choice, 2-tap confirm (`TAP AGAIN TO SEND`), multi-decision support, and automatic reply delivery via `orca agent send`.
- **Local & Remote / Paired-Server Bots & Structured Chats**:
  - Aggregates each Bot's effective state across `bots.items.list` (`needs_you` items), secondary agents inside the bot folder, and child worktree workers (`workspaceLineage`) — updating both the Bot's Pane key and the **Attention** counter.
  - Polls connected paired remote Orca servers (`--environment`) in the background so remote Bots appear right alongside local Bots in both Orca's Agent Deck sidebar picker and `Orca Bot Deck`.
- **Works directly with the official Orca plugin** (`1am/orca-agent-deck`) over Bridge v2 (`~/.orca-deck/bridge.sock`).

## Architecture

- **`OrcaDeckPlugin/`** (.NET 10 / C#): Logi Actions SDK plugin loaded by `LogiPluginService`. Embeds the bundled Node backend as a .NET resource, extracts it to `~/.orca-deck/runtime/orca-deck-backend.mjs` at startup, communicates over NDJSON stdio, and rasterizes incoming SVGs full-bleed via `BitmapBuilder`.
- **`backend/`** (TypeScript, bundled via Bun): Reuses `@orca-agent-deck/core`, `adapter-runtime`, `adapter-cli`, `adapter-bridge`, and `window-raiser`, extended with:
  - [chat-bot-adapter.ts](backend/src/chat-bot-adapter.ts) — local & remote Bots, structured chats, `needs_you` item + child worker rollup, `terminal.reveal`, and `orca agent send`.
  - [mx-renderer.ts](backend/src/mx-renderer.ts) — full-bleed MX Creative Keypad SVG card renderer.
  - [folder-controller.ts](backend/src/folder-controller.ts) — 3-level Dynamic Folder state machine & option confirmation flow.

## Requirements

- **macOS** with **Logi Options+** (Logi Plugin Service 6.4+) and a Logi MX Creative Keypad (or Loupedeck CT / Live / Live S)
- **Node.js 22+** (used at runtime by the embedded backend)
- **Orca** with the official **Agent Deck for Orca** plugin installed (`https://github.com/1am/orca-agent-deck` in Orca → Settings → Plugins → Install from Git)
- For building from source: **.NET 10 SDK**, **Bun**, and **`LogiPluginTool`** (`dotnet tool install -g LogiPluginTool`)

## Build & Install

```sh
# 1. Install backend dependency (zod) and bundle the Node backend
bun install
bun run build:backend

# 2. Build the Logi Actions SDK plugin (also writes the .link file for Logi Plugin Service)
dotnet build OrcaDeckPlugin/src/OrcaDeckPlugin.csproj -c Release

# Optional: package & verify a distributable .lplug4 archive
logiplugintool pack OrcaDeckPlugin/bin/Release ./OrcaDeck.lplug4
logiplugintool verify ./OrcaDeck.lplug4
```

### Enabling in Logi Options+

Because local/GitHub builds are unsigned:
1. Open **Logi Options+** → **Plugins** (or enable **Developer Mode** in Logi Options+ Settings) and toggle **Agent Deck for Orca** **ON**.
2. Drag **`Orca Bot Deck`** (under **Dynamic Folders**) and/or **`Pane 1`–`Pane 9`**, **`Attention`**, **`Status`**, **`Open Orca Panel`**, **`Cycle Key Theme`** onto your MX Creative Keypad.
3. Open **Orca**, open the **Agent Deck** sidebar panel (`Cmd+Alt+K` or hold any Pane key), and assign your Bots, Chats, or Terminal panes to keys 1–9.

## Credits & License

Built on top of the MIT-licensed core packages from [1am/orca-agent-deck](https://github.com/1am/orca-agent-deck) (see [NOTICE.md](NOTICE.md)).

Independent community project — not affiliated with or endorsed by Stably (Orca), Logitech, or Elgato.

[MIT](LICENSE)
