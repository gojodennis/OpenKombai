# OpenKombai — Free, Open-Source Kombai Alternative · Local-First AI Coding Agent & Design-to-Code Desktop App

> **Kombai alternative · open-source AI coding agent · design-to-code · screenshot-to-code · Figma-to-code · local LLM (Ollama) · bring-your-own-key AI · MCP server & client · browser page inspector · Electron desktop app**

**OpenKombai** is a free, local-first, open-source **alternative to [Kombai](https://kombai.com)** — an AI coding agent and design-to-code desktop application built with **Electron, TypeScript, React 19 and Vite**. It reads and edits your project files, runs shell commands, browses and inspects live web pages, turns prompts, screenshots and **Figma** frames into self-contained HTML screens, and exposes itself to other **MCP (Model Context Protocol)** clients — all through the AI model you choose.

**No accounts. No telemetry. No API keys required.** Point it at a local **[Ollama](https://ollama.com)** instance and nothing leaves your machine — a true private, offline-capable AI coding assistant. Want a hosted model? Bring your own key (BYOK) for any OpenAI-compatible endpoint or Anthropic.

> This repository replaces an earlier FastAPI + React + VS Code extension prototype with the full Electron desktop application that mirrors the modern Kombai desktop capability set (v2.0.x) and adds capabilities Kombai does not ship: **scheduled agent runs, an MCP server, an external MCP client, chat export, and a Firefox extension**.

**SEO keywords:** kombai alternative, open source kombai, free kombai, kombai desktop app, AI coding agent, autonomous coding agent, local-first AI, privacy-first AI, offline AI coding assistant, Ollama desktop app, local LLM coding assistant, bring your own key AI, BYOK AI client, OpenAI-compatible client, Anthropic Claude client, design to code, design-to-code tool, screenshot to code, screenshot to HTML, Figma to code, Figma to HTML, image to code, AI UI generator, wireframe generator, AI design canvas, Electron React TypeScript app, Model Context Protocol, MCP server, MCP client, AI browser extension, web page inspector, React component inspector, accessibility audit, SEO audit, HTML audit, codebase indexer, git worktree manager, AI pull request tool, scheduled AI tasks, developer productivity, open-source developer tools.

**Hashtags:** `#OpenKombai #KombaiAlternative #OpenSource #AI #AIAgent #AICoding #LocalFirst #PrivacyFirst #Ollama #LocalLLM #BYOK #DesignToCode #ScreenshotToCode #FigmaToCode #ImageToCode #MCP #ModelContextProtocol #Electron #TypeScript #React #Vite #DeveloperTools #WebDev #BuildInPublic #OpenSourceAI`

---

## Why OpenKombai? (Free, Private, Local-First Kombai Alternative)

- **Free & open source (MIT)** — no subscription, no seat pricing, no usage caps. A drop-in open alternative to paid AI coding and design-to-code tools like Kombai.
- **Local-first & privacy-first** — your code, conversations, screenshots and design files stay on your machine in `~/.openkombai`. Use local Ollama models for fully offline AI. No telemetry, no tracking, no account.
- **Full coding agent, not just a chat box** — an autonomous tool-calling agent loop that lists, reads, searches and writes files and runs shell commands inside your project folder.
- **Design-to-code built in** — a design canvas that turns text prompts, screenshots and Figma frames into production-quality HTML screens with design-system tokens.
- **Extensible by design** — MCP server, external MCP client, Chrome and Firefox browser extensions, BYOK providers, CLI agent support.

---

## Feature tour

### AI coding agent chat (local LLM, BYOK or CLI agents)

- **Agent loop with tools** running in the Electron main process — no Python backend, no server to start:
  - `list_files`, `read_file`, `write_file`, `search_files`, `run_command` — all sandboxed inside the active project folder; shell commands run in the project root with a 60 s timeout.
  - Tool calls, arguments, results and duration stream live into collapsible cards and are persisted with the assistant message.
  - Up to 24 steps per run, abortable at any moment with **Stop**.
- **Projects** — open any folder on disk. Per-project agent context lives in `<project>/.openkombai/`:
  - `rules.md` (always-follow instructions), `memory.md` (project memory), `skills/*.md` (reusable instruction sets), `context-graph.json` (local codebase index).
- **Streaming chat UI** with markdown rendering, code-block copy buttons, image paste/drag-drop attachments (vision models see them directly), text file attachments, and **chat export to Markdown or JSON**.
- **Multiple concurrent threads** — chats keep running in the background while you switch views or projects; a pulse dot marks any thread with an active run.
- **Voice input** via the Web Speech API (when the Chromium runtime exposes speech recognition).
- **Search, rename, delete and auto-titling** of chats.

### AI models — Ollama local models, BYOK providers, Claude Code & Codex CLI

- **Ollama (local, default)** — models discovered automatically from `http://127.0.0.1:11434` (`/api/tags`) with vision-model detection (llava, qwen2.5-vl, gemma3, llama3.2-vision, moondream, pixtral, minicpm-v, …). Streaming via Ollama `/api/chat` with native tool calling.
- **BYOK providers** — add any OpenAI-compatible endpoint (OpenAI, OpenRouter, LM Studio, vLLM, Groq, Together, …), an Anthropic endpoint, or a remote/LAN Ollama host. Keys are stored locally in `~/.openkombai/prefs.json` and sent only to the endpoint you configured. A **Test connection** button probes the endpoint before saving.
- **External CLI agents** — if `claude` (Claude Code CLI) or `codex` (Codex CLI) are on `PATH`, they appear in the model picker as `cli::claude` / `cli::codex` and run as subprocesses against a task file in the project folder.
- Every stream adapter speaks real tool-calling protocols: OpenAI `tools` + SSE, Anthropic `tool_use` / `content_block_delta` SSE, Ollama `tool_calls` NDJSON.

### Design canvas — design-to-code from prompts, screenshots and Figma

- **Design canvas per project** (`~/.openkombai/data/design/canvas-<hash>.json`) with a screen list, active-screen preview in a sandboxed iframe, and per-screen metadata.
- **Modes**: high-fidelity UI, low-fi wireframe, or faithful **Figma frame recreation**. Editing with a prompt updates a screen in place.
- **Inputs**:
  - text prompt,
  - **screenshot reference image** (sent to the model when it is vision-capable),
  - **Figma import** — paste a Figma file URL or key plus a personal access token; the app walks the file via the Figma REST API, extracts frames, a colour palette and fonts, and can feed a frame's structured outline into generation. The palette and fonts can be saved as a design system.
- **Design systems** — named sets of colours, fonts, corner radius and notes injected into every generation prompt; create, edit and delete.
- Generated screens are **single self-contained HTML documents** (inline CSS, no scripts, no external network resources), so they preview safely and export anywhere.
- **Export** any screen as standalone HTML; **Audit** any screen with the built-in static web audit (accessibility / SEO / performance scoring).

### Embedded browser, page inspector & browser extension

- **Embedded browser** (`<webview>`, `persist:openkombai-browser` partition) with URL bar, back / forward / reload.
- **Inspect DOM** — dumps `url`, `title`, page HTML (capped), visible text and **React internals** (detects React roots, counts fibers, collects named component names from the fiber tree).
- **Screenshot → chat** — captures the current page and attaches the PNG to the composer.
- **Audit page** — runs the accessibility / SEO / performance static audit on the inspected HTML.
- **Attach to chat** — sends a structured page summary (URL, title, React info, visible text, HTML) as a chat attachment the agent can reason over.
- **Extension inbox** — a local HTTP listener (`127.0.0.1:18925` by default) that receives inspected pages from the bundled **Chrome / Edge and Firefox browser extensions**. Payloads appear in the Browser view; attach them to any chat.

### Scheduled tasks (a capability Kombai does not have)

- Interval-based unattended AI agent runs: name, prompt, project folder, interval in minutes, model.
- Every run opens a new chat thread tagged with the schedule and links back from the task card.
- Run now, pause/enable, delete; `ok` / `error` status and next/last run timestamps persisted in `~/.openkombai/data/schedules.json`.

### MCP in both directions — MCP server and external MCP client

- **OpenKombai as an MCP server** — a stdio JSON-RPC **Model Context Protocol** bridge (`build/main/mcp/stdio.js`) that talks to the running desktop app over an authenticated local control server. Exposed tools:
  - `openkombai_chat_start` — start an agent chat in a project folder (optional model key + title),
  - `openkombai_chat_status` — poll a run (with optional wait) and get the final answer,
  - `openkombai_list_projects` — recent projects,
  - `openkombai_search_threads` — search chats by title/content,
  - `openkombai_export_thread` — export a thread as Markdown or JSON.
  Works with Claude Code (`claude mcp add openkombai -- node <path>/build/main/mcp/stdio.js`), Claude Desktop, Cursor, or any MCP client. Auth uses a bearer token generated in `~/.openkombai/mcp-token`.
- **External MCP servers as agent tools** — add any stdio MCP server (name, command, args, `KEY=VALUE` env) in Settings → MCP. Its tools are offered to the agent as `mcp__<server>__<tool>` alongside the built-in file tools. Connection status and tool lists refresh live in the UI.

### Git worktrees & pull requests

- Repository status, branch list, dirty files.
- **Worktrees** — add a branch in a sibling worktree folder (`<repo>--wt-<branch>`), open it as the active project, remove it when done.
- **Push & create PR** — runs `git push -u origin <branch>` then `gh pr create` for the current non-default branch.

### Settings, diagnostics & local resources

- **Models tab**: Ollama URL + suggested `ollama pull` commands for this machine, full model catalog, BYOK provider management, model connection test.
- **General tab**: default chat model, design model, auto-approve toggle for mutating tools (`write_file`, `run_command`), extension inbox enable/port, MCP control port, folder shortcuts.
- **Project tab**: rules, memory, skills, codebase context graph stats (components + import edges) with rebuild.
- **Git tab**, **MCP tab**, and an **About tab** with live memory/uptime stats and a **diagnostics bundle** export (versions, ports, redacted prefs and keys, MCP status, log ring).

---

## OpenKombai vs. Kombai desktop (v2.0.199)

| Area | Kombai desktop (v2.0.199) | OpenKombai 2.0 |
| --- | --- | --- |
| Agent chat on a codebase | Yes | Yes — 5 project tools incl. shell, 24-step loop, streamed tool cards |
| Model access | Kombai-hosted models | Local Ollama, BYOK OpenAI-compatible / Anthropic / remote Ollama, external CLI agents |
| Design canvas from prompts / screenshots | Yes | Yes — UI / wireframe / Figma modes, design systems, HTML export |
| Figma integration | Yes | Yes — REST file import, frame outline, palette + fonts |
| Embedded browser / page inspection | Yes (plus extension) | Yes — webview inspect (DOM + React fibers + components), screenshot to chat, audit |
| Browser extension (Chrome) | Yes | Yes — `browser-extension/` (MV3 side panel) |
| Firefox sidebar extension | No | Yes — `manifest.firefox.json` |
| Web audit (a11y / SEO / performance) | Yes | Yes — same static checks, scored 0–100 |
| Plan / build modes | Yes | Single agent mode with rules / memory / skills per project |
| Codebase context index | Yes (cloud-indexed) | Local static index — components + relative import graph |
| MCP | Proprietary integration | Both directions: MCP server (stdio) + external MCP client |
| Scheduled / recurring agent runs | No | Yes — interval scheduler |
| Chat export (Markdown / JSON) | No | Yes |
| Worktrees + PR creation | Yes (git integration) | Yes — worktree management + `gh pr create` |
| Voice input | No | Yes (Web Speech API where available) |
| Diagnostics / bug-report bundle | Yes | Yes — redacted JSON bundle |
| Local-first / private / free | Paid, cloud-hosted | Yes — zero accounts, zero telemetry, data stays in `~/.openkombai` |

---

## Getting started

### Prerequisites

- **Node.js 20+** (developed on Node 24) and npm.
- **Electron** installs with `npm install` (if your npm blocks postinstall scripts, run `node node_modules/electron/install.js` once to download the binary).
- **Ollama** (optional but recommended): [ollama.com](https://ollama.com). Pull a coder model and optionally a vision model:

  ```bash
  ollama pull qwen2.5-coder:7b
  ollama pull qwen2.5-vl:7b
  ```

  Any Ollama model works; the app shows machine-specific suggestions in Settings → Models.

### Install and run

```bash
git clone https://github.com/gojodennis/OpenKombai.git
cd OpenKombai
npm install
npm run build          # tsc (main+preload) + vite (renderer) -> build/
npm start              # build + launch Electron
```

During development you can rebuild the renderer only (`npm run build:renderer`) and launch with `npm run dev` (`electron .`). Set `OPENKOMBAI_DEVTOOLS=1` to open DevTools attached to the main window and log renderer console messages into the app log ring.

### First run

1. Open the app. It starts in a built-in workspace folder (`~/.openkombai/workspace`) and can open any project folder via **Open…**.
2. If Ollama is running, local models appear in the picker immediately; otherwise add a provider in **Settings → Models** (OpenAI-compatible, Anthropic, or a remote Ollama host).
3. Pick a model in the chat header and send a message. The agent can read/write files, search, and run commands in the open project.
4. Turn **Auto-approve mutating tools** off in Settings → General if you want the agent blocked from writing files or running commands until you enable it.

### Environment variables

| Variable | Purpose | Default |
| --- | --- | --- |
| `OPENKOMBAI_HOME` | Data root (prefs, threads, assets, design, exports, workspace, MCP token) | `~/.openkombai` |
| `OPENKOMBAI_CONTROL_PORT` | Control server port used by the MCP stdio bridge | `18920` (from `prefs.controlPort`) |
| `OPENKOMBAI_DEVTOOLS` | `1` opens DevTools and logs renderer console lines | unset |

---

## Data layout

```
~/.openkombai/
  prefs.json                 # preferences, providers (with API keys), MCP servers
  mcp-token                  # bearer token for the local control server
  workspace/                 # default project folder
  exports/                   # exported threads, design HTML, diagnostics bundles
  data/
    threads/<id>.json        # each chat thread
    assets/<threadId>/...    # saved image attachments
    design/systems.json      # design systems
    design/canvas-<hash>.json# per-project design canvas
    schedules.json           # scheduled jobs

<project>/.openkombai/
  rules.md                   # always-follow instructions (injected into system prompt)
  memory.md                  # persistent project memory
  skills/<name>.md           # reusable skills
  context-graph.json         # cached codebase index
```

The local servers bind to `127.0.0.1` only:

- **Control server** `127.0.0.1:18920` — used by the MCP stdio bridge; every route except `/health` requires the `x-okb-token` bearer token (`~/.openkombai/mcp-token`). Endpoints: `/health`, `GET /projects`, `GET /threads?query=`, `GET /thread/:id`, `POST /chat/start`, `GET /chat/status?threadId=`, `POST /thread/export`.
- **Extension inbox** `127.0.0.1:18925` — accepts `POST /inspect` (`url`, `title`, `html`, `text`, `react`, `source`), `GET /payloads`, `GET /health`, with permissive CORS for the browser extension. Can be disabled or re-ported in Settings → General.

---

## MCP server setup (Model Context Protocol)

The stdio bridge lives at `build/main/mcp/stdio.js` after `npm run build` (or `npm run build:node`). The desktop app must be running, because the bridge forwards to the control server.

**Claude Code:**

```bash
claude mcp add openkombai -- node "C:\path\to\OpenKombai\build\main\mcp\stdio.js"
```

**Claude Desktop / Cursor (`mcpServers` JSON):**

```json
{
  "mcpServers": {
    "openkombai": {
      "command": "node",
      "args": ["C:\\path\\to\\OpenKombai\\build\\main\\mcp\\stdio.js"]
    }
  }
}
```

The Settings → MCP tab shows the exact command for the current install and copy-paste snippets. If you run the app with a custom `OPENKOMBAI_HOME`, set the same variable in the MCP server `env`.

Typical flow: your MCP client calls `openkombai_chat_start` with a prompt and `projectPath`; the desktop app opens a thread, runs the agent, and `openkombai_chat_status` polls until done and returns the final answer. `openkombai_export_thread` writes the transcript to `~/.openkombai/exports/`.

---

## Browser extension (Chrome, Edge, Firefox)

The unpacked extension lives in `browser-extension/`:

- `manifest.json` — Chrome / Edge (Manifest V3, side panel, service worker).
- `manifest.firefox.json` — Firefox (MV3 with `sidebar_action` + event-page background script).
- `content.js` — collects page HTML (≤ 500 KB), visible text (≤ 50 KB) and React fiber info on request.
- `sidepanel.html` / `panel.js` / `panel.css` — the panel UI: send current page, optional note, inbox URL setting, last-sent summary.
- `background.js` — opens the Chrome side panel on toolbar click.

**Chrome / Edge:** `chrome://extensions` → Developer mode → **Load unpacked** → select `browser-extension/`.

**Firefox (115+):** `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on** → select `browser-extension/manifest.firefox.json`. (Temporary add-ons last until Firefox restarts; for a permanent install, zip the folder with the Firefox manifest renamed to `manifest.json` and sign it via AMO, or set `xpinstall.signatures.required=false` in Developer Edition.)

Click the extension, press **Send page to OpenKombai**. The page lands in the extension inbox on `http://127.0.0.1:18925/inspect` (configurable in the panel). Open **Browser → Extension inbox** in OpenKombai, select the payload, and **Attach to chat** or **Audit**.

---

## Scripts

| Script | What it does |
| --- | --- |
| `npm run build:node` | Compile `src/main`, `src/preload`, `src/shared` with `tsc` → `build/` |
| `npm run build:renderer` | Build the React renderer with Vite → `build/renderer` |
| `npm run build` | Both of the above |
| `npm start` | Build, then launch Electron |
| `npm run dev` | Launch Electron against the existing `build/` |
| `npm run typecheck` | Strict typecheck for both node and renderer tsconfigs |
| `npm test` | Build main and run the `node:test` suite in `tests/` |
| `npm run mcp` | Run the MCP stdio bridge against the running app |

---

## Architecture

```
src/
  shared/
    types.ts       domain types shared by main + renderer
    channels.ts    the 16 IPC channel names
    tech.ts        dependency → tech-stack label mapping
  main/            Electron main process (no worker processes, no Python)
    index.ts       app bootstrap, okb:// protocol, BrowserWindow, webview hardening
    ipc.ts         IPC router — every okb:* channel, uniform { ok, data | error } envelope
    agent.ts       AgentService: model loop, tool loop (24 steps), CLI agents, persistence
    providers.ts   streaming adapters: Ollama /api/chat, OpenAI-compatible SSE, Anthropic SSE
    models.ts      Ollama discovery, BYOK providers, CLI agent detection, model catalog
    modelResolve.ts  model key (`providerId::model`) → runtime routing
    tools.ts       project tools (list/read/write/search/run) + sandbox
    mcp/client.ts  MCP client (stdio JSON-RPC) for external servers
    mcp/stdio.ts   MCP server bridge (stdio ↔ control server)
    mcp/definitions.ts  MCP tool catalog exposed to clients
    controlServer.ts   authenticated local HTTP API for the MCP bridge
    extensionInbox.ts  local HTTP inbox for the browser extension
    store.ts       JSON store root, threads, assets, design, schedules, project docs
    scheduler.ts   interval scheduler engine (pure, clock-injectable)
    design.ts      design screen generation (prompt / screenshot / Figma)
    figma.ts       Figma REST import: file key, frames, palette, fonts
    audit.ts       static HTML audit (a11y / SEO / performance)
    indexer.ts     codebase context graph (components + relative import edges)
    git.ts         status, branches, worktrees, push + gh pr create
    exporter.ts    thread → Markdown / JSON export
    logs.ts        in-memory log ring exposed in diagnostics
    token.ts       local bearer token for the control server
  preload/index.ts narrow window.okb bridge (invoke / on), no Node APIs leaked
  renderer/        React 19 + Vite UI
    App.tsx        shell, sidebar, projects, threads, stream event handling, nav
    api.ts         typed client over window.okb
    components/    ChatView, DesignView, BrowserView, ScheduleView, SettingsView, ModelPicker, Markdown
browser-extension/ Chrome + Firefox page bridge
tests/             node:test suites (audit, scheduler, exporter, models, providers, indexer, git, figma)
```

Security posture: the renderer runs with `contextIsolation: true`, `nodeIntegration: false`, a strict CSP, and talks to the main process only through allow-listed channels exposed by the preload script. The `okb://app/` and `okb://asset/` protocol handlers resolve paths strictly inside their roots. Webviews cannot register preloads and run sandboxed. Design previews render in a `sandbox="allow-scripts"` iframe with no network access assumed by the generation prompt.

---

## Testing

```bash
npm test
```

Runs 26 unit tests covering the audit rules, scheduler sweep / run-now logic, thread export, model discovery and catalog building, all three streaming protocol parsers (with fake `fetch`), the codebase indexer, worktree list parsing, and Figma helpers.

The app has also been smoke-tested end to end against a mock OpenAI-compatible server: Electron boots, the renderer loads without console errors, the MCP stdio bridge starts a chat, the agent issues a real `list_files` tool call, streams the final answer, persists the thread with tool records, the control server serves it, and `openkombai_export_thread` writes the transcript. Live Ollama inference is not covered by automated tests — start Ollama and pick a local model to verify that path on your machine.

---

## FAQ

**Is OpenKombai a free alternative to Kombai?**
Yes. OpenKombai is an MIT-licensed, open-source desktop app that implements a comparable AI coding agent and design-to-code workflow — local-first and free, with no subscription.

**Does OpenKombai work offline?**
Yes, when you use local Ollama models. Chat, file tools, shell commands, the scheduler and MCP bridging all run on your machine. Only features that call the network — hosted BYOK providers, Figma import, and opening external sites in the embedded browser — need connectivity.

**Can OpenKombai convert screenshots and Figma files into code?**
Yes. Design mode generates self-contained HTML screens from prompts, screenshot references, or Figma frames imported via the Figma REST API, guided by your design-system tokens. Screens export as standalone HTML.

**Does OpenKombai support MCP (Model Context Protocol)?**
Yes — in both directions. OpenKombai can act as an MCP server for Claude Code, Claude Desktop, Cursor and other MCP clients, and it can consume external stdio MCP servers as extra agent tools.

**Which AI providers are supported?**
Ollama (local or remote), any OpenAI-compatible endpoint (OpenAI, OpenRouter, LM Studio, vLLM, Groq, Together, …), Anthropic, and external Claude Code / Codex CLIs if installed.

**Which browsers does the extension support?**
Chrome and Edge (Manifest V3 side panel) and Firefox 115+ (sidebar action).

**Where is my data stored?**
Everything is local: `~/.openkombai` for preferences, threads, assets, designs, exports and the MCP token; `<project>/.openkombai` for project rules, memory, skills and the context graph.

**Is OpenKombai affiliated with Kombai?**
No. OpenKombai is an independent open-source project and is not affiliated with or endorsed by Kombai.

---

## Known limitations

- **Ollama must be running** for local models; the app reports `Ollama offline` in Settings and the picker rather than failing silently. Live inference against a real Ollama daemon was not exercised in the build environment (daemon not running); the request/response parsing is covered by unit tests using recorded protocol shapes.
- **Voice input** depends on Chromium exposing `SpeechRecognition`; on systems without it the mic button is disabled.
- **Anthropic** requires a vision-capable model for screenshot design generation; non-vision models simply omit the image.
- **CLI agents** (Claude Code / Codex) are run non-interactively with the prompt file; behaviour depends on the installed CLI version.
- **Figma import** requires a Figma personal access token with file read scope; the token is stored in `prefs.json` on your machine.
- **Browser extension** is distributed unpacked (no Chrome Web Store / AMO listing).

---

## Contributing

PRs and issues welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT — see [LICENSE](LICENSE).

---

**Topics / tags:** kombai-alternative · open-source · ai-coding-agent · local-first · privacy-first · ollama · local-llm · byok · design-to-code · screenshot-to-code · figma-to-code · image-to-code · ai-design-canvas · mcp · model-context-protocol · mcp-server · mcp-client · electron · typescript · react · vite · browser-extension · web-audit · developer-tools

`#OpenKombai #KombaiAlternative #OpenSource #AI #AIAgent #AICoding #LocalFirst #PrivacyFirst #Ollama #LocalLLM #BYOK #DesignToCode #ScreenshotToCode #FigmaToCode #ImageToCode #MCP #ModelContextProtocol #Electron #TypeScript #React #Vite #DeveloperTools #WebDev #BuildInPublic #OpenSourceAI`
