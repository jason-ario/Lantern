// Ads (Google AdSense): which pages load Google's script, which security policy each page gets, and
// that games, offline play and admins stay ad-free. Google's script is faked.
//   node scripts/test-ads.mjs [screenshotDir]
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const results = [];
const check = (name, ok, detail = '') => { results.push(!!ok); console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-ads-'));
const shots = process.argv[2];
const servers = [];
async function startServer(port, env = {}) {
  const child = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, ADSENSE_CLIENT: '', ADSENSE_SLOT: '', PORT: String(port), DATA_DIR: path.join(tmp, `d${port}`), ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  servers.push(child);
  let log = '';
  child.stdout.on('data', (d) => { log += d; }); child.stderr.on('data', (d) => { log += d; });
  for (let i = 0; i < 80 && !log.includes('email:'); i++) await wait(100);
  return { base: `http://localhost:${port}`, log: () => log };
}
const get = async (url, headers) => { const r = await fetch(url, { headers }); return { status: r.status, csp: r.headers.get('content-security-policy') ?? '', text: await r.text() }; };
const CLIENT = 'ca-pub-1234567890123456', SLOT = '9876543210';

// Acts like AdSense: loads a second script (needs 'strict-dynamic') and fills each unit with a frame.
const FAKE = `(() => {
  const s = document.createElement('script'); s.src = 'https://ads.example.com/second.js'; document.head.append(s);
  const fill = () => { const el = document.querySelector('ins.adsbygoogle:not([data-ad-status])'); window.__pushes = (window.__pushes || 0) + 1; if (!el) return; if (!el.offsetWidth) throw new Error('No slot size for availableWidth=0');
    const f = document.createElement('iframe'); f.src = 'https://ads.example.com/ad.html'; f.style.cssText = 'width:100%;height:120px;border:0'; el.append(f); el.dataset.adStatus = 'filled'; };
  const q = window.adsbygoogle || []; window.adsbygoogle = { push: fill }; q.forEach(fill);
})();`;

const b = await chromium.launch();
try {
  const off = await startServer(5361);
  const home = await get(`${off.base}/store`);
  check('Off: no AdSense tag, strict policy, no ads.txt', !/adsense|adsbygoogle|vibe-ads/.test(home.text) && !home.csp.includes('strict-dynamic') && (await get(`${off.base}/ads.txt`)).status === 404);

  const verify = await startServer(5362, { ADSENSE_CLIENT: 'pub-1234567890123456' });
  const v = await get(`${verify.base}/`);
  const txt = await get(`${verify.base}/ads.txt`);
  check('Publisher ID only: ads.txt and ownership tag', txt.text === 'google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0\n' && v.text.includes(`name="google-adsense-account" content="${CLIENT}"`));
  check('Publisher ID only: no Google script, policy unchanged', !v.text.includes('googlesyndication') && !v.csp.includes('strict-dynamic'));

  const bad = await startServer(5363, { ADSENSE_CLIENT: 'ca-pub-"><script>', ADSENSE_SLOT: SLOT });
  check('Malformed ID is ignored with a warning', !(await get(`${bad.base}/`)).text.includes('adsense') && bad.log().includes('ADSENSE_CLIENT must look like'));

  const on = await startServer(5364, { ADSENSE_CLIENT: CLIENT, ADSENSE_SLOT: SLOT, ADMIN_PASSWORD: 'admin-pass' });
  const A = on.base;
  for (const p of ['/', '/store', '/search?q=x', '/app/voidrunner']) { const r = await get(A + p); check(`Ad page ${p}`, r.text.includes('adsbygoogle.js') && r.csp.includes('strict-dynamic')); }
  for (const p of ['/play/voidrunner', '/library', '/profile', '/wishlist', '/checkout/complete', '/admin', '/publish', '/legal/privacy', '/verify-email', '/reset-password', '/app/x/y']) { const r = await get(A + p); check(`Ad-free page ${p}`, !r.text.includes('adsbygoogle.js') && !r.csp.includes('strict-dynamic') && r.csp.includes("connect-src 'self' data: blob:;")); }
  check('Offline shell request gets the ad-free page', !(await get(`${A}/`, { 'X-Vibe-Shell': '1' })).text.includes('adsbygoogle.js'));

  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.route('https://pagead2.googlesyndication.com/**', (r) => r.fulfill({ contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: FAKE }));
  await ctx.route('https://ads.example.com/**', (r) => r.fulfill(r.request().url().endsWith('.js') ? { contentType: 'text/javascript', body: 'window.__second = true' } : { contentType: 'text/html', body: '<body style="margin:0;background:#dde;font:16px sans-serif;display:grid;place-items:center;height:120px">Test ad</body>' }));
  const page = await ctx.newPage();
  const errors = [], loads = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (/Content Security Policy/.test(m.text())) errors.push(m.text()); });
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) loads.push(f.url()); });
  const api = (m, p, d) => page.request.fetch(A + p, { method: m, headers: { 'X-Vibe-Client': 'platform', 'Content-Type': 'application/json' }, data: d, failOnStatusCode: false });
  const mark = () => page.evaluate(() => { window.__same = true; });
  const same = () => page.evaluate(() => window.__same === true);

  await page.goto(`${A}/`);
  await page.waitForSelector('.ad-slot ins[data-ad-status="filled"]');
  check('Store home shows one filled ad, under the site policy', (await page.locator('.ad-slot').count()) === 1 && await page.evaluate(() => window.__second === true) && new URL(page.url()).pathname === '/store');
  check('The ad is labelled', await page.locator('.ad-label').isVisible());
  if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.locator('.ad-slot').scrollIntoViewIfNeeded(); await wait(600); await page.screenshot({ path: path.join(shots, 'store-ad.png') }); await page.evaluate(() => window.scrollTo(0, 0)); await wait(300); await page.screenshot({ path: path.join(shots, 'store-top.png') }); }
  await mark();
  await page.evaluate(() => document.querySelector('.store-bar a[href="/search?sort=new"]').click());
  await page.waitForSelector('.search .ad-slot ins[data-ad-status="filled"]');
  check('Store → search stays in the app and gets its own ad', await same());
  await page.evaluate(() => document.querySelector('.result').click());
  await page.waitForSelector('.game-page');
  check('Sample games carry no ad', (await page.locator('.ad-slot').count()) === 0 && await same());

  await api('POST', '/api/auth/signup', { email: 'p@example.com', password: 'hunter2hunter2', displayName: 'P' });
  await api('POST', '/api/games/voidrunner/purchase', { paymentMethod: 'demo-wallet' });
  await page.goto(`${A}/app/voidrunner`); await page.waitForSelector('.owned-box'); await mark();
  await page.click('.owned-box .btn-play');
  await page.waitForSelector('#rtSplash.gone', { state: 'attached', timeout: 20000 });
  check('Opening a game leaves the ad page: no Google script beside games', !(await same()) && await page.evaluate(() => !document.querySelector('script[src*="googlesyndication"]') && !window.adsbygoogle));
  await page.click('#rtQuit'); await page.waitForSelector('.game-page', { timeout: 20000 });
  check('Quitting returns to the page you came from', new URL(page.url()).pathname === '/app/voidrunner');
  await page.goBack(); await page.waitForSelector('#rtSplash.gone', { state: 'attached', timeout: 20000 });
  check('Back button reaches the ad-free game page', await page.evaluate(() => !window.adsbygoogle && document.querySelector('meta[name="vibe-ads"]').content === 'off'));

  // Offline: from an ad page into a downloaded game
  await page.goto(`${A}/store`); await page.waitForSelector('.airhero');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.evaluate(async () => { const m = await import('/js/offline/packages.js'); await m.install('voidrunner'); });
  check('Cached offline shell has no ads', await page.evaluate(async () => { const k = (await caches.keys()).find((x) => x.startsWith('vibe-shell-')); const r = await (await caches.open(k)).match('/'); return !!r && !(await r.text()).includes('adsbygoogle.js') && !r.headers.get('content-security-policy').includes('strict-dynamic'); }));
  await page.goto(`${A}/app/voidrunner`); await page.waitForSelector('.owned-box'); await page.goto(`${A}/library/voidrunner`); await page.waitForSelector('.ld-hero');
  await ctx.setOffline(true);
  await page.goto(`${A}/play/voidrunner`);
  await page.waitForSelector('#rtSplash.gone', { state: 'attached', timeout: 20000 });
  const csp = await page.evaluate(async () => { const f = document.querySelector('iframe'); return { srcdoc: !!f?.srcdoc, ads: !!document.querySelector('script[src*="googlesyndication"]') }; });
  check('Downloaded game plays offline in the ad-free page', csp.srcdoc && !csp.ads, JSON.stringify(csp));
  await ctx.setOffline(false);

  await api('POST', '/api/admin/login', { password: 'admin-pass' });
  await page.goto(`${A}/store`); await page.waitForSelector('.airhero');
  const admin = await page.evaluate(async () => (await (await fetch('/api/state', { headers: { 'X-Vibe-Client': 'platform' } })).json()).creator.admin);
  check('Admins see no ads', admin === true && (await page.locator('.ad-slot').count()) === 0, `admin=${admin}`);
  const real = errors.filter((e) => !/Failed to fetch|offline/i.test(e));
  check('No page errors or blocked ad resources', real.length === 0, real.slice(0, 3).join(' | ').slice(0, 500));
  await ctx.close();

  const blocked = await b.newContext(); const p2 = await blocked.newPage();
  await p2.route('https://pagead2.googlesyndication.com/**', (r) => r.abort());
  await p2.goto(`${A}/store`); await p2.waitForSelector('.ad-slot', { state: 'attached' });
  check('With an ad blocker the slot takes no room', (await p2.locator('.ad-slot').evaluate((e) => e.offsetHeight)) === 0);
  await blocked.close();
} catch (err) { console.error(err); results.push(false); } finally {
  await b.close();
  servers.forEach((s) => s.kill());
  await wait(300);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
