// Keep the shared backup bucket private. Only issue GET URLs for large,
// binary assets listed in an installed version's build manifest.
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { S3_ENDPOINT, S3_BUCKET } from './config.js';
import { storageEnabled, downloadUrl, hasObject, putFile, ensureLocal } from './storage.js';
import { MIME } from './mime.js';

const isR2 = /^https:\/\/[\w.-]+\.r2\.cloudflarestorage\.com\/?$/.test(S3_ENDPOINT);
const enabled = process.env.DIRECT_GAME_ASSETS ?? (isR2 ? '1' : '0');
export const assetRoot = enabled === '1' && storageEnabled()
  ? `${S3_ENDPOINT.replace(/\/+$/, '')}/${S3_BUCKET}/packages/` : '';
const mediaEnabled = process.env.DIRECT_STORE_MEDIA ?? enabled;
export const mediaRoot = mediaEnabled === '1' && storageEnabled()
  ? `${S3_ENDPOINT.replace(/\/+$/, '')}/${S3_BUCKET}/media/` : '';
const extensions = new Set([
  '.bin', '.data', '.pck', '.pak', '.bundle', '.unityweb', '.wasm', '.glb', '.zip',
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.woff', '.woff2', '.ttf',
  '.mp3', '.ogg', '.wav', '.m4a', '.mp4', '.webm',
]);
const checks = new Map();

// A one-byte request tests the actual signed URL, Range support and CORS
// for opaque game frames. Share probes and retry pending backups shortly.
async function probe(key, size, type, localMedia) {
  const url = downloadUrl(key);
  const response = await fetch(url, {
    headers: { Origin: 'null', Range: 'bytes=0-0' },
    signal: AbortSignal.timeout(2500), redirect: 'error',
  });
  await response.body?.cancel();
  const h = response.headers;
  const range = /^bytes 0-0\/(\d+)$/.exec(h.get('content-range'));
  if (response.status !== 206 || !range || (size != null && Number(range[1]) !== size) ||
      h.get('access-control-allow-origin') !== '*') return null;
  const actual = h.get('content-type')?.split(';')[0];
  if (actual === type) return url;
  // Older uploads can exist only in R2 after a redeploy. The startup
  // backfill can't see those files. Repair the type once on first access.
  if (localMedia && (!actual || actual.endsWith('/octet-stream'))) {
    const restored = await ensureLocal(localMedia, key);
    if (restored && fs.statSync(localMedia).size === Number(range[1])) {
      await putFile(localMedia, key, type);
      return probe(key, Number(range[1]), type);
    }
  }
  return null;
}

export async function assetUrl(build, name) {
  if (!assetRoot || !build || build.entry === name) return null;
  const ext = path.extname(name).toLowerCase();
  if (!extensions.has(ext) || !/^[a-zA-Z0-9._ /-]+$/.test(name) ||
      name.split('/').some(s => !s || s === '.' || s === '..')) return null;
  const file = build.files.find(f => f.path === name);
  if (!file || file.size < 1024 ** 2) return null;
  return checkedUrl(`packages/${build.packagePath}/${name}`, file.size, MIME[ext] ?? 'application/octet-stream');
}

function checkedUrl(key, size, type, localMedia) {
  const cached = checks.get(key);
  if (cached && cached.until > Date.now()) return cached.result;
  if (checks.size >= 4096) checks.delete(checks.keys().next().value);
  const check = { until: Date.now() + 300000 };
  check.result = probe(key, size, type, localMedia)
    .catch(() => null).then(url => {
      if (!url) check.until = Date.now() + 30000;
      return url;
    });
  checks.set(key, check);
  return check.result;
}

// Shipped art can change at a stable path across releases. Content-address
// its R2 copy so an older deployment can't replace the current version.
const bundled = new Map();
async function prepareBundled(file, ext) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  const key = `media/_bundled/${hash.digest('hex')}${ext}`;
  if (!await hasObject(key)) await putFile(file, key);
  return key;
}

export async function mediaUrl(urlPath, file) {
  if (!mediaRoot) return null;
  const ext = path.extname(file).toLowerCase();
  if (!['.png', '.jpg', '.jpeg', '.webp', '.svg', '.mp4', '.webm'].includes(ext)) return null;
  const size = fs.statSync(file, { throwIfNoEntry: false })?.size;
  if (urlPath.startsWith('/user-media/')) {
    // The router has already matched this exact URL against the game's media.
    return checkedUrl(`media/${urlPath.slice('/user-media/'.length)}`, size, MIME[ext], file);
  }
  if (!size || !/^\/(?:media\/[\w-]+|premiere)\/[\w.-]+$/.test(urlPath)) return null;
  if (!bundled.has(file)) {
    const job = prepareBundled(file, ext).catch(err => {
      console.warn('Store media mirror failed', err.message);
      bundled.delete(file);
      return null;
    });
    bundled.set(file, job);
  }
  // Let the first visitor use the local file if mirroring takes a while.
  let timer;
  const key = await Promise.race([bundled.get(file), new Promise(resolve => {
    timer = setTimeout(() => resolve(null), 800);
  })]);
  clearTimeout(timer);
  return key ? checkedUrl(key, size, MIME[ext]) : null;
}
