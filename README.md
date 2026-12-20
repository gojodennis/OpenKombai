# OpenKombai — Free, Open-Source Kombai Alternative · Local-First AI Coding Agent & Design-to-Code Desktop App

**OpenKombai** is a free, open-source **alternative to [Kombai](https://kombai.com)**. It is a desktop app for coding with AI and turning designs into code. It is built with **Electron, TypeScript, React 19 and Vite**.

You can chat with an AI agent that reads and edits your project files, runs terminal commands, and helps you build. You can also turn text prompts, screenshots and **Figma** files into ready-to-use HTML pages. It works with local **[Ollama](https://ollama.com)** models, so you can use it offline. If you want a cloud model, you can add your own API key.

No account. No tracking. No API key needed to start.

> This repo used to hold an early prototype (Python + React + a VS Code extension). That code is gone. The app here is a full rebuild that follows the modern Kombai desktop app (v2.0.x). It also adds things Kombai does not have: **scheduled tasks, an MCP server, an MCP client, chat export, and a Firefox extension**.

**SEO keywords:** kombai alternative, open source kombai, free kombai, kombai desktop app, AI coding agent, local-first AI, privacy-first AI, offline AI coding assistant, Ollama desktop app, local LLM coding assistant, bring your own key AI, BYOK AI client, OpenAI-compatible client, Anthropic Claude client, design to code, screenshot to code, screenshot to HTML, Figma to code, Figma to HTML, image to code, AI UI generator, wireframe generator, AI design canvas, Electron React TypeScript app, Model Context Protocol, MCP server, MCP client, AI browser extension, web page inspector, React component inspector, accessibility audit, SEO audit, HTML audit, codebase indexer, git worktree manager, scheduled AI tasks, developer tools.

**Hashtags:** `#OpenKombai #KombaiAlternative #OpenSource #AI #AIAgent #AICoding #LocalFirst #PrivacyFirst #Ollama #LocalLLM #BYOK #DesignToCode #ScreenshotToCode #FigmaToCode #ImageToCode #MCP #ModelContextProtocol #Electron #TypeScript #React #Vite #DeveloperTools #WebDev #BuildInPublic #OpenSourceAI`

---

## Why use OpenKombai?

- **Free and open source (MIT).** No subscription, no seat fees, no usage limits.
- **Your data stays on your computer.** Chats, files, screenshots and designs are saved in `~/.openkombai`. Use Ollama and the app works fully offline.
- **A real coding agent.** It does not just chat. It can list, read, search and write files, and run shell commands in your project folder.
- **Design to code is built in.** A design canvas turns prompts, screenshots and Figma frames into clean HTML screens.
- **Works with other tools.** It can act as an MCP server, use external MCP servers, and connect to Chrome, Edge and Firefox.

---

## What it can do

### Chat with an AI coding agent

- **The agent can use tools** inside your project: `list_files`, `read_file`, `write_file`, `search_files` and `run_command`. Commands run in the project folder and stop after 60 seconds.
- **You can watch it work.** Tool calls, arguments, results and timing show up as cards in the chat and are saved with the reply.
- **Up to 24 steps per run.** You can press **Stop** at any time.
- **Projects.** Open any folder. Each project can have its own files in `<project>/.openkombai/`:
  - `rules.md` — rules the agent always follows
  - `memory.md` — notes the agent should remember
  - `skills/*.md` — reusable instructions
  - `context-graph.json` — a saved map of the code
- **Chat features:** markdown, copy buttons on code blocks, paste or drop images (vision models can see them), attach text files, and **export chats as Markdown or JSON**.
- **Many chats at once.** A chat keeps running while you switch views or projects. A small dot marks a chat that is busy.
- **Voice input** using the browser's speech API, when the system supports it.
- **Search, rename, delete** chats. New chats get a title automatically.

### Models: local Ollama, your own API keys, or CLI agents

- **Ollama (local, default).** The app finds your models at `http://127.0.0.1:11434`. It knows which models can see images (llava, qwen2.5-vl, gemma3, llama3.2-vision, moondream, pixtral, minicpm-v and others).
- **Your own API keys (BYOK).** Add an OpenAI-compatible endpoint (OpenAI, OpenRouter, LM Studio, vLLM, Groq, Together…), Anthropic, or a remote Ollama server. Keys are saved in `~/.openkombai/prefs.json` and are only sent to the endpoint you set. There is a **Test connection** button.
- **Command-line agents.** If `claude` (Claude Code CLI) or `codex` (Codex CLI) is installed, it shows up in the model list as `cli::claude` or `cli::codex` and runs as a normal program on a task file in your project.
- All model types support tool calling and streaming replies.

### Design canvas: prompts, screenshots and Figma to HTML

- **Each project has its own design canvas**, saved in `~/.openkombai/data/design/`. You get a list of screens and a live preview.
- **Modes:** high-quality UI, low-detail wireframe, or a close copy of a **Figma** frame. You can ask for changes to an existing screen and it updates in place.
- **What you can give it:**
  - a text prompt
  - a screenshot (sent to the model if it can see images)
  - **a Figma file** — paste a Figma link or file key and a personal access token. The app reads the file through the Figma API and pulls out frames, colours and fonts. You can pick a frame and turn it into a design system.
- **Design systems:** save colours, fonts, corner radius and notes. Every new screen follows them.
- Screens are saved as **single HTML files** with CSS inside. No scripts, no outside images or fonts. They look the same anywhere and are safe to preview.
- **Export** a screen as HTML. **Audit** it for accessibility, SEO and speed problems, with a score from 0 to 100.

### Built-in browser, page inspector and browser extension

- **A browser inside the app** with an address bar, back, forward and reload.
- **Inspect page** reads the page and shows its URL, title, HTML, visible text, and **React** details (whether React is used, how many components, their names).
- **Screenshot to chat** takes a picture of the page and puts it in the chat box.
- **Audit page** runs the same accessibility, SEO and speed check on the page.
- **Send to chat** adds a summary of the page (URL, title, React info, text, HTML) to your chat so the agent can talk about it.
- **Extension inbox** listens on `127.0.0.1:18925`. Pages sent from the **Chrome / Edge or Firefox extension** show up in the Browser view. From there you can send them to a chat or audit them.

### Scheduled tasks (not in Kombai)

- Set a task to run on a timer: name, prompt, project folder, how often (in minutes), and which model.
- Each run opens a new chat and links back to the task.
- You can run it now, pause it, turn it back on, or delete it. The last result (ok or error) and next run time are saved in `~/.openkombai/data/schedules.json`.

### MCP server and MCP client

- **Use OpenKombai as an MCP server.** A small stdio bridge (`build/main/mcp/stdio.js`) talks to the running app through a local server. The tools it offers are:
  - `openkombai_chat_start` — start a chat in a project folder
  - `openkombai_chat_status` — check a chat, and wait for the answer if you want
  - `openkombai_list_projects` — list recent projects
  - `openkombai_search_threads` — search your chats
  - `openkombai_export_thread` — save a chat as Markdown or JSON

  It works with Claude Code, Claude Desktop, Cursor, or any MCP client. A secret token is created at `~/.openkombai/mcp-token` to protect the local server.
- **Use other MCP servers in the agent.** In Settings → MCP, add a server by name, command, arguments and env values. Its tools are offered to the agent as `mcp__<server>__<tool>`, next to the normal file tools. You can see which servers are connected and what tools they have.

### Git worktrees and pull requests

- See the current branch and changed files.
- **Worktrees.** Make a new branch in its own folder next to your project (`<repo>--wt-<branch>`), open that folder as the project, and remove it when you are done.
- **Push and open a PR.** Runs `git push -u origin <branch>`, then `gh pr create`.

### Settings and diagnostics

- **Models:** Ollama address, suggested `ollama pull` commands, the full model list, your API providers, and a connection test.
- **General:** default chat model, design model, a switch to allow or block file writes and commands, the extension inbox on/off and port, and the MCP port.
- **Project:** rules, memory, skills, and the code map (with a rebuild button).
- **Git**, **MCP**, and **About**. The About tab shows memory use, uptime, folder buttons, and a **diagnostics file** you can attach to a bug report. Keys and tokens are hidden in it.

---

## OpenKombai vs. Kombai desktop (v2.0.199)

| Area | Kombai desktop | OpenKombai 2.0 |
| --- | --- | --- |
| Chat with an agent on your code | Yes | Yes |
| Models | Kombai's own models | Ollama (local), your own API keys, CLI agents |
| Design canvas from prompts and screenshots | Yes | Yes, plus wireframes and Figma frames |
| Figma import | Yes | Yes |
| Browser and page inspection | Yes | Yes |
| Chrome extension | Yes | Yes |
| Firefox extension | No | Yes |
| Accessibility / SEO / speed audit | Yes | Yes |
| Plan and build modes | Yes | One agent mode, with rules, memory and skills |
| Code map | Yes (in the cloud) | Yes (made on your computer) |
| MCP | Own integration | Server and client, both open |
| Scheduled tasks | No | Yes |
| Export chats | No | Markdown and JSON |
| Worktrees and pull requests | Yes | Yes |
| Voice input | No | Yes (where supported) |
| Diagnostics file | Yes | Yes |
| Free, private, local | Paid, cloud | Free, no tracking, saved on your computer |

---

## Getting started

### What you need

- **Node.js 20 or newer** (made with Node 24) and npm.
- **Electron** is installed by `npm install`. If npm skips install scripts, run `node node_modules/electron/install.js` once.
- **Ollama** (optional, but recommended) from [ollama.com](https://ollama.com). Pull a coding model and a vision model:

  ```bash
  ollama pull qwen2.5-coder:7b
  ollama pull qwen2.5-vl:7b
  ```

  Any Ollama model will work.

### Install and run

```bash
git clone https://github.com/gojodennis/OpenKombai.git
cd OpenKombai
npm install
npm run build          # build the app and the UI into build/
npm start              # build, then open the app
```

While working on the UI you can run `npm run build:renderer` and then `npm run dev`. Set `OPENKOMBAI_DEVTOOLS=1` to open developer tools and see UI messages in the app log.

### First time you open it

1. The app starts in its own folder, `~/.openkombai/workspace`. Use **Open…** to pick any other project folder.
2. If Ollama is running, your local models show up in the model picker right away. If not, add a provider in **Settings → Models**.
3. Pick a model at the top of a chat and type a message. The agent can read and write files, search, and run commands in your project.
4. If you do not want the agent to write files or run commands without asking, turn off **Auto-approve mutating tools** in Settings → General.

### Settings you can change with environment variables

| Name | What it does | Default |
| --- | --- | --- |
| `OPENKOMBAI_HOME` | Where the app keeps its data | `~/.openkombai` |
| `OPENKOMBAI_CONTROL_PORT` | Port of the local server used by the MCP bridge | `18920` |
| `OPENKOMBAI_DEVTOOLS` | Set to `1` to open developer tools | off |

---

## Where things are saved

```
~/.openkombai/
  prefs.json                 # settings, providers (with keys), MCP servers
  mcp-token                  # secret for the local control server
  workspace/                 # default project folder
  exports/                   # saved chats, design HTML, diagnostics
  data/
    threads/<id>.json        # chats
    assets/<threadId>/...    # saved images
    design/systems.json      # design systems
    design/canvas-<hash>.json# design canvas for each project
    schedules.json           # scheduled tasks

<project>/.openkombai/
  rules.md                   # rules the agent always follows
  memory.md                  # project notes
  skills/<name>.md           # reusable skills
  context-graph.json         # saved code map
```

Two small servers run on your computer only (`127.0.0.1`):

- **Control server, port 18920.** Used by the MCP bridge. Every path except `/health` needs the token from `~/.openkombai/mcp-token`. Paths: `/health`, `GET /projects`, `GET /threads?query=`, `GET /thread/:id`, `POST /chat/start`, `GET /chat/status?threadId=`, `POST /thread/export`.
- **Extension inbox, port 18925.** Takes `POST /inspect` (with `url`, `title`, `html`, `text`, `react`, `source`), `GET /payloads` and `GET /health`. You can turn it off or change the port in Settings → General.

---

## Setting up the MCP server

After `npm run build` (or `npm run build:node`), the bridge is at `build/main/mcp/stdio.js`. The desktop app must be open, because the bridge sends requests to it.

**Claude Code:**

```bash
claude mcp add openkombai -- node "C:\path\to\OpenKombai\build\main\mcp\stdio.js"
```

**Claude Desktop or Cursor (`mcpServers` JSON):**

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

The Settings → MCP tab shows the exact command and text you can copy for your setup. If you changed `OPENKOMBAI_HOME`, add the same value to the MCP server's `env`.

How it usually goes: your MCP client calls `openkombai_chat_start` with a prompt and a `projectPath`. The app opens a chat and runs the agent. `openkombai_chat_status` checks the chat and waits for the reply. `openkombai_export_thread` saves the chat to `~/.openkombai/exports/`.

---

## Browser extension (Chrome, Edge, Firefox)

The extension is in `browser-extension/`:

- `manifest.json` — Chrome and Edge
- `manifest.firefox.json` — Firefox
- `content.js` — reads the page HTML (up to 500 KB), visible text (up to 50 KB) and React info
- `sidepanel.html`, `panel.js`, `panel.css` — the panel you click in
- `background.js` — opens the Chrome side panel when you click the toolbar icon

**Chrome / Edge:** go to `chrome://extensions`, turn on Developer mode, click **Load unpacked**, and pick the `browser-extension/` folder.

**Firefox (115+):** go to `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and pick `browser-extension/manifest.firefox.json`. Temporary add-ons are removed when Firefox closes. To keep it, rename the Firefox manifest to `manifest.json` and sign the zip on AMO, or use Firefox Developer Edition with `xpinstall.signatures.required=false`.

Open the extension and press **Send page to OpenKombai**. The page goes to `http://127.0.0.1:18925/inspect` (you can change this in the panel). In OpenKombai, open **Browser → Extension inbox**, pick the page, and click **Attach to chat** or **Audit**.

---

## Commands

| Command | What it does |
| --- | --- |
| `npm run build:node` | Build the app logic into `build/` |
| `npm run build:renderer` | Build the UI into `build/renderer` |
| `npm run build` | Build both |
| `npm start` | Build and open the app |
| `npm run dev` | Open the app using the last build |
| `npm run typecheck` | Check the code for type errors |
| `npm test` | Build the app logic and run the tests in `tests/` |
| `npm run mcp` | Run the MCP bridge against the open app |

---

## How the code is laid out

- `src/shared/` — types and names used by both parts of the app.
- `src/main/` — the background part of the app. It runs the agent, model calls, tools, files, design, browser inbox, scheduler, MCP, git and the local servers. It does not need Electron for most of its files, so it is easy to test.
- `src/preload/` — a small safe bridge between the UI and the background.
- `src/renderer/` — the React UI: chat, design, browser, schedule and settings views.
- `browser-extension/` — the Chrome and Firefox extension.
- `tests/` — unit tests.

Safety: the UI cannot use Node or access files directly. It can only call a fixed list of channels. The `okb://` file handlers only serve files from inside their own folders. Webviews have no preload scripts and run sandboxed. Design previews run in a sandboxed iframe.

---

## Tests

```bash
npm test
```

There are 26 unit tests. They cover the audit rules, the scheduler, chat export, model discovery and the model list, the three model streaming formats (with a fake `fetch`), the code map, worktree parsing, and Figma helpers.

The app was also tested from start to finish with a fake OpenAI-compatible model: the app opens, the UI loads with no errors, the MCP bridge starts a chat, the agent makes a real `list_files` tool call, the answer streams back, the chat is saved with its tool record, and `openkombai_export_thread` saves the transcript. Testing with a real Ollama model was not done here, because Ollama was not running on the build machine.

---

## FAQ

**Is OpenKombai a free alternative to Kombai?**
Yes. It is free, open source (MIT), and does much of the same work: an AI coding agent plus a design-to-code canvas.

**Does it work offline?**
Yes, when you use local Ollama models. Chats, file tools, commands, the scheduler and MCP all run on your computer. Only hosted API models, Figma import and opening web pages need the internet.

**Can it turn screenshots and Figma files into code?**
Yes. Design mode makes single-file HTML screens from prompts, screenshots or Figma frames, using your design system. You can export the HTML.

**Does it support MCP?**
Yes, both ways. Other apps can use OpenKombai as an MCP server, and OpenKombai can use other MCP servers as tools for the agent.

**Which AI providers can I use?**
Ollama (local or remote), any OpenAI-compatible API, Anthropic, and the Claude Code or Codex CLI if you have them.

**Which browsers does the extension work in?**
Chrome, Edge and Firefox 115 or newer.

**Where is my data?**
On your computer: `~/.openkombai` for the app, and `<project>/.openkombai` for each project's rules, memory, skills and code map.

**Is OpenKombai connected to Kombai?**
No. It is a separate project and is not affiliated with Kombai.

---

## Known limits

- **Ollama must be running** for local models. The app shows `Ollama offline` in Settings and the model picker if it is not. Real Ollama replies were not tested on the build machine because Ollama was not running; the reply parsing is tested with sample data.
- **Voice input** only works if the system provides speech recognition. Otherwise the button is disabled.
- **Anthropic** needs a model that can see images to use screenshots in Design. Other models just skip the image.
- **CLI agents** (Claude Code, Codex) run without a chat window, on a prompt file. Results depend on the version you have installed.
- **Figma import** needs a Figma personal access token that can read files. The token is saved in `prefs.json` on your computer.
- **The browser extension** is not on the Chrome Web Store or AMO. You load it from the folder.

---

## Contributing

Pull requests and bug reports are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT. See [LICENSE](LICENSE).

---

**Topics:** kombai-alternative · open-source · ai-coding-agent · local-first · privacy-first · ollama · local-llm · byok · design-to-code · screenshot-to-code · figma-to-code · image-to-code · ai-design-canvas · mcp · model-context-protocol · mcp-server · mcp-client · electron · typescript · react · vite · browser-extension · web-audit · developer-tools

`#OpenKombai #KombaiAlternative #OpenSource #AI #AIAgent #AICoding #LocalFirst #PrivacyFirst #Ollama #LocalLLM #BYOK #DesignToCode #ScreenshotToCode #FigmaToCode #ImageToCode #MCP #ModelContextProtocol #Electron #TypeScript #React #Vite #DeveloperTools #WebDev #BuildInPublic #OpenSourceAI`
