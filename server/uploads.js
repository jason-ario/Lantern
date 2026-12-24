// Single web instance. Private staging shares a filesystem with packages so
// publishing a verified build is a rename, even for multi-GB directories.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { crc32 } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import yauzl from 'yauzl';
import { DATA_DIR, BUILTIN_PACKAGES_DIR, PUBLISHED_PACKAGES_DIR } from './config.js';
import { normaliseEntries, describePackage, buildInfo } from './packages.js';
import { directUploads, chunkUrl, readChunk, deleteChunk } from './storage.js';

const MiB = 1024 ** 2;
const MAX = 1024 * MiB;
const PART = 8 * MiB;
const root = path.join(DATA_DIR, 'staging');
const busy = new Set();
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const directory = user => path.join(root, hash(user.id));
const key = u => `staging/${u.id}/${u.offset}`;
const partSize = u => Math.min(PART, u.size - u.offset);

// Account for concurrent writes that have passed the free-space check but
// haven't reached the filesystem yet. Release reservations on failure too.
const reservations = new Map();
function checkSpace(bytes, dir) {
  const { bavail, bsize } = fs.statfsSync(root);
  const held = [...reservations.values()].reduce((sum, n) => sum + n, 0);
  if (bavail * bsize < bytes + held + 128 * MiB) throw new Error('Insufficient server disk space. Contact support.');
  if (dir) reservations.set(dir, bytes);
}

function save(dir, u) {
  fs.writeFileSync(path.join(dir, 'state.tmp'), JSON.stringify(u));
  fs.renameSync(path.join(dir, 'state.tmp'), path.join(dir, 'state'));
}
function load(dir, id) {
  const file = path.join(dir, 'state');
  const u = fs.existsSync(file) && JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!u || u.id !== id) throw new Error('Upload expired or replaced. Select the file again.');
  return u;
}
function status(u) {
  return { uploadId: u.id, offset: u.offset, partSize: PART,
    url: directUploads && u.offset < u.size ? chunkUrl(key(u), partSize(u)) : null };
}

export function startUpload(user, { filename, size, hashes }) {
  if (typeof filename !== 'string' || filename.length > 255 || !/\.(zip|html?)$/i.test(filename)) throw new Error('Choose a ZIP or HTML file');
  if (!Number.isSafeInteger(size) || size <= 0 || size > MAX) throw new Error('Choose a nonempty file up to 1 GB');
  if (!Array.isArray(hashes) || hashes.length !== Math.ceil(size / PART) || !hashes.every(h => typeof h === 'string' && /^[a-f0-9]{64}$/.test(h))) throw new Error('Invalid part checksums');
  const dir = directory(user);
  if (busy.has(dir)) throw new Error('Upload in progress. Try again shortly.');
  const state = path.join(dir, 'state');
  if (fs.existsSync(state)) {
    const u = JSON.parse(fs.readFileSync(state, 'utf8'));
    if (u.filename === filename && u.size === size && u.hashes.every((h, i) => h === hashes[i])) {
      save(dir, u);
      return status(u);
    }
  }
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  checkSpace(size);
  const u = { id: crypto.randomUUID(), filename, size, hashes, offset: 0 };
  save(dir, u);
  return status(u);
}

async function exclusive(user, id, work) {
  const dir = directory(user);
  if (busy.has(dir)) throw new Error('Upload in progress. Try again shortly.');
  busy.add(dir);
  try { return await work(dir, load(dir, id)); }
  finally { reservations.delete(dir); busy.delete(dir); }
}

export function appendPart(user, id, offset, req) {
  return exclusive(user, id, async (dir, u) => {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset % PART) throw new Error('Unexpected part offset');
    if (offset < u.offset) return status(u); // lost acknowledgement
    if (offset !== u.offset || offset >= u.size) throw new Error('Unexpected part offset');
    const length = partSize(u);
    checkSpace(length, dir);
    const remote = !req;
    if (remote && !directUploads) throw new Error('Direct uploads disabled');
    const input = remote ? await readChunk(key(u)) : req;
    const digest = crypto.createHash('sha256');
    let written = 0;
    const out = fs.createWriteStream(path.join(dir, 'source'), { flags: offset ? 'r+' : 'w', start: offset });
    await pipeline(input, async function* (chunks) {
      for await (const chunk of chunks) {
        written += chunk.length;
        if (written > length) throw new Error('Part too large');
        digest.update(chunk);
        yield chunk;
      }
    }, out);
    if (written !== length || digest.digest('hex') !== u.hashes[offset / PART]) throw new Error('Part checksum mismatch. Retry this upload.');
    if (remote) deleteChunk(key(u)).catch(err => console.warn(err.message));
    u.offset += length;
    save(dir, u);
    return status(u);
  });
}

async function extract(dir, u) {
  const source = path.join(dir, 'source');
  const build = path.join(dir, 'build');
  fs.rmSync(build, { recursive: true, force: true });
  const archive = /\.zip$/i.test(u.filename) ? await yauzl.openPromise(source, { autoClose: false, strictFileNames: true }) : null;
  try {
    let entries = [];
    let total = 0;
    if (archive) {
      if (archive.entryCount > 2000) throw new Error('Maximum 2,000 files');
      for await (const entry of archive.eachEntry()) {
        if (entry.fileName.endsWith('/')) continue;
        total += entry.uncompressedSize;
        if (total > 2 * MAX) throw new Error('Extracted package exceeds 2 GB');
        if (entry.fileName.length > 1024 || entry.isEncrypted()) throw new Error('Unsupported ZIP entry');
        // Keep only the metadata required to open the stream.
        entry.extraFields = entry.fileComment = entry.extraFieldRaw = null;
        entry.fileCommentRaw = entry.fileNameRaw = entry.comment = null;
        entries.push({ name: entry.fileName, size: entry.uncompressedSize, entry });
      }
      entries = normaliseEntries(entries);
    } else {
      total = u.size;
      entries.push({ name: 'index.html', size: total });
    }
    checkSpace(total, dir);
    const seen = new Set();
    const files = [];
    for (const { name, size, entry } of entries) {
      const lower = name.toLowerCase();
      if (seen.has(lower) || lower.startsWith('manifest.json/') || (lower === 'manifest.json' && name !== lower)) throw new Error('Conflicting path in package');
      seen.add(lower);
      if (name === 'manifest.json' && size > MiB) throw new Error('Manifest exceeds 1 MB');
      const file = path.join(build, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const digest = crypto.createHash('sha256');
      let crc = 0, count = 0, usesSdk = false, tail = '';
      const input = archive ? await archive.openReadStreamPromise(entry) : fs.createReadStream(source);
      await pipeline(input, async function* (chunks) {
        for await (const chunk of chunks) {
          count += chunk.length;
          if (count > size) throw new Error('Invalid expanded size');
          digest.update(chunk);
          if (archive) crc = crc32(chunk, crc);
          if (!usesSdk) {
            const text = tail + chunk.toString('latin1');
            usesSdk = text.includes('platform-sdk.js');
            tail = text.slice(-15);
          }
          yield chunk;
        }
      }, fs.createWriteStream(file, { flags: 'wx' }));
      if (count !== size || (entry && crc !== entry.crc32)) throw new Error(`Damaged file: ${name}`);
      reservations.set(dir, reservations.get(dir) - size);
      files.push({ name, size, usesSdk, sha256: digest.digest('hex'), data: name === 'manifest.json' ? fs.readFileSync(file) : undefined });
    }
    const report = describePackage(files);
    for (const f of files) delete f.data;
    return report;
  } finally { archive?.close(); }
}

export function inspectUpload(user, id) {
  return exclusive(user, id, async (dir, u) => {
    if (u.offset !== u.size) throw new Error('Incomplete upload');
    if (!u.report) {
      try {
        u.report = await extract(dir, u);
        save(dir, u);
        fs.unlinkSync(path.join(dir, 'source'));
      } catch (err) {
        fs.rmSync(dir, { recursive: true, force: true });
        throw err;
      }
    }
    return u.report;
  });
}

export function readyUpload(user, id) {
  const dir = directory(user);
  const { report } = load(dir, id);
  if (busy.has(dir) || !report?.ok) throw new Error('Inspect a valid build before publishing');
  return report;
}

export function installUpload(user, id, gameId, version, manifest) {
  const { entries } = readyUpload(user, id);
  const dir = directory(user);
  const build = path.join(dir, 'build');
  const dest = path.join(PUBLISHED_PACKAGES_DIR, gameId, version);
  if (fs.existsSync(dest) || fs.existsSync(path.join(BUILTIN_PACKAGES_DIR, gameId, version))) throw new Error('Version already exists');
  const data = Buffer.from(JSON.stringify({ ...manifest, id: gameId, version }));
  fs.writeFileSync(path.join(build, 'manifest.json'), data);
  const files = entries.filter(e => e.name !== 'manifest.json').map(({ name, size, sha256 }) => ({ path: name, size, sha256 }));
  files.push({ path: 'manifest.json', size: data.length, sha256: hash(data) });
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.renameSync(build, dest);
  fs.rmSync(dir, { recursive: true, force: true });
  return buildInfo(files);
}

function cleanup() {
  if (!fs.existsSync(root)) return;
  for (const name of fs.readdirSync(root)) {
    const dir = path.join(root, name);
    if (!busy.has(dir) && /^[a-f0-9]{64}$/.test(name) && Date.now() - fs.statSync(dir).mtimeMs > 86400000)
      fs.rmSync(dir, { recursive: true, force: true });
  }
}
function sweep() {
  try { cleanup(); } catch (err) { console.warn('Staging cleanup failed', err.message); }
}
sweep();
setInterval(sweep, 3600000).unref();
