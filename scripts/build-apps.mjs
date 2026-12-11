import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { access, cp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appsDir = path.join(root, 'src/apps');
const outDir = path.join(root, 'public/images');
const FILES = ['manifest.json', 'main.js', 'style.css', 'icon.svg'];

await rm(outDir, { recursive: true, force: true });

const entries = await readdir(appsDir, { withFileTypes: true });
const ids = entries.filter((e) => e.isDirectory()).map((e) => e.name).sort();
const images = [];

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

await writeFile(path.join(outDir, 'index.json'), JSON.stringify({ images }, null, 2) + '\n');
console.log(`built ${images.length} images: ${ids.join(', ')}`);
