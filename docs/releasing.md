# Releasing

## Versioning

The project uses semantic versioning. `0.x` releases are development snapshots: the syscall surface and storage format may still change. A change to the on-disk format must include a migration or a documented reset.

## Checklist

1. **Green main.** `npm ci && npm run verify` passes locally; CI is green on `main`.
2. **Changelog.** Move the relevant entries from `Unreleased` into a new version heading in [CHANGELOG.md](../CHANGELOG.md) with today's date.
3. **Version bump.** Update `version` in `package.json` (and `package-lock.json` via `npm version --no-git-tag-version <version>`).
4. **Docs.** Refresh counts in the README (apps, tests) and any screenshots that show changed UI. Screenshots live in `docs/screenshots/` and are referenced from `docs/progress.md`.
5. **Placeholders.** If this is a fresh copy, replace `OWNER/jsa-os` in links and templates, and set the repository description/topics and the social preview on GitHub.
6. **Build.** `npm run build`; smoke-test the produced `dist` with `npm run preview` before tagging.
7. **Tag.**

   ```sh
   git tag -a v<version> -m "JSA OS v<version>"
   git push origin main --tags
   ```

8. **Release notes.** Publish a GitHub release from the tag, using the changelog section as the description. Attach the `dist` artifact if a static build is useful.

## App Store signing

Store apps are verified with SHA-256 and an Ed25519 signature against the public key in `src/shared/store-public-key.json`. The private key lives **outside the repository** (`scripts/.store-key.json`, gitignored; in CI it must come from a secret).

If the key is lost or suspected leaked:

1. Delete `scripts/.store-key.json` and `src/shared/store-public-key.json`.
2. Run `npm run build:apps`: it generates a new Ed25519 pair, writes the private half to the gitignored key file and re-pins the public key in `src/shared/store-public-key.json`. Re-sign every published app in the same pass.
3. Commit the new public key and note the rotation in the changelog. Old clients keep trusting the previous key until they update.

In CI, keep the private key in a secret and materialise `scripts/.store-key.json` before building; without it the build generates an ephemeral key that does not match the committed pin.

## After release

- Close the milestone and open the next one.
- Leave `Unreleased` in the changelog for the next cycle.
