// Exercise a pre-upgrade checkout, then use the same ephemeral account store with the current app.
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
const dir = mkdtempSync(join(tmpdir(), 'vg-upgrade-')),
  base = join(dir, 'original'),
  port = '5388',
  origin = 'http://127.0.0.1:' + port;
mkdirSync(base);
let server;
async function start(cwd, locked = false) {
  server = spawn(process.execPath, ['server/index.js'], {
    cwd,
    env: {
      PATH: process.env.PATH,
      PORT: port,
      DATA_DIR: join(dir, 'data'),
      DEMO_CONTENT: 'everyone',
      SAMPLE_PRICES: '1', ADMIN_PASSWORD: locked ? 'test-admin-only' : '', REQUIRE_APPROVAL: '0',
    },
    stdio: 'inherit',
  });
  for (let n = 0; n < 80; n++) {
    await delay(100);
    assert.equal(server.exitCode, null);
    try {
      if ((await fetch(origin + '/healthz')).ok) return;
    } catch {}
  }
  throw Error('No local server');
}
async function stop() {
  if (server?.exitCode === null && server.signalCode === null) {
    const done = once(server, 'exit');
    server.kill('SIGTERM');
    await done;
  }
}
function client() {
  let cookie = '';
  return async (method, path, body, status = 200) => {
    const res = await fetch(origin + '/api/' + path, {
      method,
      headers: {
        cookie,
        'content-type': 'application/json',
        'x-vibe-client': 'platform',
      },
      body: JSON.stringify(body),
    });
    if (res.headers.has('set-cookie'))
      cookie = res.headers.get('set-cookie').split(';')[0];
    const obj = await res.json();
    assert.equal(res.status, status, path + ' ' + (obj?.error || ''));
    return obj;
  };
}
const api = client(),
  other = client(),
  g = 'games/voidrunner/',
  credentials = {
    email: 'demo@example.com',
    password: 'test-local-123',
    displayName: 'Tester',
  };
try {
  const tar = join(dir, 'old.tar');
  execFileSync('git', [
    'archive',
    '--output=' + tar,
    process.argv[2] || 'db71321',
    'server',
    'public',
    'catalog',
    'packages',
    'sdk',
    'package.json',
    'vendor',
  ]);
  execFileSync('tar', ['-xf', tar, '-C', base]);
  await start(base);
  await api('POST', 'auth/signup', credentials);
  await api('POST', g + 'launch', { mode: 'demo' });
  await api('POST', g + 'purchase', { paymentMethod: 'demo-wallet' });
  await api('PUT', 'wishlist/kepler');
  await api('PUT', g + 'saves/checkpoint', { value: { chapter: 4 } });
  const a = (await api('GET', g + 'achievements'))[0].id;
  await api('POST', g + 'achievements/' + a, {});
  await api('PUT', g + 'review', { up: true, text: 'Original review' });
  const before = await api('GET', 'state'),
    build = await api('GET', g + 'build'),
    pub = await api('GET', 'keys/packages');
  assert.ok(before.owned.includes('voidrunner'));
  assert.ok(before.wishlist.includes('kepler'));
  await stop();
  await start(process.cwd());
  const after = await api('GET', 'state');
  assert.equal(before.user.id, after.user.id);
  assert.deepEqual(after.owned, before.owned);
  assert.deepEqual(after.wishlist, before.wishlist);
  assert.deepEqual((await api('GET', g + 'saves/checkpoint')).value, {
    chapter: 4,
  });
  assert.ok(
    (await api('GET', g + 'achievements')).find((r) => r.id === a).unlockedAt,
  );
  assert.deepEqual(await api('GET', 'keys/packages'), pub);
  assert.deepEqual(await api('GET', g + 'build'), build);
  console.log(
    'PASS session, ownership, wishlist, save, unlock, signing key and build continuity',
  );
  await api('PUT', g + 'review?edition=demo', {
    up: false,
    text: 'Demo feedback',
  });
  assert.equal((await api('GET', g + 'reviews')).mine.text, 'Original review');
  assert.equal(
    (await api('GET', g + 'reviews?edition=demo')).mine.text,
    'Demo feedback',
  );
  const demos=await api('GET','admin/reviews?edition=demo');
  assert.equal(demos.rows[0].text,'Demo feedback');
  assert.ok(!(await api('GET','admin/reviews?edition=full')).rows.some(r=>r.edition==='demo'));
  await api('DELETE', g + 'review?edition=demo');
  assert.equal((await api('GET', g + 'reviews')).mine.text, 'Original review');
  await other('POST', 'streams', { title: 'Example' }, 401);
  await other('POST', 'auth/signup', {
    ...credentials,
    email: 'other@example.com',
  });
  await other('PUT', g + 'review?edition=demo', { up: true }, 403);
  const policy=(await api('GET','admin/streams')).policy;
  const saveSettings=patch=>api('PUT','admin/streams/settings',{...policy,...patch});
  await saveSettings({browser:false,recording:false,audience:'off'});
  await api('POST','streams',{title:'Disabled'},403);
  assert.equal((await api('GET','streams?directory=1')).settings.previews,false);
  await saveSettings({recording:false,lead:'preview-1'});
  await api('POST','streams',{title:'Disabled replay',save:true},403);
  await saveSettings({lead:'preview-1'});
  await api('PUT','channels/preview-0/follow',{enabled:true});
  assert.ok((await api('GET','channels')).find(c=>c.id==='preview-0').following);
  const { id } = await api('POST', 'streams', { title: 'Live build' });
  await other(
    'PUT',
    'streams/' + id,
    { type: 'video/webm', data: 'AAAA' },
    403,
  );
  await api('PUT', 'streams/' + id, { type: 'video/webm', data: 'AAAA' });
  assert.equal((await other('GET', 'streams'))[0].id, id);
  await other('PUT', 'streams/' + id + '/follow', { enabled: true });
  assert.equal((await other('GET', 'streams'))[0].following, true);
  const offer={channel:before.user.id,demo:true};
  await api('POST','passes/buy',offer,403);
  await other('POST','passes/buy',offer);
  await other('POST','passes/buy',offer,409);
  assert.equal((await api('GET','passes')).supporters,1);
  const {code}=await api('POST','passes/buy',{channel:'preview-0',gift:true,demo:true});
  assert.ok(code);
  await api('POST','passes/claim',{code},400);
  assert.ok(!JSON.stringify(await other('GET','passes')).includes(code));
  await other('POST','passes/claim',{code});
  await other('POST','passes/claim',{code},400);
  assert.equal((await other('GET','passes/channel/preview-0')).member,true);
  await other('POST', 'streams/' + id + '/chat', { text: 'hello' });
  const result = await api('GET', 'streams/' + id);
  assert.equal(result.chat[0].member,true);
  console.log('PASS channel membership, chat badge and single-use gifts');
  assert.equal(result.chat[0].text, 'hello');
  assert.equal(result.segment.seq, 1);
  const [sender,one,two,three]=[client(),client(),client(),client()];
  const audience=[sender,one,two,three,api,other,three];
  for(const [i,viewer] of audience.entries()){
    if(i<4)await viewer('POST','auth/signup',{...credentials,email:'viewer'+i+'@example.com'});
    await viewer('GET','streams/'+id+'?viewer='+String(i).repeat(36));
  }
  await one('POST','streams/'+id+'/chat',{text:'hello there'});
  const msg=(await sender('GET','streams/'+id)).chat.at(-1);
  assert.ok(msg.giftable && !msg.author);
  const drop={...offer,gift:true,room:id,quantity:1,message:msg.id};
  await sender('POST','passes/buy',{...drop,message:'bogus'},409);
  await sender('POST','passes/buy',drop);
  await sender('POST','passes/buy',drop,409);
  assert.ok((await one('GET','streams/'+id)).member);
  delete drop.message;
  await sender('POST','passes/buy',{...drop,quantity:3},409);
  await sender('POST','passes/buy',{...drop,quantity:2});
  for(const viewer of [two,three])assert.ok((await viewer('GET','streams/'+id)).member);
  assert.equal((await sender('GET','passes')).passes.length,3);
  console.log('PASS direct chat and unique active viewer gifts');
  const cmd=(action,extra={})=>api('POST','admin/streams/'+id,{action,...extra});
  await cmd('feature');
  assert.ok((await api('GET','admin/streams')).sessions[0].featured);
  await cmd('lock');
  await other('POST','streams/'+id+'/chat',{text:'blocked'},403);
  await cmd('removeMessage',{message:result.chat[0].id});
  assert.equal((await api('GET','streams/'+id)).chat.length,1);
  await cmd('unlock');
  await cmd('stop');
  const offlineCreator=(await other('GET','channels')).find(c=>c.id===before.user.id);
  assert.ok(offlineCreator.following&&!offlineCreator.live);
  assert.equal((await other('GET', 'streams')).length, 0);
  assert.deepEqual(await other('GET','replays'),[]);
  const saved=await api('POST','streams',{title:'Recorded build',save:true});
  await api('PUT','streams/'+saved.id,{type:'video/webm',data:'AAAA'});
  assert.deepEqual(await other('GET','replays'),[]);
  await api('DELETE','streams/'+saved.id);
  await stop();
  await start(process.cwd(), true);
  assert.equal((await other('GET','replays'))[0].id,saved.id);
  assert.equal((await other('GET','replays/'+saved.id+'/1')).data,'AAAA');
  await other('DELETE','replays/'+saved.id,undefined,403);
  await other('GET','admin/streams',undefined,403);
  await other('GET','admin/reviews',undefined,403);
  await other('PUT','admin/streams/settings',policy,403);
  await other('POST','admin/streams/'+saved.id,{action:'hide'},403);
  await api('POST','admin/login',{password:'test-admin-only'});
  assert.equal((await api('GET','admin/streams')).policy.lead,'preview-1');
  await api('POST','admin/streams/'+saved.id,{action:'hide'});
  await other('GET','replays/'+saved.id+'/1',undefined,404);
  await api('POST','admin/streams/'+saved.id,{action:'restore'});
  assert.equal((await other('GET','replays'))[0].id,saved.id);
  await api('DELETE','replays/'+saved.id);
  console.log('PASS admin permissions, review filters, moderation, settings and offline follows');
  assert.deepEqual(await other('GET','replays'),[]);
  console.log('PASS opt-in replay, restart, visibility and removal');
  console.log('PASS review separation, authenticated relay and chat');
} finally {
  await stop();
  rmSync(dir, { recursive: true, force: true });
}
