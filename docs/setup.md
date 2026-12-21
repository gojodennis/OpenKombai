# Setup and integrations

[Back to OpenKombai](../README.md) · [Contributor guide](contributors/README.md)

## Troubleshooting

- **Electron did not install.** If npm skipped the Electron install script, run `node node_modules/electron/install.js` in the project folder, then run `npm start`.
- **Ollama is offline.** Start Ollama. In **Settings → Models**, check the address and click **Save & discover**. The default address is `http://127.0.0.1:11434`.
- **A screenshot is ignored.** Select a model that can read images. You can choose a separate model for Design in **Settings → General**.
- **Voice is disabled.** Voice input needs speech recognition support on your system.

## Send a browser page to OpenKombai

Keep the desktop app open. Check that **Browser extension inbox** is on in **Settings → General**.

- **Chrome or Edge** — Open `chrome://extensions` or `edge://extensions`, turn on **Developer mode**, click **Load unpacked**, and choose the [browser-extension](../browser-extension/) folder.
- **Firefox** — Make a separate copy of the extension folder. In the copy, replace `manifest.json` with [manifest.firefox.json](../browser-extension/manifest.firefox.json), keeping the name `manifest.json`. Open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and select that manifest. Repeat after restarting Firefox.

Open a page and click the extension icon. Review what you want to include before clicking **Send page to OpenKombai**. The page may contain private text or HTML.

In the desktop app, go to **Browser → Extension inbox**. Select the page and choose **Attach to chat** or **Audit**. If the inbox stays empty, check that the panel’s inbox URL uses the port in **Settings → General**. The default is `http://127.0.0.1:18925/inspect`.

## Connect other AI tools

The Model Context Protocol (MCP) lets other AI apps use tools in OpenKombai. OpenKombai can also use tools from external MCP servers.

1. Run `npm run build` to create `build/main/mcp/stdio.js`. If you already ran `npm start`, you have this file.
2. Keep OpenKombai open and go to **Settings → MCP**.
3. Under **Client setup**, copy the command or configuration for your client. It includes the path to the bridge on your computer.
4. In your client, try listing projects with `openkombai_list_projects`. You can also start a chat, check its progress, and export the result.

To add tools to OpenKombai, go to **Settings → MCP → External MCP servers**. Enter the server name, command, and any arguments. Only add commands you trust.

## Files and settings

The `~` in a path means your home folder. Use **Settings → About** to open the data or exports folder.

| Path | Contents |
| --- | --- |
| `~/.openkombai/prefs.json` | Settings, provider keys, and server details |
| `~/.openkombai/mcp-token` | Secret used by the local control server |
| `~/.openkombai/workspace/` | Default project |
| `~/.openkombai/exports/` | Exported chats, HTML pages, and diagnostics |
| `~/.openkombai/data/` | Threads, images, designs, and schedules |
| `<project>/.openkombai/` | Project rules, memory, skills, and code map |

Keep `prefs.json` and `mcp-token` private.

## Developer settings

| Environment variable | Purpose |
| --- | --- |
| `OPENKOMBAI_HOME` | Changes the data folder. Use the same value for the app and the MCP bridge. |
| `OPENKOMBAI_CONTROL_PORT` | Tells the MCP bridge which port to use. Match the desktop setting, which defaults to `18920`. |
| `OPENKOMBAI_DEVTOOLS` | Set to `1` before launch to open developer tools. |

Use `npm run build:node` to rebuild the main process and preload bridge, or `npm run build:renderer` to rebuild the interface. Run `npm run dev` to open the last build. To start the MCP bridge directly, use `npm run mcp` while the desktop app is open.
