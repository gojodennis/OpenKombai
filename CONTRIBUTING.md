# Contributing to OpenKombai

Thanks for taking the time to contribute. OpenKombai is a local-first desktop AI coding agent and design canvas — a free, open-source alternative to Kombai — built as an Electron + TypeScript + React app.

## How can I contribute?

### Reporting bugs

- Use a clear, descriptive title.
- Describe the exact steps to reproduce, what you expected, and what happened.
- Include your OS, Node version, and the diagnostics bundle from **Settings → About → Generate diagnostics bundle** (keys and tokens are redacted before export).

### Pull requests

1. Fork the repo and create your branch from `main`.
2. If you changed logic in `src/main` or `src/shared`, add or update tests in `tests/` and run `npm test`.
3. Run `npm run typecheck` before opening the PR.
4. Update `README.md` when you add or change features, settings or scripts.
5. Keep PRs focused — one feature or fix per PR.

### Development setup

```bash
npm install
npm run build
npm run dev       # launches Electron against build/
npm test          # build:node + node:test suites
npm run typecheck
```

See `README.md` for the architecture overview, MCP setup, browser extension install steps and environment variables.

If `npm install` skips Electron's postinstall step (npm `allowScripts` restriction), run `node node_modules/electron/install.js` once to fetch the Electron binary.

## Style guides

### Git commit messages

- Present tense, imperative mood ("Add scheduler engine", not "Added scheduler engine").
- Limit the first line to 72 characters or less.
- Reference issues and PRs after the first line where relevant.

### TypeScript

- Strict TypeScript — no `any` where a real type fits; prefer interfaces in `src/shared/types.ts` for anything crossing IPC.
- Main-process modules must not import `electron` unless they live in `index.ts` or `ipc.ts` — keeping `store`, `scheduler`, `providers`, `models`, `audit`, `indexer`, `git`, `figma` and `exporter` Electron-free is what makes them unit-testable with plain `node --test`.
- IPC handlers return plain data; errors throw and are wrapped by the router into `{ ok: false, error }`.
- Renderer components are functional components with hooks; all main-process access goes through `src/renderer/api.ts`.

### Tests

- Use `node:test` + `node:assert/strict` (the suite lives in `tests/*.test.js` and imports compiled output from `build/main/`).
- Inject fake `fetch` implementations for provider tests; inject clocks for scheduler tests.

## License

By contributing, you agree that your contributions are licensed under the MIT License.
