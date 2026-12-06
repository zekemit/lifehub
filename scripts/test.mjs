// npm test: applies migrations to a fresh LOCAL D1 (miniflare/workerd), bundles test/*.test.ts and runs them with node:test.
// Usage: npm test [-- <substring of a test file name>]   (TEST_NAME=<regex> npm test narrows to matching test names)
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';

const filter = process.argv[2] ?? '';
// Worker-side suites live in test/*.test.ts; the PWA's own suites (rendering and pure UI logic) in web/test/*.test.ts(x).
const isSuite = (f, dir = 'test') => /\.test\.tsx?$/.test(f) && `${dir}/${f}`.includes(filter);
const suites = [
  ...readdirSync('test').filter((f) => isSuite(f)).sort().map((f) => ({ name: f.replace(/\.tsx?$/, ''), path: join('test', f) })),
  ...(existsSync('web/test') ? readdirSync('web/test').filter((f) => isSuite(f, 'web/test')).sort().map((f) => ({ name: `web_${f.replace(/\.tsx?$/, '')}`, path: join('web/test', f) })) : []),
];
const files = suites.map((s) => s.name);
if (files.length === 0) {
  console.error(`no test files match "${filter}"`);
  process.exit(1);
}

const state = mkdtempSync(join(tmpdir(), 'hub-test-state-'));
const bundles = mkdtempSync(join(tmpdir(), 'hub-test-bundle-'));
let code = 1;
try {
  const migrate = spawnSync(
    'npx',
    ['wrangler', 'd1', 'migrations', 'apply', 'DB', '--local', '-c', 'test/wrangler.test.toml', '--persist-to', state],
    { stdio: 'inherit', env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' } },
  );
  if (migrate.status !== 0) throw new Error('migration failed');

  await build({
    entryPoints: Object.fromEntries(suites.map((s) => [s.name, s.path])),
    // CommonJS packages bundled into an ES module (react-dom/server) call require() on Node built-ins
    banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
    jsx: 'automatic',
    tsconfig: 'web/tsconfig.json',
    bundle: true,
    platform: 'node',
    format: 'esm',
    outdir: bundles,
    outExtension: { '.js': '.mjs' },
    external: ['wrangler'],
    sourcemap: 'inline',
    logLevel: 'error',
  });

  code = await new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      ['--enable-source-maps', '--test', '--test-concurrency=1', '--test-timeout=180000', ...(process.env.TEST_NAME ? ['--test-name-pattern', process.env.TEST_NAME] : []), ...files.map((f) => join(bundles, `${f}.mjs`))],
      { stdio: 'inherit', env: { ...process.env, STATE_DIR: join(state, 'v3'), PROJECT_ROOT: process.cwd() } },
    );
    child.on('exit', (c) => resolve(c ?? 1));
  });
} catch (err) {
  console.error(err);
} finally {
  rmSync(state, { recursive: true, force: true });
  rmSync(bundles, { recursive: true, force: true });
}
process.exit(code);
