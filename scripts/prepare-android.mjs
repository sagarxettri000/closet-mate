import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

// Copies the on-device background-removal runtime and the isnet_quint8 model
// into the Android assets so the offline app can cut out garment photos
// without any server or internet connection.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assetsRoot = path.join(root, 'android', 'app', 'src', 'main', 'assets', 'app');
const modulesDir = path.join(assetsRoot, 'modules');
const bgDir = path.join(modulesDir, 'background-removal');
const ortDir = path.join(modulesDir, 'onnxruntime-web', 'dist');
const modelsDir = path.join(assetsRoot, 'bg-removal-models');

const imglyDist = path.join(root, 'node_modules', '@imgly', 'background-removal', 'dist');
const dataDist = path.join(root, 'node_modules', '@imgly', 'background-removal-data', 'dist');
const ortDist = path.join(root, 'node_modules', 'onnxruntime-web', 'dist');

for (const dir of [bgDir, ortDir, modelsDir]) {
  rmSync(dir, { recursive: true, force: true });
}
mkdirSync(bgDir, { recursive: true });
mkdirSync(ortDir, { recursive: true });
mkdirSync(modelsDir, { recursive: true });

console.log('Preparing Android background-removal assets');

// The library imports onnxruntime-web by bare specifier. The Android WebView
// has no bundler, so point the imports at the bundled runtime file directly.
const ortBundle = 'ort.all.bundle.min.mjs';
let source = readFileSync(path.join(imglyDist, 'index.mjs'), 'utf8');
source = source
  .replaceAll('import("onnxruntime-web/webgpu")', `import("/modules/onnxruntime-web/dist/${ortBundle}")`)
  .replaceAll('import("onnxruntime-web")', `import("/modules/onnxruntime-web/dist/${ortBundle}")`);
if (source.includes('import("onnxruntime-web')) {
  throw new Error('Unresolved onnxruntime-web import in background-removal module');
}
writeFileSync(path.join(bgDir, 'index.mjs'), source);
copyFileSync(path.join(ortDist, ortBundle), path.join(ortDir, ortBundle));

// The app uses the CPU (WASM) backend in WebView, so only the plain WASM
// runtime and the quantized model are needed. The large unpacked model is
// split into chunks; the library downloads and joins them at runtime.
const keep = [
  '/onnxruntime-web/ort-wasm-simd-threaded.wasm',
  '/onnxruntime-web/ort-wasm-simd-threaded.mjs',
  '/models/isnet_quint8',
];
const allResources = JSON.parse(
  readFileSync(path.join(dataDist, 'resources.json'), 'utf8'),
);
const resources = {};
let totalBytes = 0;
for (const key of keep) {
  const entry = allResources[key];
  if (!entry) {
    throw new Error(`Missing background-removal resource: ${key}`);
  }
  resources[key] = entry;
  for (const chunk of entry.chunks) {
    const from = path.join(dataDist, chunk.name);
    if (!existsSync(from)) {
      throw new Error(`Missing background-removal chunk: ${from}`);
    }
    copyFileSync(from, path.join(modelsDir, chunk.name));
  }
  totalBytes += entry.size;
}
writeFileSync(
  path.join(modelsDir, 'resources.json'),
  JSON.stringify(resources),
);

console.log(
  `Android background-removal assets ready (${(totalBytes / 1048576).toFixed(1)} MB)`,
);
