// Keep the shared backup bucket private. Only issue GET URLs for large,
// binary assets listed in an installed version's build manifest.
import path from 'node:path';
import { S3_ENDPOINT, S3_BUCKET } from './config.js';
import { storageEnabled, downloadUrl } from './storage.js';
import { MIME } from './mime.js';

const isR2 = /^https:\/\/[\w.-]+\.r2\.cloudflarestorage\.com\/?$/.test(S3_ENDPOINT);
const enabled = process.env.DIRECT_GAME_ASSETS ?? (isR2 ? '1' : '0');
export const assetRoot = enabled === '1' && storageEnabled()
  ? `${S3_ENDPOINT.replace(/\/+$/, '')}/${S3_BUCKET}/packages/` : '';
const extensions = new Set([
  '.bin', '.data', '.pck', '.pak', '.bundle', '.unityweb', '.wasm', '.glb', '.zip',
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.woff', '.woff2', '.ttf',
  '.mp3', '.ogg', '.wav', '.m4a', '.mp4', '.webm',
]);
const checks = new Map();

// A one-byte request tests the actual signed URL, Range support and CORS
// for opaque game frames. Share probes and retry pending backups shortly.
async function probe(key, size, type) {
  const url = downloadUrl(key);
  const response = await fetch(url, {
    headers: { Origin: 'null', Range: 'bytes=0-0' },
    signal: AbortSignal.timeout(2500), redirect: 'error',
  });
  await response.body?.cancel();
  const h = response.headers;
  if (response.status !== 206 || h.get('content-range') !== `bytes 0-0/${size}` ||
      h.get('access-control-allow-origin') !== '*' ||
      h.get('content-type')?.split(';')[0] !== type) return null;
  return url;
}

export async function assetUrl(build, name) {
  if (!assetRoot || !build || build.entry === name) return null;
  const ext = path.extname(name).toLowerCase();
  if (!extensions.has(ext) || !/^[a-zA-Z0-9._ /-]+$/.test(name) ||
      name.split('/').some(s => !s || s === '.' || s === '..')) return null;
  const file = build.files.find(f => f.path === name);
  if (!file || file.size < 1024 ** 2) return null;
  const key = `packages/${build.packagePath}/${name}`;
  const cached = checks.get(key);
  if (cached && cached.until > Date.now()) return cached.result;
  if (checks.size >= 4096) checks.delete(checks.keys().next().value);
  const check = { until: Date.now() + 300000 };
  check.result = probe(key, file.size, MIME[ext] ?? 'application/octet-stream')
    .catch(() => null).then(url => {
      if (!url) check.until = Date.now() + 30000;
      return url;
    });
  checks.set(key, check);
  return check.result;
}
