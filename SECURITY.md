# Security

## Reporting a vulnerability

Open a private security advisory on the repository (Security → Advisories) or email the maintainers. Please include a minimal reproduction: the app id, the syscalls involved, and what the app could reach that it should not.

## Threat model

This project is a **simulation**, not a hardened isolation boundary.

- Apps run in sandboxed iframes (`sandbox="allow-scripts"`, no `allow-same-origin`) and talk to the system over `postMessage`. They cannot touch the shell DOM directly.
- A malicious app is limited by the syscall surface: the file system paths it is granted, the network sandbox and the window API.
- The sandbox is **not** a browser security boundary. A bug in the shell or a syscall handler could let an app affect the desktop; treat a compromised app as able to disturb the simulated system, not the user's real machine.
- The Store verifies packages with SHA-256 and an Ed25519 signature pinned to a public key. A leaked signing key would let an attacker publish installable apps; rotate the key and re-publish the catalog if that happens.
- Never commit API keys. The agent app reads keys from settings at runtime; keys are stored in the system's settings, not in source.

## Supported versions

The `main` branch is the supported version during development. Releases are tagged when a milestone is done.
