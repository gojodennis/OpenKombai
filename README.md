# OpenKombai

![OpenKombai banner with a folded K between a web page and a code editor](docs/assets/openkombai.png)

OpenKombai is a free, source-available desktop app that helps you write code and build web pages with AI. Open a project folder to ask questions about your code, or turn a sketch, screenshot, or Figma frame into an HTML page.

**[Want to contribute? Start with the contributor guide.](docs/contributors/README.md)**

Find a first task, learn where the code lives, and see how to test your changes.

## Run OpenKombai

Install [Git](https://git-scm.com/) and [Node.js](https://nodejs.org/) 22.12 or newer with npm. We recommend Node.js 24.

Open a terminal and run these commands.

```sh
git clone https://github.com/gojodennis/OpenKombai.git
cd OpenKombai
npm install
npm start
```

The first launch builds the app and opens a desktop window.

## Choose an AI model

You only need one of these options.

- **On your computer** — Install [Ollama](https://ollama.com/), start it, and run `ollama pull qwen2.5-coder:7b` in a terminal. In **Settings → Models**, click **Refresh catalog**. Once the model is downloaded, you can chat offline without an API key.
- **With an API key** — In **Settings → Models**, add Anthropic or an OpenAI-compatible service. The service may charge for use.
- **With a command-line tool** — If you already use Claude Code or Codex, select it from the model list in Chat.

## Try your first project

1. Click **Open** in the sidebar and choose a folder you trust.
2. Go to **Chat** and pick a model at the top of the window.
3. Ask “Where does this app start? Explain the main files without changing them.”

OpenKombai’s built-in tools can edit files and run commands by default. To block those actions, turn off **Auto-approve mutating tools** in **Settings → General** and save your preferences.

## Build a page

Open **Design** and try this prompt.

> Build a page for a neighborhood library. Show today’s opening hours, a book search box, and three upcoming events.

Click **Generate screen** to see the result. Use **Audit** to check for common problems, then **Export HTML** to save the page. For a screenshot, choose a model that can read images. Figma import needs a Figma access token.

## More things to try

- **Browser** — Open a page, inspect its HTML, or send a screenshot to Chat.
- **Schedule** — Run a task at regular intervals while the app is open. Each run starts a new chat.
- **Settings → Project** — Add notes and instructions for the AI to use in this project.

[Set up the browser extension, connect other AI tools, or find your saved files](docs/setup.md).

## Where your work goes

OpenKombai saves chats, designs, and settings in `~/.openkombai` on your computer. Project notes live in the project’s own `.openkombai` folder. A remote model can receive your prompt, attachments, and code the AI reads. Keep API keys and private files out of shared chats and bug reports.

OpenKombai is an independent project under the [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE). It is not affiliated with Kombai.
