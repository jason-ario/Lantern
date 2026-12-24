// Run on an ingest host. Only the RTMP listener is meant to be exposed via TLS.
import {createServer} from 'node:http';
import {spawn,spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,writeFileSync,rmSync,readFileSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createInterface} from 'node:readline';

const host='127.0.0.1';
const port=Number(process.env.RTMP_PORT||1935);
const origin=new URL(process.env.VIBE_ORIGIN||'http://127.0.0.1:5287');
const secret=process.env.VIBE_INGEST_SECRET;
if(!secret||secret.length<32)throw Error('Set VIBE_INGEST_SECRET on both hosts');
if(origin.protocol!=='https:'&&origin.hostname!==host)throw Error('Use HTTPS to reach Vibe Games');
const ff=process.env.FFMPEG||'ffmpeg';
if(spawnSync(ff,['-version'],{stdio:'ignore'}).status!==0)throw Error('FFmpeg is required');
const work=mkdtempSync(join(tmpdir(),'vibe-encoder-'));
const clients=new Map();
const children=new Set();
const env={PATH:process.env.PATH,HOME:process.env.HOME};
async function send(id,body){
  const res=await fetch(new URL('/api/streams/'+id+'/encoder',origin),{
    method:'PUT',redirect:'error',signal:AbortSignal.timeout(8000),
    headers:{'Content-Type':'application/json','X-Vibe-Client':'platform',Authorization:'Bearer '+secret},
    body:JSON.stringify(body)
  });
  if(!res.ok)throw Error('Ingest rejected');
  return res.json();
}
async function relay(id,grant,reader){
  const dir=mkdtempSync(join(work,'parts-'));
  // The encoder supplies H.264/AAC and a two-second keyframe interval.
  // Remux complete GOPs into independent MP4 files without re-encoding.
  const child=spawn(ff,[
    '-nostdin','-loglevel','error','-rw_timeout','10000000','-analyzeduration','600000','-probesize','512000',
    '-i',`rtmp://127.0.0.1:${port}/live/${id}?reader=${reader}`,
    '-map','0:v:0','-map','0:a:0?','-c','copy','-f','segment',
    '-segment_time','2','-reset_timestamps','1','-segment_format','mp4',
    '-segment_format_options','movflags=+faststart','-segment_list','pipe:1',
    '-segment_list_type','flat','%08d.mp4'
  ],{cwd:dir,stdio:['ignore','pipe','ignore'],env});
  children.add(child);
  const done=new Promise(resolve=>{child.once('close',resolve);child.once('error',resolve)});
  const guard=setTimeout(()=>child.kill('SIGKILL'),18000);
  let watchdog=guard;
  try{
    for await(const name of createInterface({input:child.stdout})){
      if(!/^\d{8}\.mp4$/.test(name))throw Error('Unexpected segment');
      const path=join(dir,name);
      const data=readFileSync(path);
      unlinkSync(path);
      if(data.length>1125000)throw Error('Bitrate too high');
      await send(id,{grant,type:'video/mp4',data:data.toString('base64')});
      clearTimeout(watchdog);
      watchdog=setTimeout(()=>child.kill('SIGKILL'),12000);
    }
  }catch{child.kill('SIGKILL')}
  finally{
    clearTimeout(watchdog);
    await done;
    clients.delete(id);
    children.delete(child);
    rmSync(dir,{recursive:true,force:true});
    await send(id,{grant,action:'end'}).catch(()=>{});
  }
}
const auth=createServer(async(req,res)=>{
  const reply=code=>{res.writeHead(code);res.end()};
  try{
    if(req.method!=='POST')return reply(403);
    let raw='';
    for await(const chunk of req){raw+=chunk;if(raw.length>8192)return reply(403)}
    const {path,query,action,ip}=JSON.parse(raw);
    const id=/^live\/([a-f0-9-]{36})$/.exec(path)?.[1];
    if(!id)return reply(403);
    const params=new URLSearchParams(query);
    if(action==='read'){
      return reply(ip===host&&clients.has(id)&&clients.get(id)===params.get('reader')?200:403);
    }
    const key=params.get('token');
    if(action!=='publish'||clients.has(id)||clients.size>=12||!/^[a-f0-9]{64}$/.test(key))return reply(403);
    const {grant}=await send(id,{action:'connect',key});
    const reader=randomBytes(32).toString('hex');
    clients.set(id,reader);
    reply(200);
    setTimeout(()=>relay(id,grant,reader).catch(()=>console.error('Encoder stopped')),3200);
  }catch{reply(403)}
});
auth.listen(0,host,()=>{
  const config=join(work,'mediamtx.yml');
  writeFileSync(config,JSON.stringify({
    logLevel:'error',rtsp:false,hls:false,webrtc:false,srt:false,moq:false,
    rtmpAddress:host+':'+port,authMethod:'http',authHTTPAddress:'http://'+host+':'+auth.address().port,
    pathDefaults:{overridePublisher:false},paths:{all_others:{}}
  }));
  const mtx=spawn(process.env.MEDIAMTX||'mediamtx',[config],{env,stdio:['ignore','ignore','ignore']});
  function shutdown(){
    for(const child of children)child.kill('SIGKILL');
    mtx.kill();
    auth.close();
  }
  process.once('SIGINT',shutdown);
  process.once('SIGTERM',shutdown);
  mtx.on('error',()=>console.error('MediaMTX could not start'));
  mtx.on('close',code=>{
    if(code)console.error('MediaMTX exited. Check version and listener port.');
    shutdown();
    process.exitCode=code||0;
  });
});
process.on('exit',()=>rmSync(work,{recursive:true,force:true}));
