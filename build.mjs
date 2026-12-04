// Builds the self-contained dist/ folder: `node dist/server.mjs` needs nothing else.
import { spawn } from 'node:child_process';
import { copyFile, cp, mkdir, readdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = dirname(fileURLToPath(import.meta.url));
const dist = join(root, 'dist');
const watch = process.argv.includes('--watch');
const tests = process.argv.includes('--tests');

/** @type {import('esbuild').BuildOptions} */
const node = {
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  logLevel: 'warning',
  // CommonJS dependencies (ws) still need require() inside the ESM bundle.
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
};

const client = {
  entryPoints: [join(root, 'src/client/main.ts')],
  outfile: join(dist, 'client/main.js'),
  bundle: true,
  platform: 'browser',
  format: 'esm',
  target: 'es2022',
  minify: !watch,
  sourcemap: watch,
  logLevel: 'warning',
};

const server = { ...node, entryPoints: [join(root, 'src/server/main.ts')], outfile: join(dist, 'server.mjs') };

async function assets() {
  await mkdir(join(dist, 'client/fonts'), { recursive: true });
  for (const file of ['index.html', 'style.css']) await copyFile(join(root, 'src/client', file), join(dist, 'client', file));
  for (const file of ['icon.svg', 'favicon.ico', 'apple-touch-icon.png', 'logo.svg', 'logo-wide.svg']) await copyFile(join(root, 'assets', file), join(dist, 'client', file));
  await copyFile(join(root, 'assets/models.bin'), join(dist, 'client/models.bin'));
  await cp(join(root, 'assets/audio'), join(dist, 'client/audio'), { recursive: true });
  // Attribution has to travel with the game: the join screen and the menu link to it.
  await copyFile(join(root, 'CREDITS.md'), join(dist, 'client/credits.txt'));
  // Makes dist/ portable on its own; config/balance.json still wins when present.
  await copyFile(join(root, 'config/balance.json'), join(dist, 'balance.json'));
  const fonts = {
    '@fontsource/lilita-one': ['lilita-one-latin-400-normal.woff2', 'lilita-one-latin-ext-400-normal.woff2'],
    '@fontsource-variable/nunito': ['nunito-latin-wght-normal.woff2', 'nunito-latin-ext-wght-normal.woff2'],
  };
  for (const [name, files] of Object.entries(fonts)) {
    for (const file of files) await copyFile(join(root, 'node_modules', name, 'files', file), join(dist, 'client/fonts', file));
  }
}

if (tests) {
  await rm(join(dist, 'tests'), { recursive: true, force: true });
  const files = (await readdir(join(root, 'tests'))).filter((f) => f.endsWith('.test.ts'));
  await esbuild.build({
    ...node,
    entryPoints: files.map((f) => join(root, 'tests', f)),
    outdir: join(dist, 'tests'),
    outExtension: { '.js': '.mjs' },
  });
} else if (watch) {
  await assets();
  const restart = (() => {
    let child;
    return () => {
      child?.kill();
      child = spawn(process.execPath, [join(dist, 'server.mjs'), '--no-open', '--no-firewall'], { stdio: 'inherit' });
    };
  })();
  const contexts = [
    await esbuild.context({ ...client, plugins: [{ name: 'assets', setup: (b) => b.onEnd(assets) }] }),
    await esbuild.context({ ...server, plugins: [{ name: 'restart', setup: (b) => b.onEnd((r) => r.errors.length || restart()) }] }),
  ];
  await Promise.all(contexts.map((c) => c.watch()));
} else {
  await rm(dist, { recursive: true, force: true });
  await Promise.all([esbuild.build(client), esbuild.build(server)]);
  await assets();
}
