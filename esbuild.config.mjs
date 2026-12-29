import { cpSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import * as esbuild from 'esbuild';

const args = new Set(process.argv.slice(2));
const buildTests = args.has('--tests');
const makeZip = args.has('--zip');

const outDir = 'dist/extension';

if (buildTests) {
  rmSync('dist-test', { recursive: true, force: true });
  mkdirSync('dist-test', { recursive: true });
  await esbuild.build({
    entryPoints: ['tests/matcher-and-fixtures.test.ts'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    outfile: 'dist-test/matcher-and-fixtures.test.mjs',
    external: ['jsdom', 'node:*'],
    sourcemap: true,
  });
  console.log('Built dist-test/matcher-and-fixtures.test.mjs');
  process.exit(0);
}

rmSync('dist', { recursive: true, force: true });
mkdirSync(join(outDir, 'icons'), { recursive: true });

await Promise.all([
  esbuild.build({
    entryPoints: ['src/extension/content.ts'],
    bundle: true,
    minify: true,
    format: 'iife',
    target: 'es2022',
    outfile: join(outDir, 'content.js'),
  }),
  esbuild.build({
    entryPoints: ['src/extension/popup.ts'],
    bundle: true,
    minify: true,
    format: 'iife',
    target: 'es2022',
    outfile: join(outDir, 'popup.js'),
  }),
  esbuild.build({
    entryPoints: ['src/extension/options.ts'],
    bundle: true,
    minify: true,
    format: 'iife',
    target: 'es2022',
    outfile: join(outDir, 'options.js'),
  }),
  // Self-contained Chrome-Sync-safe lite bookmarklet core for Chrome on Android
  esbuild.build({
    entryPoints: ['src/mobile/lite-bookmarklet-entry.ts'],
    bundle: true,
    minify: true,
    legalComments: 'none',
    format: 'iife',
    target: 'es2022',
    outfile: join(outDir, 'bookmarklet-lite.js'),
  }),
  // Self-contained full pure-core entry (optional local/non-sync desktop bookmarklet)
  esbuild.build({
    entryPoints: ['src/mobile/bookmarklet-entry.ts'],
    bundle: true,
    minify: true,
    legalComments: 'none',
    format: 'iife',
    target: 'es2022',
    outfile: join(outDir, 'bookmarklet-core.js'),
  }),
  // Standalone pure-core check for mobile budget
  esbuild.build({
    entryPoints: ['src/core/runner.ts'],
    bundle: true,
    minify: true,
    format: 'iife',
    globalName: 'GFormCore',
    target: 'es2022',
    outfile: 'dist/core-only.min.js',
  }),
]);

// Copy static extension files
const staticFiles = [
  'manifest.json',
  'popup.html',
  'popup.css',
  'options.html',
  'options.css',
];
for (const file of staticFiles) {
  cpSync(join('src/extension', file), join(outDir, file));
}
cpSync('src/extension/icons', join(outDir, 'icons'), { recursive: true });

const coreBuf = readFileSync('dist/core-only.min.js');
const coreSize = coreBuf.length;
const coreGzip = gzipSync(coreBuf).length;
const contentSize = statSync(join(outDir, 'content.js')).size;
console.log(
  `Build complete:\n` +
    `  core-only.min.js    : ${(coreSize / 1024).toFixed(2)} KB raw (${(coreGzip / 1024).toFixed(2)} KB gzipped)\n` +
    `  bookmarklet-lite.js : ${(statSync(join(outDir, 'bookmarklet-lite.js')).size / 1024).toFixed(2)} KB raw\n` +
    `  bookmarklet-core.js : ${(statSync(join(outDir, 'bookmarklet-core.js')).size / 1024).toFixed(2)} KB raw\n` +
    `  content.js          : ${(contentSize / 1024).toFixed(2)} KB raw\n` +
    `  popup.js            : ${(statSync(join(outDir, 'popup.js')).size / 1024).toFixed(2)} KB raw\n` +
    `  options.js          : ${(statSync(join(outDir, 'options.js')).size / 1024).toFixed(2)} KB raw`
);

if (makeZip) {
  const manifest = JSON.parse(readFileSync(join(outDir, 'manifest.json'), 'utf8'));
  const zipPath = join('dist', `gform-autofill-v${manifest.version}.zip`);
  // Use PowerShell Compress-Archive on Windows, zip elsewhere
  if (process.platform === 'win32') {
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `Compress-Archive -Path '${outDir}\\*' -DestinationPath '${zipPath}' -Force`,
      ],
      { stdio: 'inherit' }
    );
  } else {
    execFileSync('zip', ['-r', `../gform-autofill-v${manifest.version}.zip`, '.'], {
      cwd: outDir,
      stdio: 'inherit',
    });
  }
  console.log(`Packaged ${zipPath}`);
}
