# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project aims to follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Browser: sanitized HTML rendering (headings, lists, quotes, tables, code, inline links, local images) with in-page find.
- Notifications: per-entry read state, mark-all-read, unread badge that survives reloads.
- Terminal: `which`/`type`, `curl jsa://…` for local files, prompt that follows output in a scrolling stream.
- Files: ZIP compress/extract, remembered columns and view settings.
- Text editor: word-wrap toggle, UTF-8 byte size, remembered dialog directory.
- Window manager: tile and cascade; desktop icon visibility toggle.
- Settings: navigation search; simulated machine information instead of host APIs.
- Reminders: due chime and correct per-user scheduler files.
- App Store: update button when a catalog version is newer.

### Changed

- Display name is now **JSA OS** (internal `jsa://` scheme and storage keys are unchanged).
- README rewritten in English around the architecture and the learning goals.
- Screenshots re-encoded (230 MB → 66 MB) and documentation counts refreshed.

### Fixed

- Sub-users: reminders, timers, alarms, automations and snoozed notifications now read the current user's home.
- Browser: `jsa://home/...` paths without a leading slash no longer fail.
- Terminal: long output no longer leaves the prompt pinned to the window bottom.

## [0.1.0] — 2026-12-13

First tagged snapshot of the simulated system.

### Added

- Kernel: process table, syscall dispatch, permissions, per-user home mapping, scheduler with an 8 ms quantum, memory quotas, event bus, settings.
- Storage: 64 MiB block device on IndexedDB, write-back block cache, JSFS with `fsck`, transactional flush.
- Devices: clock, input, audio, display metadata, TTY with a character framebuffer.
- Shell: window manager with virtual desktops, Dock, menu bar, Launchpad, Spotlight, lock screen, notifications, clipboard history, file dialogs, inspector.
- Apps: 30 built-in bundles covering files, terminal, browser, text editing, mail, calendar, reminders, notes, music, photos, paint, calculator, games, settings and utilities.
- Store: signed catalog with SHA-256 + Ed25519 verification and a permission dialog on install.
- Internationalization: Chinese and English for every referenced UI string.
- Quality: 242 unit tests, a theme audit, a CDP smoke test and screenshot evidence per change.
