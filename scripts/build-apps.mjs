import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import { access, cp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appsDir = path.join(root, 'src/apps');
/** Sources kept for reuse (models, tools) but not shipped as an app. */
const EXCLUDED_APPS = new Set(['agent']);
const outDir = path.join(root, 'public/images');
const FILES = ['manifest.json', 'main.js', 'style.css', 'icon.svg'];

await rm(outDir, { recursive: true, force: true });

const entries = await readdir(appsDir, { withFileTypes: true });
const ids = entries
  .filter((e) => e.isDirectory() && !EXCLUDED_APPS.has(e.name))
  .map((e) => e.name)
  .sort();
const images = [];
const storeDir = path.join(root, 'store-apps');
const keyPath = path.join(root, 'scripts/.store-key.json');
const storeOut = path.join(root, 'public/store');
const catalog = [];

// Development signing key for the optional store catalog. The private half is
// git-ignored; a real store would sign with a key held offline.
let signingKey = null;
let publicJwk = null;
// True when this checkout has no key yet (CI, fresh clone): the build makes an
// ephemeral pair and re-pins it in the same run, so the deployed catalog and
// the bundled client always agree.
let generatedKey = false;
try {
  const stored = JSON.parse(await readFile(keyPath, 'utf8'));
  signingKey = createPrivateKey(stored.private);
  publicJwk = createPublicKey(stored.public).export({ format: 'jwk' });
} catch {
  const pair = generateKeyPairSync('ed25519');
  const stored = {
    private: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }),
    public: pair.publicKey.export({ type: 'spki', format: 'pem' }),
  };
  await writeFile(keyPath, JSON.stringify(stored, null, 2) + '\n');
  signingKey = pair.privateKey;
  publicJwk = pair.publicKey.export({ format: 'jwk' });
  generatedKey = true;
}

// Pin the public key in the client: a catalog signed by another key is rejected
// even if it carries a matching signature.
const pinnedPath = path.join(root, 'src/shared/store-public-key.json');
try {
  const pinned = JSON.parse(await readFile(pinnedPath, 'utf8'));
  if (pinned.x !== publicJwk.x) {
    if (!generatedKey) throw new Error('pinned store key does not match the signing key');
    // Fresh checkout: re-pin to the ephemeral key generated above.
    await writeFile(pinnedPath, JSON.stringify({ kty: publicJwk.kty, crv: publicJwk.crv, x: publicJwk.x }, null, 2) + '\n');
  }
} catch (err) {
  if (err instanceof SyntaxError || err?.code === 'ENOENT') {
    await writeFile(pinnedPath, JSON.stringify({ kty: publicJwk.kty, crv: publicJwk.crv, x: publicJwk.x }, null, 2) + '\n');
  } else {
    throw err;
  }
}

for (const id of ids) {
  const src = path.join(appsDir, id);
  const out = path.join(outDir, id);

  const manifest = JSON.parse(await readFile(path.join(src, 'manifest.json'), 'utf8'));
  if (manifest.id !== id) throw new Error(`${id}: manifest.id must equal the directory name`);

  await build({
    root,
    configFile: false,
    logLevel: 'warn',
    publicDir: false,
    plugins: [react()],
    // Library mode does not replace this, and React reads it at runtime.
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    resolve: { alias: { '@js-anything/sdk': path.join(root, 'src/sdk/index.ts') } },
    build: {
      outDir: out,
      emptyOutDir: true,
      lib: {
        entry: path.join(src, 'main.tsx'),
        formats: ['es'],
        fileName: () => 'main.js',
        cssFileName: 'style',
      },
      // A container cannot fetch extra chunks, so everything must be one file.
      rolldownOptions: { output: { codeSplitting: false } },
    },
  });

  await cp(path.join(src, 'manifest.json'), path.join(out, 'manifest.json'));
  await cp(path.join(src, 'icon.svg'), path.join(out, 'icon.svg'));
  try {
    await access(path.join(out, 'style.css'));
  } catch {
    await writeFile(path.join(out, 'style.css'), '');
  }

  const hash = createHash('sha256');
  for (const file of FILES) hash.update(await readFile(path.join(out, file)));
  images.push({ id, hash: hash.digest('hex').slice(0, 16) });
}

// Optional apps offered by the App Store: built the same way, but not installed by default.
await rm(storeOut, { recursive: true, force: true });
let storeIds = [];
try {
  storeIds = (await readdir(storeDir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort();
} catch {
  storeIds = [];
}
for (const id of storeIds) {
  const src = path.join(storeDir, id);
  const out = path.join(storeOut, id);
  const manifest = JSON.parse(await readFile(path.join(src, 'manifest.json'), 'utf8'));
  if (manifest.id !== id) throw new Error(`${id}: manifest.id must equal the directory name`);

  await build({
    root,
    configFile: false,
    logLevel: 'warn',
    publicDir: false,
    plugins: [react()],
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    resolve: { alias: { '@js-anything/sdk': path.join(root, 'src/sdk/index.ts') } },
    build: {
      outDir: out,
      emptyOutDir: true,
      lib: {
        entry: path.join(src, 'main.tsx'),
        formats: ['es'],
        fileName: () => 'main.js',
        cssFileName: 'style',
      },
      rolldownOptions: { output: { codeSplitting: false } },
    },
  });

  await cp(path.join(src, 'manifest.json'), path.join(out, 'manifest.json'));
  await cp(path.join(src, 'icon.svg'), path.join(out, 'icon.svg'));
  try {
    await access(path.join(out, 'style.css'));
  } catch {
    await writeFile(path.join(out, 'style.css'), '');
  }

  const extra = JSON.parse(await readFile(path.join(src, 'store.json'), 'utf8'));
  const mainHash = createHash('sha256').update(await readFile(path.join(out, 'main.js'))).digest('hex');
  const signature = sign(null, Buffer.from(`${id}:${mainHash}`), signingKey).toString('base64');
  catalog.push({
    mainHash,
    signature,
    id,
    name: manifest.name,
    nameEn: manifest.nameEn ?? manifest.name,
    version: manifest.version,
    description: extra.description ?? '',
    descriptionEn: extra.descriptionEn ?? extra.description ?? '',
  });
}
await writeFile(
  path.join(storeOut, 'index.json'),
  JSON.stringify({ publicKey: publicJwk, apps: catalog }, null, 2) + '\n',
);

await writeFile(path.join(outDir, 'index.json'), JSON.stringify({ images }, null, 2) + '\n');
console.log(`built ${images.length} images: ${ids.join(', ')}`);
