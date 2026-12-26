import { execFileSync } from 'child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stageDir = path.join(root, 'desktop-stage');
const serverDir = path.join(stageDir, 'server');
const nodeDir = path.join(stageDir, 'node');

console.log('Preparing desktop server payload in', stageDir);
rmSync(stageDir, { recursive: true, force: true });
mkdirSync(serverDir, { recursive: true });
mkdirSync(nodeDir, { recursive: true });

for (const dir of ['dist', 'views', 'public']) {
  const source = path.join(root, dir);
  if (!existsSync(source)) {
    throw new Error(`Missing ${dir}. Run "npm run build" first.`);
  }
  cpSync(source, path.join(serverDir, dir), { recursive: true });
}

// The staged server does not need dev dependencies or the patch-package hook.
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
if (pkg.scripts) {
  delete pkg.scripts.postinstall;
}
writeFileSync(
  path.join(serverDir, 'package.json'),
  JSON.stringify(pkg, null, 2) + '\n',
);
copyFileSync(
  path.join(root, 'package-lock.json'),
  path.join(serverDir, 'package-lock.json'),
);

console.log('Installing production dependencies for the desktop server');
const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
execFileSync(
  npmCommand,
  ['ci', '--omit=dev', '--no-audit', '--no-fund'],
  {
    cwd: serverDir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  },
);

// electron-builder skips a top-level node_modules folder in extraResources.
// Keep dependencies in a sibling folder and map them back to
// resources/server/node_modules in desktop/package.json.
const depsDir = path.join(stageDir, 'deps');
rmSync(depsDir, { recursive: true, force: true });
renameSync(path.join(serverDir, 'node_modules'), depsDir);

// Keep the patched background-removal package used by the web build.
const patchedFrom = path.join(
  root,
  'node_modules',
  '@imgly',
  'background-removal',
);
const patchedTo = path.join(depsDir, '@imgly', 'background-removal');
if (existsSync(patchedFrom)) {
  rmSync(patchedTo, { recursive: true, force: true });
  cpSync(patchedFrom, patchedTo, { recursive: true });
}

// Bundle the Node runtime so the server runs with the same ABI as the
// production install (native modules like better-sqlite3 and sharp).
const nodeBinary = process.execPath;
const nodeTarget = path.join(
  nodeDir,
  process.platform === 'win32' ? 'node.exe' : 'node',
);
copyFileSync(nodeBinary, nodeTarget);
console.log('Bundled Node runtime:', nodeBinary);
console.log('Desktop server payload ready.');
