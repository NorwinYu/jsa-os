# JSA OS

[![CI](https://github.com/NorwinYu/jsa-os/actions/workflows/ci.yml/badge.svg)](https://github.com/NorwinYu/jsa-os/actions/workflows/ci.yml)
[![Deploy](https://github.com/NorwinYu/jsa-os/actions/workflows/pages.yml/badge.svg)](https://github.com/NorwinYu/jsa-os/actions/workflows/pages.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-2ea44f.svg)](LICENSE)

**A simulated operating system that runs in the browser — built to make OS concepts visible.**

JSA OS renders a desktop in a web page: windows, a Dock, a menu bar, a virtual disk, a file system, processes and system calls. Nothing is faked at the UI level. The kernel really schedules processes, the file system really reads and writes 4 KiB blocks, and every syscall passes through a permission check and an event bus. An inspector panel shows that traffic live while you use the desktop, and it is open on first boot.

**Live demo:** [norwinyu.github.io/jsa-os](https://norwinyu.github.io/jsa-os/)

**Status:** alpha (`0.1.0`). It is built for learning and exploration; the syscall surface and disk format may still change between minor versions.

This is a **learning project**. Most operating-systems courses explain scheduling, syscalls, block devices and file systems on paper. Here they are small enough to read in an afternoon and observable while they run: you can watch a `read` turn into a cache miss, a block read, and a window update.

![Desktop](docs/screenshots/phase5-desktop-en.png)

## Why it exists

- **To make the machine inspectable.** Every kernel and device action is an event; the inspector is just a subscriber. There are no hidden shortcuts.
- **To separate policy from mechanism.** Apps are isolated bundles that can only ask the kernel for things. The kernel decides.
- **To learn by rebuilding.** A real window manager, a real block cache, a real VFS, a real scheduler — each small enough to change and re-test.

It is **not** a virtual machine and **not** a security product. It does not emulate a CPU, run existing binaries, or protect your real machine from malicious apps (see [SECURITY.md](SECURITY.md)).

## What you can do

- Browse, drag, rename, zip and extract files; edit text with undo, search and encodings; draw and save PNGs.
- Use a terminal with 40+ commands, pipes, redirects, aliases, history, `jsa://` URLs and a pager.
- Run the built-in `pi` coding agent in the terminal (`pi`): real provider or mock, streaming, tool calls (read/write/edit files, list directories, install apps, web search), and saved sessions.
- Use a browser that renders a sanitized HTML subset with local images and clickable links.
- Manage mail, calendar, reminders, notes, music, photos, a calculator, a 2048 game and more.
- Install an extra app from the App Store (signed catalog) or write your own against the SDK.
- Watch the kernel work in the inspector while all of the above happens.

## Screenshots

| | |
|---|---|
| ![Terminal](docs/screenshots/phase5-terminal-flow.png) | ![Browser](docs/screenshots/phase5-browser-render.png) |
| Terminal: prompt follows output, pipes, aliases, `jsa://` URLs | Browser: sanitized HTML rendering with local images |
| ![Files](docs/screenshots/phase2-files.png) | ![Photos](docs/screenshots/phase5-photos-en.png) |
| Files: tabs, thumbnails, drag and drop, ZIP | Photos: albums, slideshow, wallpaper |
| ![Calendar](docs/screenshots/phase5-calendar-week.png) | ![Mail](docs/screenshots/phase5-mail-remove-attach.png) |
| Calendar: week view, drag to reschedule, CSV export | Mail: drafts, search, attachments |
| ![Settings](docs/screenshots/phase5-settings-search.png) | ![Editor](docs/screenshots/phase5-textedit-wrap.png) |
| Settings: searchable navigation, permissions | Text editor: encodings, wrap, line numbers, size |
| ![Paint](docs/screenshots/phase3-paint.png) | ![Music](docs/screenshots/phase5-music-search.png) |
| Paint: brushes, shapes, undo, PNG save | Music: synthesized tracks, search, equalizer |
| ![App Store](docs/screenshots/phase5-appstore-catalog.png) | ![Lock screen](docs/screenshots/phase5-lock-en.png) |
| App Store: signed catalog, permissions, updates | Lock screen: multi-user, PIN, blurred wallpaper |
| ![Inspector](docs/screenshots/phase5-inspector-default.png) | |
| Inspector: open by default, showing disk, interrupts, devices, network, permissions, descriptors and scheduler | |

## Quick start

Requires Node.js 22+ (developed on 23.11.0) and a current Chromium-based browser.

```sh
npm install
npm run dev
```

Open the printed URL. The first boot formats the virtual disk and installs the built-in apps.

| Command | What it does |
|---|---|
| `npm run dev` | Build app images, then start Vite |
| `npm run build` | Build app images and the static site into `dist` |
| `npm run build:apps` | Rebuild only the app bundles in `src/apps` |
| `npm run typecheck` | TypeScript, no emit |
| `npm test` | Unit tests (Vitest) |
| `npm run audit:theme` | Fail on dark styles that are not scoped to the dark theme |
| `node scripts/smoke-apps.mjs` | CDP smoke test: boot every installed app |

After changing an app, run `npm run build:apps` and reload. The system notices the new image hash and reinstalls `/apps/<id>`.

## Architecture

Four layers. Lower layers never import upper layers, and apps can only reach the kernel through a message port.

```
┌──────────────────────────────────────────────────────────────┐
│ Apps — one sandboxed iframe per process                      │
│   29 built-in images, each using only @js-anything/sdk      │
├──────────────────────────────────────────────────────────────┤
│ Shell — trusted page code                                    │
│   window manager · menu bar · Dock · dialogs · inspector     │
├──────────────────────────────────────────────────────────────┤
│ Kernel — trusted page code                                   │
│   process table · syscall dispatch · permissions · VFS       │
│   scheduler · memory quotas · event bus · settings           │
├──────────────────────────────────────────────────────────────┤
│ Virtual devices                                              │
│   disk (IndexedDB) · clock · input · audio · display         │
└──────────────────────────────────────────────────────────────┘
```

### Boot

1. The shell creates the kernel, mounts the JSFS block device and runs recovery (`fsck`) if the last flush was interrupted.
2. `/system` and `/home` are checked; missing app images are installed from the built bundles.
3. System settings are read (theme, language, users, startup apps, lock policy).
4. Startup apps are spawned, the lock screen is shown if needed, and clock/reminder/alarm timers start.
5. The inspector subscribes to the event bus; from then on, everything it shows is real traffic.

### Processes and containers

There is no CPU emulation. Each app is a normal ES module executed by the browser's JS engine, but inside a container:

- The kernel injects a tiny loader via `srcdoc` into `sandbox="allow-scripts"` (no `allow-same-origin`). The container origin is `null`: no host DOM, cookies, `localStorage` or IndexedDB access.
- A Content-Security-Policy blocks network access from the container. Apps must use `net.fetch`, which the kernel mediates.
- App code arrives over a `MessagePort`, is imported from a blob URL, and talks back through the same port. Binary data is transferred, not copied.
- One process owns one window. Opening a second document spawns a second process.
- The scheduler runs an 8 ms quantum per tick and accounts CPU and memory; per-process memory limits produce `ENOMEM` instead of freezing the desktop.

Because sandboxed iframes from the same origin share a renderer process, a busy app can pause other apps. The shell stays responsive and offers a force-quit; this is a documented trade-off, not a bug.

![File manager](docs/screenshots/phase2-files.png)

### System calls

Apps never touch the host. The SDK turns calls into request messages; the kernel validates, checks permissions, executes and replies.

| Namespace | Examples |
|---|---|
| `fs` | `open`, `read`, `write`, `stat`, `readdir`, `rename`, `unlink`, `watch`, `sync` |
| `proc` | `spawn`, `kill`, `list`, `open`, `exit` |
| `dialog` | `message`, open/save file dialogs (the user grants paths) |
| `tty` | `alloc`, `write`, `read`, `input`, `resize`, `snapshot` |
| `net` | `fetch`, `ping` — the simulated network, permission-gated |
| `audio` | `tone`, `stop`, `gain` |
| `clipboard` | `read`, `write` |
| `images` | `install`, `list`, `restore` |
| `settings`, `system`, `time`, `log`, `memory`, `disk` | configuration, info, uptime, logs, quotas, cache stats |

Paths are virtual: an app sees `/home/...`; the kernel maps that to `/users/<current-user>/...` behind the scenes. File dialogs do the same — the app receives a path the user explicitly selected.

### Storage

- The disk is a 64 MiB block device: 4 KiB blocks, persisted in IndexedDB through a small device driver.
- A write-back block cache sits between the VFS and the device. Reads hit the cache, miss into a block read, and the inspector shows both.
- JSFS is a deliberately small file system: superblock, inode table, direct and indirect blocks, directories as files. `fsck` can check and repair it.
- Mutations are serialized and dirty blocks are flushed in one transaction, so the on-disk state is never half-updated.
- Layout: `/apps/<id>` (installed app images), `/system` (logs, users), `/home` (the current user's home), `/users/<name>` (all users), `/home/.recycle`.

### Devices and the shell

- **Display**: the compositor keeps window metadata (rect, z-order, focus); console apps draw a character framebuffer through the TTY, pixel apps use DOM.
- **Clock / input / audio**: the clock drives interrupts, input is reported by the loader, audio is a tone generator with gain.
- **Shell**: window manager (drag, resize, snap, minimize, tile/cascade, virtual desktops), Dock, menu bar, Launchpad, Spotlight, lock screen, notifications, clipboard history, file dialogs.
- **Multi-user**: each user gets an isolated home directory; switching users re-maps `/home`.
- **Permissions**: app manifests declare capabilities; the store asks before install and settings can revoke.

### Apps and the store

Each app is a Vite library build: `index.html`, `manifest.json` plus a built `main.js` and `style.css`, installed to `/apps/<id>` on the virtual disk. The App Store catalog is signed with Ed25519 and every package is checked against its SHA-256 before install.

The system ships **29 images**: 27 window apps plus two console programs — `console-demo` (a minimal syscall/TTY demo) and `pi-console`, the **reduced Pi coding agent** that runs inside the terminal. A larger GUI agent lives in `src/apps/agent` but is excluded from the image build (`EXCLUDED_APPS`), so it stays readable source rather than a shipped app. `pi-console` keeps the interesting half of the original GUI agent: a real provider (DeepSeek via `pi-ai`, or a deterministic mock), streaming output, the tool loop, `/model`, `/provider`, `/sessions`, `/resume` and `/self-test`. Tools include file read/write/edit, directory listing, app install, `web_search` and `fetch_url`. The larger GUI agent remains in the source tree for reference but is excluded from the built system.

Writing an app means importing `@js-anything/sdk` and using `sys.*`; see [CONTRIBUTING.md](CONTRIBUTING.md) for the rules.

## Repository layout

```
src/kernel/      kernel, syscalls, processes, scheduler, memory, settings, images
src/devices/     disk, clock, input, audio
src/fs/          block cache, JSFS, fsck
src/shell/       window manager, Dock, menu bar, dialogs, inspector, lock screen
src/apps/        30 built-in apps (compiled to public/images, installed into the VFS)
src/sdk/         the only API an app may use
src/shared/      bus, protocol, paths, i18n, fuzzy match, net helpers
store-apps/      independently installable apps
scripts/         app build, smoke test, theme audit
docs/            design specs, acceptance log, screenshots
```

## Design decisions and trade-offs

| Decision | Why | Cost |
|---|---|---|
| Sandboxed iframe per process | Apps get a real DOM and IME without touching the shell | Same-origin iframes share a renderer process |
| No CPU emulation | Keep the project about OS structure, not instruction decoding | Apps must be web apps |
| One process per window | Simple ownership and clean teardown | No multi-window apps |
| Syscalls over `MessagePort` | Explicit, inspectable boundary; binary transfer is cheap | All calls are asynchronous |
| Block device in IndexedDB | Persistent, observable block I/O | 64 MiB quota; browser storage rules apply |
| System-provided file dialogs | Apps only get paths the user chose | Apps cannot browse the whole disk |
| Event bus for everything | Inspector is a subscriber; no hidden instrumentation | Slight overhead per event |
| No UI framework beyond React | Fewer dependencies, easier to read | More hand-written UI code |

## Testing

`npm test` runs **242 tests across 37 files**, covering the parts where silence would be dangerous:

- JSFS against a reference model with randomized operations, plus `fsck`;
- block cache eviction and cache hits, disk transaction recovery;
- kernel lifecycle, syscall dispatch, permissions, per-user home mapping;
- scheduler, memory quotas, window manager, virtual desktops;
- settings read/write and de-duplication, search index, unit conversion, calculator;
- i18n coverage (every referenced key must exist in both languages) and a theme audit that fails on unscoped dark styles.

UI work is verified by driving a real Chrome over CDP and taking screenshots; each round's change and its evidence lands in [docs/progress.md](docs/progress.md), and the acceptance record is in [docs/acceptance.md](docs/acceptance.md).

## Limitations

- No CPU, registers or instruction emulation; existing OS binaries cannot run.
- The sandbox isolates simulated apps from the shell — it is not a browser security boundary.
- One busy app can pause other apps (shared renderer process); the shell can force-quit it.
- All syscalls are asynchronous; CPU and memory limits are per-process estimates, not kernel-enforced QoS.
- Data lives in this browser's storage; clearing site data removes the virtual disk.
- Some browser/OS shortcuts cannot be intercepted; `Esc` exits fullscreen.

## Documentation

The detailed specs are currently written in Chinese (the English README is the canonical introduction):

- [docs/design.md](docs/design.md) — goals, non-goals, architecture, verified assumptions.
- [docs/spec-kernel.md](docs/spec-kernel.md) — event bus, processes, containers, message protocol, syscalls, SDK.
- [docs/spec-storage.md](docs/spec-storage.md) — block device, block cache, disk format, file system.
- [docs/spec-ui.md](docs/spec-ui.md) — shell, window manager, dialogs, apps, inspector.
- [docs/apps.md](docs/apps.md) — how deeply each app uses the kernel.
- [docs/progress.md](docs/progress.md) — round-by-round implementation log with evidence.
- [docs/HISTORY.md](docs/HISTORY.md) — every commit, grouped by phase, as a chronological log.

## Contributing and security

- [CONTRIBUTING.md](CONTRIBUTING.md) — apps must go through the SDK, every string needs Chinese and English, never commit keys.
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) — the community standard we expect.
- [SECURITY.md](SECURITY.md) — how to report issues and what the sandbox does and does not guarantee.
- [CHANGELOG.md](CHANGELOG.md) — what changed in each release.
- [docs/releasing.md](docs/releasing.md) — tagging, artifacts and store-key rotation.

## License

MIT — see [LICENSE](LICENSE). Third-party notices are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
