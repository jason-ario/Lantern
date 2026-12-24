// Local R2 stand-in plus the real game server and Chromium. No cloud credentials.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { chromium } from 'playwright';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-assets-'));
const files = new Map();
const gets = [];
const bucket = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const key = decodeURIComponent(url.pathname);
  if (req.method === 'PUT') {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    files.set(key, { data: Buffer.concat(chunks), type: req.headers['content-type'] });
    res.end();
    return;
  }
  const file = files.get(key);
  if (!file || key.endsWith('/pending.bin')) { res.writeHead(404); res.end(); return; }
  if (req.method === 'HEAD') {
    res.writeHead(200, { 'Content-Type': file.type, 'Content-Length': file.data.length });
    res.end(); return;
  }
  gets.push({ key, url, range: req.headers.range });
  res.setHeader('Content-Type', file.type);
  if (!key.endsWith('/blocked.bin')) res.setHeader('Access-Control-Allow-Origin', '*');
  const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? '');
  if (!range) { res.end(file.data); return; }
  const [, start, end] = range.map(Number);
  res.writeHead(206, { 'Content-Range': `bytes ${start}-${end}/${file.data.length}` });
  res.end(file.data.subarray(start, end + 1));
});
bucket.listen(0, '127.0.0.1');
await once(bucket, 'listening');
const endpoint = 'http://127.0.0.1:' + bucket.address().port;
const base = 'http://127.0.0.1:5397';
const server = spawn(process.execPath, ['server/index.js'], {
  env: { PATH: process.env.PATH, DATA_DIR: path.join(tmp, 'data'), VIBE_BIND: '127.0.0.1', PORT: '5397',
    S3_ENDPOINT: endpoint, S3_ACCESS_KEY_ID: 'local', S3_SECRET_ACCESS_KEY: 'local-test',
    S3_BUCKET: 'private', DIRECT_GAME_ASSETS: '1' },
  stdio: ['ignore', 'ignore', 'inherit'],
});
let browser;
try {
  const src = path.join(tmp, 'src');
  fs.mkdirSync(src);
  fs.writeFileSync(path.join(src, 'manifest.json'), JSON.stringify({ name: 'Asset Test', version: '1.0.0', entry: 'index.html', sdk: '1' }));
  fs.writeFileSync(path.join(src, 'index.html'), `<body><script>
    fetch('large file.data', {headers:{Range:'bytes=4-15'}}).then(async r=>{
      document.body.textContent = r.status + '/' + (await r.arrayBuffer()).byteLength;
    }).catch(e=>document.body.textContent=e.message)
  </script>`);
  for (const name of ['large file.data', 'blocked.bin', 'pending.bin', 'code.js', 'engine.wasm', 'small.bin'])
    fs.writeFileSync(path.join(src, name), Buffer.alloc(name === 'small.bin' ? 16 : 1024 ** 2, 42));
  const zip = path.join(tmp, 'game.zip');
  execFileSync(process.execPath, ['scripts/pack.mjs', src, zip]);
  browser = await chromium.launch();
  const page = await browser.newPage();
  page.on('console', m => { if (m.type() === 'error') console.error(m.text()); });
  const wait = () => new Promise(resolve => setTimeout(resolve, 100));
  for (let i = 0; i < 50 && !(await fetch(base + '/healthz').catch(() => null)); i++) await wait();
  assert.equal(server.exitCode, null);
  async function post(route, data) {
    const response = await page.request.post(base + route, { data, headers: { 'X-Vibe-Client': 'platform' } });
    assert(response.ok(), await response.text());
  }
  await post('/api/auth/signup', { email: 'assets@example.com', password: 'testpassword', displayName: 'Local' });
  const image = 'data:image/jpeg;base64,' + fs.readFileSync('public/premiere/1.jpg').toString('base64');
  await post('/api/publish', { cover: image, screenshots: [image], title: 'Asset Test', priceCents: 0, package: { filename: 'game.zip', dataBase64: fs.readFileSync(zip).toString('base64') } });
  const prefix = '/private/packages/asset-test/1.0.0/';
  for (let i = 0; i < 50 && !files.has(prefix + 'small.bin'); i++) await wait();
  assert.equal(files.get(prefix + 'engine.wasm')?.type, 'application/wasm');
  const game = base + '/games/asset-test/1.0.0/';
  const get = name => fetch(game + name, { redirect: 'manual' });
  for (const name of ['small.bin', 'index.html', 'code.js', 'blocked.bin', 'pending.bin']) {
    const r = await get(name);
    assert.equal(r.status, 200, name);
    await r.body.cancel();
  }
  assert(!gets.some(x => /small.bin|index.html|code.js/.test(x.key)));
  const redirect = await get('engine.wasm');
  assert.equal(redirect.status, 307);
  const location = new URL(redirect.headers.get('location'));
  assert.equal(location.origin, endpoint);
  assert.equal(location.pathname, prefix + 'engine.wasm');
  assert.equal(location.searchParams.get('X-Amz-SignedHeaders'), 'host');
  assert.equal(location.searchParams.get('X-Amz-Expires'), '3600');
  assert.match(location.searchParams.get('X-Amz-Signature'), /^[0-9a-f]{64}$/);
  console.log('Passed asset selection, signed URL, MIME and fallback checks');
  await page.goto(game + 'index.html');
  await page.getByText('206/12').waitFor({ timeout: 5000 });
  assert.deepEqual(gets.filter(x => x.key.endsWith('.data')).map(x => x.range), ['bytes=0-0', 'bytes=4-15']);
  await page.goto(base + '/library');
  const result = await page.evaluate(async url => {
    const r = await fetch(url, { credentials: 'omit' });
    return [r.redirected, (await r.arrayBuffer()).byteLength];
  }, game + 'large%20file.data');
  assert.deepEqual(result, [true, 1024 ** 2]);
  assert.equal(gets.filter(x => x.key.endsWith('.data') && x.range === 'bytes=0-0').length, 1);
  console.log('Passed sandboxed Range delivery, shared probe and platform download checks');
  const upload = await page.request.put(base + '/api/creator/games/asset-test/trailer', {
    headers: { 'X-Vibe-Client': 'platform', 'Content-Type': 'video/mp4' },
    data: fs.readFileSync('public/premiere/trailer.mp4'),
  });
  assert(upload.ok(), await upload.text());
  const { trailer } = await upload.json();
  const cover = '/user-media/asset-test/cover.jpg';
  const shot = '/user-media/asset-test/shot1.jpg';
  // Simulate a legacy screenshot restored from a bucket on an empty disk.
  const legacy = '/private/media/asset-test/shot1.jpg';
  files.get(legacy).type = 'application/octet-stream';
  fs.unlinkSync(path.join(tmp, 'data/media/asset-test/shot1.jpg'));
  for (const [file, type] of [[cover, 'image/jpeg'], [shot, 'image/jpeg'], [trailer, 'video/mp4'],
    ['/premiere/trailer.mp4', 'video/mp4'], ['/premiere/art.jpg', 'image/jpeg'], ['/media/ashfall/cover.svg', 'image/svg+xml']]) {
    const r = await fetch(base + file, { headers: { Range: 'bytes=1-8' } });
    assert.equal(r.redirected, true, file);
    assert.equal(new URL(r.url).origin, endpoint);
    assert.equal(r.headers.get('content-type'), type);
    assert.equal(r.status, 206);
    assert.equal((await r.arrayBuffer()).byteLength, 8);
  }
  assert.equal(files.get(legacy).type, 'image/jpeg');
  assert.equal(files.get(legacy).data.toString('base64'), image.split(',')[1]);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  const loaded = await page.evaluate(async paths => Promise.all(paths.map(async p => {
    const img = new Image();
    img.src = p;
    await img.decode();
    return img.naturalWidth > 0;
  })), [cover, shot, '/premiere/art.jpg', '/media/ashfall/cover.svg']);
  assert(loaded.every(Boolean));
  assert.equal((await fetch(base + '/user-media/asset-test/unlisted.jpg', {redirect:'manual'})).status, 404);
  console.log('Passed R2 trailer ranges, creator art, bundled media and service worker image checks');
} finally {
  await browser?.close();
  if (server.exitCode === null && server.signalCode === null) {
    const stopped = once(server, 'exit');
    server.kill();
    await stopped;
  }
  bucket.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
