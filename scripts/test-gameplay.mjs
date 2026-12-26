// Run with Node and Playwright. Uses an isolated store and the prototype wallet.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';

const dir = mkdtempSync(join(tmpdir(), 'vg-gameplay-'));
const baseURL = 'http://127.0.0.1:5396';
const server = spawn(process.execPath, ['server/index.js'], {
  env: { PATH: process.env.PATH, PORT: '5396', VIBE_BIND: '127.0.0.1', DATA_DIR: dir,
    SAMPLE_PRICES: '1', DEMO_CONTENT: 'everyone' },
  stdio: ['ignore', 'ignore', 'inherit'],
});
let browser;
try {
  for (let i = 0; i < 80; i++) {
    await delay(100);
    assert.equal(server.exitCode, null);
    if (await fetch(baseURL + '/healthz').then(r => r.ok, () => false)) break;
  }
  browser = await chromium.launch();
  const errors = [];
  async function account(name) {
    const page = await browser.newPage({ baseURL });
    page.setDefaultTimeout(6000);
    page.on('pageerror', e => errors.push(e.message));
    async function api(method, path, data, status = 200) {
      const response = await page.request.fetch('/api/' + path, {
        method, data, headers: { 'X-Vibe-Client': 'platform', 'Content-Type': 'application/json' },
      });
      const body = await response.json();
      assert.equal(response.status(), status, path + ' ' + (body.error || ''));
      return body;
    }
    await api('POST', 'auth/signup', { email: name+'@example.com', displayName: name, password: 'local-test-123' });
    return { page, api };
  }
  const host = await account('Broadcaster');
  const viewer = await account('Viewer');
  const stream = { title: 'First play', category: 'Gameplay', game: 'voidrunner', save: true };
  await host.page.goto('/broadcast');
  const picker = host.page.locator('select[name=game]');
  await host.page.selectOption('select[name=category]', 'Gameplay');
  await picker.selectOption(stream.game);
  assert.equal(await picker.getAttribute('required'), '');
  await host.page.selectOption('select[name=category]', 'Game development');
  assert.equal(await picker.inputValue(), '');
  await host.api('POST', 'streams', { ...stream, category: 'Game development' }, 403);
  const upcoming = (await host.api('GET', 'catalog')).games.find(g => g.status === 'coming_soon');
  for (const game of ['', 'missing', upcoming.id]) await host.api('POST', 'streams', { ...stream, game }, 400);
  // Provide synthetic video instead of capturing anything on the developer's desktop.
  await host.page.evaluate(() => {
    navigator.mediaDevices.getDisplayMedia = async () => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      setInterval(() => ctx.fillRect(0, 0, 100, 100), 80);
      return canvas.captureStream(12);
    };
  });
  await host.page.fill('input[name=title]', stream.title);
  await host.page.selectOption('select[name=category]', stream.category);
  await picker.selectOption(stream.game);
  await host.page.check('input[name=save]');
  const uploaded = host.page.waitForResponse(r => r.request().method() === 'PUT' && r.url().includes('/api/streams/'));
  await host.page.click('.airForm button[type=submit], form.airForm button');
  assert.ok((await uploaded).ok());
  const [room] = await viewer.api('GET', 'streams');
  assert.equal(room.game, stream.game);
  assert.equal(room.category, stream.category);
  const { id } = room;
  const { page } = viewer;
  await page.goto('/watch/'+id);
  const video = await page.waitForSelector('.watchVideo video');
  await page.waitForFunction(() => document.querySelector('.watchVideo video')?.videoWidth > 0);
  const buy = page.locator('.streamGame button');
  assert.match(await buy.innerText(), /Buy.*\$/i);
  await buy.click();
  await page.click('[data-confirm]');
  await page.waitForSelector('.streamGame a[href="/play/voidrunner"]');
  assert.ok(await video.evaluate(node => node.isConnected));
  assert.ok((await viewer.api('GET', 'state')).owned.includes(stream.game));
  const ended = host.page.waitForResponse(r => r.request().method() === 'DELETE' && r.url().endsWith('/streams/'+id));
  await host.page.click('#stopAir');
  assert.ok((await ended).ok());
  await host.page.goto('/watch/replay-'+id);
  await host.page.click('.streamGame button');
  await host.page.waitForSelector('[data-confirm]');
  const stats = async () => (await host.api('GET','creator/dashboard')).streams[0];
  assert.equal((await stats()).testCents, 22);
  assert.equal((await stats()).sales, 0);
  assert.equal((await viewer.api('GET','creator/dashboard')).streams.length, 0);
  await host.page.goto('/dashboard');
  assert.match(await host.page.locator('.streamHistory').innerText(), /First play/);
  const order = (await viewer.api('GET','orders'))[0];
  await viewer.api('POST', 'orders/'+order.id+'/refund', {});
  assert.equal((await stats()).testCents, 0);
  await page.goto('/watch/replay-'+id);
  await page.click('.streamGame button');
  await page.click('[data-confirm]');
  await page.waitForSelector('.streamGame a[href="/play/voidrunner"]');
  assert.equal((await stats()).testCents, 22);
  await viewer.api('POST', 'games/tidewater/purchase', { paymentMethod:'demo-wallet', stream:'replay-'+id });
  await host.api('POST', 'games/voidrunner/purchase', { paymentMethod:'demo-wallet', stream:'replay-'+id });
  assert.equal((await stats()).testSales, 1);
  // Create and copy a reusable link without touching the machine's clipboard.
  await host.page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value:{ writeText: async url => { window.copied = url; } } });
  });
  await host.page.selectOption('#refGame', 'voidrunner');
  await host.page.click('#refCopy');
  await host.page.waitForFunction(() => window.copied);
  const link = await host.page.evaluate(() => window.copied);
  assert.equal(new URL(link).pathname, '/app/voidrunner');
  const referral = new URL(link).searchParams.get('ref');
  assert.match(referral, /^[a-f0-9]{32}$/);
  const generate = async (who, game) => (await who.api('POST','creator/referrals/'+game, {})).url;
  assert.equal(await generate(host, 'voidrunner'), link);
  assert.notEqual(await generate(viewer, 'voidrunner'), link);
  assert.notEqual(await generate(host, 'tidewater'), link);
  await host.api('POST','creator/referrals/'+upcoming.id, {}, 400);
  const guest = await browser.newPage({baseURL});
  guest.setDefaultTimeout(10000);
  guest.on('pageerror', e => errors.push(e.message));
  await guest.goto(link);
  await guest.waitForSelector('#buyArea [data-buy]');
  assert.match(await guest.locator('#buyArea').innerText(), /commission/);
  await guest.click('.demo-box a.btn-demo');
  await guest.fill('.auth-form input[name=displayName]', 'Referred');
  await guest.fill('.auth-form input[name=email]', 'referred@example.com');
  await guest.fill('.auth-form input[name=password]', 'local-test-123');
  await guest.click('#authSubmit');
  await guest.waitForSelector('#rtSplash.gone', {state:'attached',timeout:15000});
  await guest.click('#rtBuy');
  await guest.click('[data-confirm]');
  await guest.waitForSelector('.co-done');
  const report = async () => (await host.api('GET','creator/dashboard')).referrals.find(r => r.id === referral);
  assert.equal((await report()).testCents, 22);
  assert.equal((await stats()).testSales, 1);
  await host.api('POST','games/tidewater/purchase',{paymentMethod:'demo-wallet',referral});
  const unrelated = await account('Unrelated');
  await unrelated.api('POST','games/tidewater/purchase',{paymentMethod:'demo-wallet',referral});
  assert.equal((await report()).testSales, 1);
  await host.page.reload();
  await host.page.selectOption('#refGame', 'voidrunner');
  assert.equal(await host.page.inputValue('#refUrl'), link);
  assert.deepEqual(errors, []);
  console.log('Gameplay selection, validation, live purchase, replay and referral demo checkout passed');
} finally {
  await browser?.close();
  if (server.exitCode === null) {
    const done = once(server, 'exit');
    server.kill();
    await done;
  }
  rmSync(dir, { recursive: true, force: true });
}
