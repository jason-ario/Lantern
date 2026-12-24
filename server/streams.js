// Public replays contain completed media segments only. No chat or viewer data.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';
const dir=path.join(DATA_DIR,'stream-replays');
const archives=new Map();
const ttl=7*86400000, maxBytes=1024**3;
let used=0;
const folder=id=>path.join(dir,id);
const file=(id,n)=>path.join(folder(id),String(n));
function discard(r){
  fs.rmSync(folder(r.id),{recursive:true,force:true});
  archives.delete(r.id);
  used-=r.bytes;
}
function prune(){
  for(const r of archives.values()){
    if(Date.now()-r.date>ttl&&!rooms.has(r.id)) {
      try { discard(r); } catch { /* retry next cleanup */ }
    }
  }
}
function savePart(room,part){
  if(!room.save)return;
  const {id,owner,name,title,category,game}=room;
  let r=archives.get(id);
  try{
    if(!r){
      fs.mkdirSync(folder(id),{recursive:true});
      r={id,owner,name,title,category,game,date:Date.now(),bytes:0,count:0};
      archives.set(id,r);
    }
    const data=JSON.stringify(part);
    if(used+data.length>maxBytes||r.bytes+data.length>maxBytes/4)throw Error('Replay full');
    fs.writeFileSync(file(id,part.seq),data);
    r.bytes+=data.length;
    used+=data.length;
    r.count=part.seq;
    r.date=Date.now();
    fs.writeFileSync(file(id,'meta.tmp'),JSON.stringify(r));
    fs.renameSync(file(id,'meta.tmp'),file(id,'meta'));
  }catch{
    room.save=false;
    if(r)r.partial=true;
  }
}
function restore(){
  if(!fs.existsSync(dir))return;
  for(const id of fs.readdirSync(dir)){
    if(!/^[0-9a-f-]{36}$/.test(id))continue;
    try{
      const r=JSON.parse(fs.readFileSync(file(id,'meta'),'utf8'));
      if(r.id!==id)continue;
      archives.set(id,r);
      used+=r.bytes;
    }catch{ /* never serve incomplete metadata */ }
  }
  prune();
}


import { randomUUID, randomBytes, timingSafeEqual } from 'node:crypto';
function matches(value,expected){
  if(typeof value!=='string')return false;
  const a=Buffer.from(value), b=Buffer.from(expected);
  return a.length===b.length&&timingSafeEqual(a,b);
}
const rooms = new Map();
restore();
setInterval(prune,3600000).unref();
const expire = () => {
  for (const [id, r] of rooms)
    if (r.updated < Date.now() - (r.key ? 600000 : 25000)) rooms.delete(id);
};
setInterval(expire, 5000).unref();
export function configureStreams({
  route,
  requireCreator,
  fail,
  limit,
  listed,
  userById,
  setFollows,
  isAdmin,
  publicRoute,
}) {
  const visible = (r) =>
    r &&
    (!r.game || listed(r.game)) &&
    userById(r.owner)?.creator?.status !== 'suspended';
  const replayVisible=r=>visible(r)&&userById(r.owner)&&!rooms.has(r.id)&&r.count&&Date.now()-r.date<ttl;
  route('GET','/api/replays',({user,session})=>[...archives.values()]
    .filter(replayVisible).sort((a,b)=>b.date-a.date)
    .map(r=>({id:r.id,title:r.title,category:r.category,game:r.game,creator:r.name,
      count:r.count,date:r.date,canRemove:r.owner===user?.id||isAdmin(session)})),publicRoute);
  route('GET','/api/replays/:id/:part',async({params})=>{
    const r=archives.get(params.id),n=Number(params.part);
    if(!replayVisible(r)||!Number.isInteger(n)||n<1||n>r.count)fail(404,'Replay unavailable');
    try{return JSON.parse(await fs.promises.readFile(file(r.id,n),'utf8'))}
    catch{fail(404,'Replay unavailable')}
  },publicRoute);
  route('DELETE','/api/replays/:id',({user,session,params})=>{
    const r=archives.get(params.id);
    if(!r||rooms.has(r.id))fail(404,'Replay unavailable');
    if(r.owner!==user.id&&!isAdmin(session))fail(403,'Only the broadcaster can remove a replay');
    discard(r);
    return {ok:true};
  });

  function find(id) {
    const r = rooms.get(id);
    if (!visible(r)) fail(404, 'Stream ended');
    return r;
  }
  route(
    'GET',
    '/api/streams',
    ({ user }) =>
      [...rooms.values()]
        .filter(visible)
        .filter((r) => r.seq)
        .map((r) => ({
          id: r.id,
          title: r.title,
          category: r.category,
          game: r.game,
          creator: r.name,
          following: !!user?.followedCreators?.includes(r.owner),
          mine: user?.id === r.owner,
          seq: r.seq,
        })),
    publicRoute,
  );
  // Encoder credentials never appear in directory entries, public URLs or replays.
  const gateway = process.env.VIBE_INGEST_SECRET;
  const server = process.env.VIBE_INGEST_URL;
  const configured = gateway?.length >= 32 && /^rtmps?:\/\//.test(server || '');
  function presenter(r) {
    return {
      id:r.id, server, title:r.title, live:r.seq>0, saving:r.save,
      key:r.key ? r.id+'?token='+r.key : null,
      expires:r.key ? r.updated+600000 : null
    };
  }
  route('GET','/api/encoder',({user,session})=>{
    requireCreator(user,session);
    expire();
    const r=[...rooms.values()].find(r=>r.encoder&&r.owner===user.id);
    return {configured:!!configured,room:r?presenter(r):null};
  });
  route('PUT','/api/streams/:id/encoder',({params,body,req})=>{
    if(!configured||!matches(req.headers.authorization,'Bearer '+gateway))fail(403,'Invalid gateway');
    const r=find(params.id);
    if(!r.encoder||!userById(r.owner))fail(403,'Encoder unavailable');
    if(body?.action==='connect'){
      if(!r.key||!matches(body.key,r.key)||Date.now()-r.updated>=600000)fail(403,'Invalid stream key');
      delete r.key;
      r.grant=randomBytes(32).toString('hex');
      r.updated=Date.now();
      return {grant:r.grant};
    }
    if(!r.grant||!matches(body?.grant,r.grant))fail(403,'Invalid connection');
    if(body.action==='end'){
      rooms.delete(r.id);
      return {ok:true};
    }
    limit('encoder:'+r.id,45,60000);
    return append(r,body);
  },publicRoute);

  route('POST', '/api/streams', ({ user, session, body }) => {
    requireCreator(user, session);
    limit('start:' + user.id, 10, 60000);
    const title = String(body?.title || '')
      .trim()
      .slice(0, 100);
    if (!title) fail(400, 'Name your stream');
    const game = String(body.game || '');
    if (game && listed(game)?.publishedBy !== user.id)
      fail(403, 'Select one of your published games');
    expire();
    for (const r of rooms.values())
      if (r.owner === user.id)
        fail(409, 'Your other stream is still active. End it first.');
    if (rooms.size >= 12) fail(503, 'All broadcast slots are in use');
    const encoder=body.encoder===true;
    if(encoder&&!configured)fail(503,'No encoder server configured');
    const id = randomUUID();
    rooms.set(id, {
      id,
      title,
      game,
      category: String(body.category || 'Game development').slice(0, 40),
      name: user.displayName,
      owner: user.id,
      encoder,
      key:encoder?randomBytes(32).toString('hex'):null,
      save: body.save==='on'||body.save===true,
      updated: Date.now(),
      seq: 0,
      segments: [],
      chat: [],
    });
    return encoder?presenter(rooms.get(id)):{id};
  });
  route('PUT', '/api/streams/:id/follow', ({ params, user, body }) => {
    const room = find(params.id);
    if (user.id === room.owner || typeof body?.enabled !== 'boolean')
      fail(400, 'Select another channel');
    const ids = new Set(user.followedCreators || []);
    if (body.enabled) ids.add(room.owner);
    else ids.delete(room.owner);
    if (ids.size > 1000) fail(400, 'Following limit reached');
    setFollows(user, [...ids]);
    return { following: ids.has(room.owner) };
  });
  route('PUT', '/api/streams/:id', ({ user, session, params, body }) => {
    const r = find(params.id);
    if (r.owner !== user.id) fail(403, 'Only the broadcaster can upload');
    requireCreator(user, session);
    if(r.encoder)fail(409,'Use your streaming software');
    limit('upload:' + user.id, 40, 60000);
    return append(r,body);
  });
  function append(r,body){
    if (
      !['video/webm', 'video/mp4'].includes(body?.type) ||
      typeof body.data !== 'string' ||
      !body.data.length ||
      body.data.length > 1500000 ||
      /[^A-Za-z0-9+/=]/.test(body.data)
    )
      fail(400, 'Invalid segment');
    r.segments.push({ seq: ++r.seq, type: body.type, data: body.data });
    if (r.segments.length > 4) r.segments.shift();
    r.updated = Date.now();
    savePart(r,r.segments.at(-1));
    return { seq: r.seq, saving:r.save };
  }
  route(
    'GET',
    '/api/streams/:id',
    ({ params, url }) => {
      const r = find(params.id),
        after = Number(url.searchParams.get('after'));
      const segment = after
        ? r.segments.find((s) => s.seq > after)
        : r.segments.at(-1);
      return { segment, chat: r.chat };
    },
    publicRoute,
  );
  route('POST', '/api/streams/:id/chat', ({ params, user, body }) => {
    const r = find(params.id);
    limit('chat:' + user.id, 12, 30000);
    const text = String(body?.text || '')
      .trim()
      .slice(0, 280);
    if (!text) fail(400, 'Enter a message');
    r.chat.push({ name: user.displayName, text });
    if (r.chat.length > 40) r.chat.shift();
    return { ok: true };
  });
  route('DELETE', '/api/streams/:id', ({ params, user, session }) => {
    const r = rooms.get(params.id);
    if (r && r.owner !== user.id && !isAdmin(session))
      fail(403, 'Cannot end this broadcast');
    if(r&&r.owner!==user.id&&archives.has(r.id))discard(archives.get(r.id));
    rooms.delete(params.id);
    return { ok: true };
  });
}
