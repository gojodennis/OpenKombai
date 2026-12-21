# Contribute to OpenKombai

[Back to OpenKombai](../../README.md) · [Setup and integrations](../setup.md) · [Contribution rules](../../CONTRIBUTING.md)

You can help by explaining a confusing step, reporting a bug, improving a screen, or adding a test. You can run the app and its tests without a paid AI account.

## Pick a first task

| If you like… | Try this |
| --- | --- |
| Writing | Follow the [quick start](../../README.md#run-openkombai) on a fresh checkout. Rewrite a step where you got stuck. |
| Design | Open the app at 1080 × 680. Check that labels fit and you can reach controls with the keyboard. |
| Testing | Read [the tests](../../tests/) and add a small example that covers a missing case. |
| Debugging | Pick an [open issue](https://github.com/gojodennis/OpenKombai/issues) and write down the shortest steps that reproduce it. |

For a bug report, include your operating system, Node.js version, expected result, and actual result. If you attach a diagnostics file from **Settings → About**, review it first and remove any private details.

## Run your own copy

Fork the repository on GitHub. Replace `YOUR-USERNAME` below with your GitHub name. Use Node.js 22.12 or newer and npm.

```sh
git clone https://github.com/YOUR-USERNAME/OpenKombai.git
cd OpenKombai
git switch -c improve-chat-help
npm install
npm start
```

Choose a branch name that describes your change. Start from `main`.

**After editing files**, close the desktop window and run `npm start` again. It builds both parts of the app. `npm run dev` opens the last build, so it won’t show edits that you haven’t built yet.

## Find the right file

OpenKombai uses Electron for the desktop window, React for the interface, TypeScript for the app code, and Vite to build the interface.

| What you want to change | Where to start |
| --- | --- |
| Navigation and layout | [App.tsx](../../src/renderer/App.tsx) and [styles.css](../../src/renderer/styles.css) |
| Chat, Design, Browser, Schedule, or Settings | [React components](../../src/renderer/components/) |
| AI replies and tools | [agent.ts](../../src/main/agent.ts), [providers.ts](../../src/main/providers.ts), and [tools.ts](../../src/main/tools.ts) |
| Saved data and scheduled tasks | [store.ts](../../src/main/store.ts) and [scheduler.ts](../../src/main/scheduler.ts) |
| Browser extension | [Panel and page scripts](../../browser-extension/) |

To trace a button click, start in its React component. Follow the call into [api.ts](../../src/renderer/api.ts), through the [preload bridge](../../src/preload/), and into [ipc.ts](../../src/main/ipc.ts). The [shared folder](../../src/shared/) defines the message names and data types that both sides use.

## Check your change

```sh
npm run typecheck
npm test
```

If you change app logic, add or update a test in [tests](../../tests/). The tests use Node’s built-in test runner. Use fake network replies for model tests and a fixed clock for scheduling tests.

For a visual change, open the affected screen and try it with both empty and filled-in fields. Take before and after screenshots with sample data.

## Open a pull request

1. Review `git diff` and `git status`. Leave out private data and generated builds.
2. Commit your changes and push your branch to your fork.
3. Open a pull request against `main`. Explain the problem, what you changed, and how you tested it. Link the issue if there is one.

Keep each pull request focused on one change. See [CONTRIBUTING.md](../../CONTRIBUTING.md) for code style, commit messages, and license terms.
