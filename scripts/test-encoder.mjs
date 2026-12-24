import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const data=mkdtempSync(join(tmpdir(),'vg-rtmp-'));
import {randomBytes} from 'node:crypto';
const port=5399;
const secret=randomBytes(32).toString('hex');
const gateway=spawn(process.execPath,['scripts/encoder.mjs'],{env:{PATH:process.env.PATH,
  MEDIAMTX:process.env.MEDIAMTX,FFMPEG:process.env.FFMPEG,
  VIBE_ORIGIN:'http://127.0.0.1:5399',RTMP_PORT:'1937',VIBE_INGEST_SECRET:secret
},stdio:'inherit'});
const server=spawn(process.execPath,['server/index.js'],{env:{PORT:port,ACCOUNT_MODE:'single',VIBE_BIND:'127.0.0.1',DATA_DIR:data,VIBE_INGEST_URL:'rtmp://127.0.0.1:1937/live',VIBE_INGEST_SECRET:secret},stdio:'ignore'});
const api=async(path,method='GET',body)=>{
 const r=await fetch('http://127.0.0.1:'+port+'/api/'+path,{method,headers:{'X-Vibe-Client':'platform','Content-Type':'application/json'},body:JSON.stringify(body)});
 if(!r.ok)throw Error(path+' '+r.status);
 return r.json();
};
let sender;
try{
 await delay(1400);
 assert.equal(server.exitCode,null);assert.equal(gateway.exitCode,null);
 const r=await api('streams','POST',{encoder:true,title:'Encoder test',save:true});
 assert.equal((await api('streams')).length,0);
 assert.ok(r.key);
 const publish=key=>spawn(process.env.FFMPEG||'ffmpeg',['-loglevel','error','-re','-f','lavfi','-i','testsrc2=size=640x360:rate=24:duration=13','-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-shortest','-c:a','aac','-c:v','libx264','-g','48','-pix_fmt','yuv420p','-tune','zerolatency','-f','flv',r.server+'/'+key],{stdio:'ignore'});
 const bad=publish(r.key.slice(0,-4)+(r.key.endsWith('0000')?'1111':'0000'));
 await delay(1000);bad.kill();
 assert.equal((await api('encoder')).room.key,r.key);
 sender=publish(r.key);
 let played=false;
 for(let n=0;n<24;n++){
  await delay(750);
  const room=(await api('encoder')).room;
  if(n%4===0)console.log('connected',!!room&&!room.key,'live',!!room?.live,'sender',sender.exitCode);
  if(!room)break;
  if(room.live){
    const entry=(await api('streams'))[0];
    assert.equal(entry.id,r.id);
    assert.ok(!entry.key&&!entry.grant);
    const part=(await api('streams/'+r.id)).segment;
    assert.equal(part.type,'video/mp4');
    assert.equal(Buffer.from(part.data,'base64').toString('ascii',4,8),'ftyp');
    played=true;console.log('Playable MP4 received',part.seq);
    break;
  }
 }
 assert.ok(played);
 for(let n=0;n<30&&(await api('encoder')).room;n++)await delay(500);
 const replay=(await api('replays'))[0];
 assert.ok(replay?.count>1);
 console.log('PASS encoder to replay',replay.count);
}finally{sender?.kill();server.kill();gateway.kill();await delay(300);rmSync(data,{recursive:true,force:true})}
