# Agent Deck for Orca — Logi MX Keypad Plugin

A **Logi Actions SDK** plugin for **Logi Options+** that brings [1am/orca-agent-deck](https://github.com/1am/orca-agent-deck) to the **Logitech MX Creative Keypad** (and compatible Loupedeck / MX Creative Console devices) — with added first-class support for **Orca Bots** and **structured Chat sessions**.

## Features

- **Pane Keys (`Pane 1` – `Pane 9`)** for your 3×3 MX Creative Keypad:
  - Live SVG status rendering directly from `orca-agent-deck` (working spinner, needs input, awaiting reply, done, error, offline) in **Graphite**, **Jewel**, and **Classic** themes (plus **High Contrast**).
  - **Tap** to focus the mapped pane and bring Orca to the front (or select that key while Orca's Agent Deck sidebar panel is open).
  - **Hold (~1 s)** to open or toggle Orca's **Agent Deck** sidebar panel right at that key.
- **Orca Bots & Structured Chat Sessions**:
  - Assign your **Orca Bots** (`folder-workspace` bot homes) and **structured Chat sessions** right onto keypad buttons alongside CLI terminals.
  - Bots appear grouped right at the top of Orca's key picker under **Bots**, support **"Use the focused pane"**, show live agent states & focus highlights, and jump straight to the bot chat via `terminal.reveal`.
- **Overview & Utility Keys**:
  - **Attention** — counts urgent / unread finished panes (including Bots) and jumps to the next one on press.
  - **Status** — shows Orca connection & setup health; press to refresh.
  - **Open Orca Panel** — one-tap toggle for Orca's right-sidebar Agent Deck panel.
  - **Cycle Key Theme** & **Toggle High Contrast** — switch key appearance directly from the keypad (synced with Orca's Theme selector).
- **Works directly with the official Orca plugin** (`1am/orca-agent-deck`) over Bridge v2 (`~/.orca-deck/bridge.sock`) — no fork of the Orca-side plugin required.

## Architecture

- **`OrcaDeckPlugin/`** (.NET 10 / C#): Logi Actions SDK plugin loaded by `LogiPluginService`. Embeds the bundled Node backend as a .NET resource, extracts it to `~/.orca-deck/runtime/orca-deck-backend.mjs` at startup, communicates over NDJSON stdio, and renders incoming SVGs via `BitmapImage.TryCreateFromSvg`.
- **`backend/`** (TypeScript, bundled via Bun): Reuses `@orca-agent-deck/core`, `adapter-runtime`, `adapter-cli`, `adapter-bridge`, and `window-raiser`, wrapped with [chat-bot-adapter.ts](backend/src/chat-bot-adapter.ts) to expose Orca Bots and structured Chat sessions.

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

Because local builds are unsigned:
1. Open **Logi Options+** → **Plugins** (or enable **Developer Mode** in Logi Options+ Settings) and toggle **Agent Deck for Orca** **ON**.
2. Open your **MX Creative Keypad** layout in Logi Options+ and drag `Pane 1`–`Pane 9`, `Attention`, `Status`, `Open Orca Panel`, or `Cycle Key Theme` onto your keys.
3. Open **Orca**, open the **Agent Deck** sidebar panel (press `Cmd+Alt+K` or hold any Pane key), and assign your Bots, Chat sessions, or Terminal panes to keys 1–9.

## Credits & License

Built on top of the MIT-licensed core packages from [1am/orca-agent-deck](https://github.com/1am/orca-agent-deck) (see [NOTICE.md](NOTICE.md)).

Independent community project — not affiliated with or endorsed by Stably (Orca), Logitech, or Elgato.

[MIT](LICENSE)
