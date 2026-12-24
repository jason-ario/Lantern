// Isolated staging tests with a fake object store. No credentials or network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-uploads-'));
Object.assign(process.env, {
  DATA_DIR: tmp, DIRECT_PACKAGE_UPLOADS: '1', S3_ENDPOINT: 'https://objects.invalid',
  S3_BUCKET: 'test', S3_ACCESS_KEY_ID: 'local', S3_SECRET_ACCESS_KEY: 'test-only',
});
const { startUpload, appendPart, inspectUpload, readyUpload, installUpload } = await import('../server/uploads.js');
const { hashDir } = await import('../server/packages.js');
const { putDir } = await import('../server/storage.js');
const user = { id: 'one' };
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const stream = b => Readable.from([b]);
const zip = fs.readFileSync('public/creator/skylark-1.0.0.zip');
const start = b => startUpload(user, { filename: 'build.zip', size: b.length, hashes: [sha(b)] });
const original = globalThis.fetch;
const bucket = new Map();
globalThis.fetch = async (url, { method, body, headers }) => {
  assert.equal(url.origin, 'https://objects.invalid');
  if (method === 'GET') return new Response(bucket.get(url.pathname));
  if (method === 'DELETE') bucket.delete(url.pathname);
  if (method === 'PUT') {
    assert(body instanceof fs.ReadStream);
    const data = Buffer.from(await new Response(body).arrayBuffer());
    assert.equal(headers['x-amz-content-sha256'], sha(data));
    bucket.set(url.pathname, data);
  }
  return new Response(null);
};

try {
  assert.throws(() => startUpload(user, { filename: 'bad.zip', size: 1024 ** 3 + 1 }), /1 GB/);
  const first = Buffer.alloc(8 * 1024 ** 2, 32);
  const last = Buffer.from('<script src="/sdk/v1/platform-sdk.js"></script>');
  const spec = { filename: 'build.html', size: first.length + last.length, hashes: [sha(first), sha(last)] };
  const { uploadId: id } = startUpload(user, spec);
  await assert.rejects(inspectUpload(user, id), /Incomplete/);
  await assert.rejects(appendPart({ id: 'other' }, id, 0, stream(first)), /expired/);
  await assert.rejects(appendPart(user, id, 1, stream(first)), /offset/);
  await assert.rejects(appendPart(user, id, 0, stream(last)), /checksum/);
  await appendPart(user, id, 0, stream(first));
  const resume = startUpload(user, spec);
  assert.equal(resume.uploadId, id);
  assert.equal(resume.offset, first.length);
  assert.equal((await appendPart(user, id, 0, stream(first))).offset, first.length);
  await appendPart(user, id, first.length, stream(last));
  assert((await inspectUpload(user, id)).usesSdk);
  console.log('Passed size, ownership, partial transfer, retry and resume checks');

  const staged = start(zip);
  assert.throws(() => readyUpload(user, id), /expired/);
  const url = new URL(staged.url);
  assert.equal(url.searchParams.get('X-Amz-SignedHeaders'), 'content-length;host');
  assert.match(url.searchParams.get('X-Amz-Signature'), /^[0-9a-f]{64}$/);
  bucket.set(url.pathname, zip);
  await appendPart(user, staged.uploadId, 0);
  assert(!bucket.has(url.pathname));
  const report = await inspectUpload(user, staged.uploadId);
  assert(report.ok && report.usesSdk);
  assert.deepEqual(await inspectUpload(user, staged.uploadId), report);
  const info = installUpload(user, staged.uploadId, 'game', '1.0.0', report.manifest);
  assert.throws(() => readyUpload(user, staged.uploadId), /expired/);
  const dir = path.join(tmp, 'packages/game/1.0.0');
  assert.deepEqual(info, hashDir(dir));
  await putDir(dir, 'packages/game/1.0.0');
  assert.equal(bucket.size, info.files.length);
  console.log('Passed mock object transfer, ZIP inspection, one-time install, hash and streaming backup checks');

  const central = zip.readUInt32LE(zip.length - 6);
  for (const [change, expected] of [
    [b => b.writeUInt32LE(2 ** 31 + 1, central + 24), /2 GB/],
    [b => b.write('../', central + 46), /relative path|invalid|unsafe/i],
    [b => { b[central + 16] ^= 1; }, /Damaged/],
  ]) {
    const bad = Buffer.from(zip);
    change(bad);
    const { uploadId } = start(bad);
    await appendPart(user, uploadId, 0, stream(bad));
    await assert.rejects(inspectUpload(user, uploadId), expected);
    assert.throws(() => readyUpload(user, uploadId));
  }
  console.log('Passed expansion, unsafe path and ZIP corruption checks');
} finally {
  globalThis.fetch = original;
  fs.rmSync(tmp, { recursive: true, force: true });
}
