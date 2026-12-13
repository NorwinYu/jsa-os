# Contributing

Thanks for taking a look. This project is a simulated desktop OS that runs entirely in the browser, so most contributions are either:

- **Kernel / devices / syscalls** in `src/kernel` and `src/shared`
- **Shell** (window manager, menu bar, Dock, dialogs) in `src/shell`
- **Apps** in `src/apps` (each app is an independent bundle that talks to the system only through `@js-anything/sdk`)
- **Store apps** in `store-apps` (installed through the App Store, verified by SHA-256 + Ed25519)

## Ground rules

1. **Apps must go through the SDK.** No direct `fetch`, `localStorage`, `navigator`, WebAudio or DOM access to the host from an app bundle. If an app needs a capability, add a syscall first.
2. **Everything is simulated.** Files live in JSFS on an IndexedDB block device, network goes through `net.fetch`, audio through the audio device. Don't reach around the kernel.
3. **Both languages.** Every user-facing string must exist in Chinese and English; `src/shared/i18n.test.ts` enforces that referenced keys have both.
4. **Every image change needs a smoke test.** Run `npm run build:apps`, refresh the page, and verify the app still boots.
5. **No secrets in the repo.** API keys belong in the running system's settings, never in source, tests or docs. `scripts/.store-key.json` is gitignored on purpose.

## Checks before sending a change

```sh
npm run verify   # typecheck + tests + theme audit + production build
```

`npm test` includes the syscall, VFS, scheduler, i18n and theme checks. For UI work, add a screenshot under `docs/screenshots/` and a row in `docs/progress.md` describing what changed and how you verified it.

## Commit style

One line, imperative, scoped to the area:

```
Files: zip compress and extract
Terminal: which and type
```

Keep the diff focused; docs and screenshot evidence go in the same commit.

## Reporting security issues

Please don't open a public issue for sandbox escapes or credential handling. See [SECURITY.md](SECURITY.md).
