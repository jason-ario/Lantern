import { api } from '../api.js';
import { state } from '../state.js';
import { esc, capsule, toast } from '../ui.js';
const service = api.streams;
const categories = [
  'Game development',
  'Vibe coding',
  'Art & animation',
  'Playtesting',
];
const options = categories.map((c) => `<option>${esc(c)}</option>`).join('');
const titleLink = (r) =>
  r.game
    ? `<a href="/app/${esc(r.game)}" data-link>${esc(state.byId.get(r.game)?.title)} →</a>`
    : '';
const card = (r,replay=false) =>
  `<a class="streamCard" href="/watch/${replay?"replay-":""}${r.id}" data-link><div>${r.game ? `<img src="${esc(state.byId.get(r.game)?.media.header)}" alt="">` : ''}<strong class="${replay?"past":""}">${replay?"REPLAY":"● LIVE"}</strong></div><b>${esc(r.title)}</b><small>${esc(r.creator)} · ${esc(r.category)}</small></a>`;
const start =
  '<a href="/broadcast" class="btn btn-play" data-link>Start vibe streaming</a>';
const empty = `<p>No one is broadcasting right now. <a href="/creators" data-link>Explore creators →</a></p>`;
function poll(root, id, preview = false) {
  const video = root.querySelector('video'),
    chat = root.querySelector('.chatLog'),
    status = root.querySelector('.liveStatus');
  let seq = 0,
    timer,
    closed = false,
    pending = null,
    shown = '';
  const play = () => {
    if (!pending || closed) return;
    const segment = pending;
    pending = null;
    video.src = 'data:' + segment.type + ';base64,' + segment.data;
    video.play().catch(() => {
      if (!closed) video.controls = true;
    });
  };
  video.muted = true;
  video.onended = play;
  async function loop() {
    if (closed) return;
    try {
      if (
        !document.hidden &&
        !pending &&
        (!preview ||
          (video.getBoundingClientRect().bottom > 0 &&
            video.getBoundingClientRect().top < innerHeight))
      ) {
        const { segment, chat: rows } = await service.poll(id, seq);
        if (closed) return;
        if (segment) {
          pending = segment;
          seq = segment.seq;
          if (!video.src || video.ended) play();
        }
        if (chat) {
          const html = rows
            .map((row) => `<p><b>${esc(row.name)}</b> ${esc(row.text)}</p>`)
            .join('');
          if (html !== shown) {
            chat.innerHTML = shown = html;
            chat.scrollTop = chat.scrollHeight;
          }
        }
        if (status) status.textContent = '● LIVE';
      }
    } catch (e) {
      if (status)
        status.textContent =
          e.status === 404 ? 'Stream ended' : 'Reconnecting…';
      if (e.status === 404) return;
    }
    if (!closed) timer = setTimeout(loop, preview ? 1100 : 750);
  }
  loop();
  return () => {
    closed = true;
    clearTimeout(timer);
    video.onended = null;
    video.pause();
    video.removeAttribute('src');
    video.load();
  };
}
export const signal = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="2"/><path d="M7 7a7 7 0 0 0 0 10M17 7a7 7 0 0 1 0 10M4 4a11 11 0 0 0 0 16M20 4a11 11 0 0 1 0 16"/></svg>';
const initials = name => esc(name.split(' ').map(s=>s[0]).join('').slice(0,2).toUpperCase());
export function mountFeed(root) {
  let stop,closed=false,index=0,rooms=[],last='',timer;
  function show(){
    stop?.();
    root.replaceChildren();
    if(!rooms.length) return;
    const r=rooms[index];
    const game=state.byId.get(r.game);
    const url='/watch/'+encodeURIComponent(r.id);
    const others=rooms.filter(s=>s!==r).slice(0,4);
    root.innerHTML=`<div class="sec-h"><h2>${signal}Featured vibe streams</h2>${rooms.length>1?'<div class="steps"><button data-step="-1" aria-label="Previous stream">‹</button><button data-step="1" aria-label="Next stream">›</button></div>':''}</div>
      <section class="airhero">
      <a class="teaser" href="${url}" data-link aria-label="Watch ${esc(r.title)}"><video muted playsinline></video><strong>● LIVE</strong><i>▶</i></a>
      <div class="prem-side"><div class="prem-line"><span>${initials(r.creator)}</span>${esc(r.creator)}</div>
      <h1>${esc(r.title)}</h1>${titleLink(r)}
      <div class="prem-tags">${[r.category,...(game?.tags||[])].slice(0,4).map(t=>`<span>${esc(t)}</span>`).join('')}</div>
      <div class="airActions"><a href="${url}" class="btn btn-play" data-link>▶ &nbsp;Watch now</a><a class="btn" href="/live" data-link>All vibe streams</a></div></div></section>
      <div class="prem-pips">${rooms.length>1?rooms.map((s,i)=>`<button data-show="${i}" aria-current="${r===s}" aria-label="Show ${esc(s.title)}"></button>`).join(''):''}</div>
      ${others.length?`<div class="sec-h"><h2>${signal}Building live</h2><a href="/live" data-link>All vibe streams</a></div>
      <div class="streamGrid">${others.map(item=>card(item)).join('')}</div>`:''}`;
    stop=poll(root,r.id,true);
    root.querySelectorAll('[data-step],[data-show]').forEach(b=>b.onclick=()=>{
      index=b.dataset.show!==undefined ? Number(b.dataset.show) : (index+Number(b.dataset.step)+rooms.length)%rooms.length;
      show();
      root.querySelector('[aria-label="'+CSS.escape(b.ariaLabel)+'"]')?.focus({preventScroll:true});
    });
  }

  async function load() {
    try {
      rooms = await service.list();
    } catch {
      rooms = [];
    }
    if (closed) return;
    const key = 'rooms:' + rooms.map((r) => r.id).join();
    if (last !== key) {
      last = key;
      index = 0;
      show();
    }
    timer = setTimeout(load, 5000);
  }
  load();
  return () => {
    closed = true;
    clearTimeout(timer);
    stop?.();
  };
}
function mountReplays(root,limit=4){
  let closed=false,timer,last='';
  async function refresh(){
    try{
      const rows=(await service.replays()).slice(0,limit);
      const key=rows.map(r=>r.id).join();
      if(!closed&&last!==key){
        last=key;
        root.innerHTML=rows.length?`<div class="sec-h"><h2>${signal}Previous broadcasts</h2><a href="/live" data-link>All vibe streams</a></div><div class="streamGrid">${rows.map(r=>card(r,true)).join('')}</div>`:'';
      }
    }catch{}
    if(!closed)timer=setTimeout(refresh,15000);
  }
  refresh();
  return ()=>{closed=true;clearTimeout(timer)};
}
export {mountReplays};

function replayPage(root,id){
  let closed=false,version=0;
  root.innerHTML='<div class="page livePage"><div role="status" aria-label="Loading replay" class="skeleton-hero"></div></div>';
  service.replays().then(rows=>{
    if(closed)return;
    const r=rows.find(item=>item.id===id);
    if(!r)throw Error('Replay unavailable');
    root.innerHTML=`<div class="page livePage"><a href="/live" data-link>← Vibe Streaming</a>
      <div class="replayPlayer"><video controls playsinline muted></video>
      <input type="range" min="1" max="${r.count}" value="1" aria-label="Replay position"></div>
      <p role="status">Replay · ${esc(r.creator)} · ${new Date(r.date).toLocaleDateString()}</p>
      <h1>${esc(r.title)}</h1>${titleLink(r)}${r.canRemove?'<button class="btn">Remove replay</button>':''}</div>`;
    const video=root.querySelector('video'),bar=root.querySelector('input'),status=root.querySelector('[role=status]');
    let next;
    async function play(n,part){
      const current=++version;
      try{
        const clip=await (part||service.part(id,n));
        if(closed||version!==current)return;
        if(!clip)throw Error('Replay unavailable');
        bar.value=n;
        video.src=`data:${clip.type};base64,${clip.data}`;
        next=n<r.count?service.part(id,n+1).catch(()=>null):null;
        video.onended=()=>next?play(n+1,next):playAgain();
        video.play().catch(()=>{});
      }catch{if(!closed&&current===version)status.textContent='Could not load replay.'}
    }
    function playAgain(){
      video.onplay=()=>{video.onplay=null;play(1)};
    }
    bar.onchange=()=>{video.onplay=null;play(Number(bar.value))};
    root.querySelector('button')?.addEventListener('click',async()=>{
      if(!confirm('Permanently remove this replay?'))return;
      try{await service.removeReplay(id);if(!closed)location.href='/live'}catch(e){toast(esc(e.message))}
    });
    play(1);
  }).catch(e=>{if(!closed)root.textContent=e.message});
  return ()=>{closed=true;root.querySelector('video')?.pause()};
}

export const live = {
  render(root) {
    root.innerHTML = `<div class="page livePage"><div class="sec-h"><h2>Vibe Streaming</h2>${start}</div><select aria-label="Categories"><option value="">All categories</option>${state.user ? ' <option value="following">Following</option>' : ''}${options}</select><div id="rooms"><div class="loading-row" role="status" aria-label="Loading streams"></div></div><div id="past"></div></div>`;
    const list = root.querySelector('#rooms'),
      filter = root.querySelector('select');
    let rooms = [],
      closed = false,
      timer;
    function paint() {
      const rows = rooms.filter((r) =>
        filter.value === 'following'
          ? r.following
          : !filter.value || filter.value === r.category,
      );
      list.innerHTML = rows.length
        ? `<div class="streamGrid">${rows.map(item=>card(item)).join('')}</div>`
        : rooms.length
          ? '<p>No streams in this category.</p>'
          : empty;
    }
    async function load() {
      try {
        rooms = await service.list();
        paint();
      } catch {
        list.textContent = 'Unable to load streams.';
      }
      if (!closed) timer = setTimeout(load, 10000);
    }
    const stopReplays=mountReplays(root.querySelector('#past'),100);
    filter.onchange = paint;
    load();
    return () => {
      closed = true;
      stopReplays();
      clearTimeout(timer);
    };
  },
};
export const creators = {
  render(root, [id]) {
    const games = state.games.filter((g) => !id || g.developer?.id === id);
    const studios = [
      ...new Map(
        games.filter((g) => g.developer).map((g) => [g.developer.id, g]),
      ).values(),
    ];
    root.innerHTML = `<section class="page livePage"><h1>${esc(id ? games[0]?.developer.name || 'Creator unavailable' : 'Creators')}</h1>
 <p>Make, promote and sell your game. Stream your build, invite players to test a demo and share the finished game with your audience.</p>
 <div class="airActions">${start}<a class="btn" href="/publish" data-link>Publish a game</a><a class="btn" href="/developers" data-link>Creator guide & SDK</a></div>
 <div id="airChannels"></div>
 <div class="sec-h"><h2>${id ? 'Games' : 'Studios'}</h2></div>
 <div class="capsule-grid">${id ? games.map((g) => capsule(g)).join('') : studios.map((g) => `<a data-link href="/creators/${encodeURIComponent(g.developer.id)}"><img style="width:100%;border-radius:12px" src="${esc(g.media.header)}" alt=""><h3>${esc(g.developer.name)}</h3></a>`).join('')}</div></section>`;
    const target = root.querySelector('#airChannels');
    service
      .list()
      .then((rows) => {
        const channels = rows.filter(
          (r) => !id || games.some((g) => g.id === r.game),
        );
        if (channels.length)
          target.innerHTML = `<div class="sec-h"><h2>Streaming now</h2></div><div class="streamGrid">${channels.map(item=>card(item)).join('')}</div>`;
      })
      .catch(() => {});
  },
};
export const watch = {
  render(root, [id]) {
    if(id.startsWith('replay-'))return replayPage(root,id.slice(7));
    const box = document.createElement('div');
    box.className = 'airRoom';
    box.innerHTML='<div class="loading-row" role="status" aria-label="Loading stream"></div>';
    root.append(box);
    let closed = false,
      stop;
    service
      .list()
      .then((rooms) => {
        if (closed) return;
        const r = rooms.find((r) => r.id === id);
        if (!r) {
          box.innerHTML =
            '<p>Stream ended. <a data-link href="/live">All streams</a></p>';
          return;
        }
        box.innerHTML = `<div><h3>Other streams</h3><select aria-label="Categories"><option value="">All categories</option>${options}</select><div class="others"></div></div>
  <section><video controls playsinline muted></video><small class="liveStatus">Connecting…</small><h2>${esc(r.title)}</h2><p>${esc(r.creator)} · ${esc(r.category)}</p>${titleLink(r)} ${state.user && !r.mine ? `<button class="btn" id="followStream" aria-pressed="${r.following}">${r.following ? 'Following' : 'Follow'}</button>` : ''} ${r.mine || state.creator.admin ? '<button class="btn" id="endRoom">End stream</button>' : ''}</section>
  <section class="airChat"><h3>Stream chat</h3><div class="chatLog"></div>${state.user ? '<form><input required aria-label="Chat message" maxlength="280" placeholder="Send a message"><button class="btn btn-play">Send</button></form>' : 'Sign in to chat.'}</section>`;
        const filter = box.querySelector('select');
        filter.onchange = () => {
          box.querySelector('.others').innerHTML =
            rooms
              .filter(
                (x) =>
                  x.id !== id && (!filter.value || filter.value === x.category),
              )
              .map(item=>card(item))
              .join('') || '<p>No other streams.</p>';
        };
        filter.onchange();
        const follow = box.querySelector('#followStream');
        if (follow)
          follow.onclick = async () => {
            follow.disabled = true;
            try {
              r.following = (await service.follow(id, !r.following)).following;
              follow.textContent = r.following ? 'Following' : 'Follow';
              follow.setAttribute('aria-pressed', String(r.following));
            } catch (e) {
              toast(esc(e.message));
            } finally {
              follow.disabled = false;
            }
          };
        const form = box.querySelector('form');
        if (form)
          form.onsubmit = async (e) => {
            e.preventDefault();
            try {
              await service.chat(id, form.elements[0].value);
              form.reset();
            } catch (err) {
              toast(esc(err.message));
            }
          };
        box
          .querySelector('#endRoom')
          ?.addEventListener('click', () =>
            service.stop(id).catch((e) => toast(esc(e.message))),
          );
        stop = poll(box, id);
      })
      .catch((e) => (box.textContent = e.message));
    return () => {
      closed = true;
      stop?.();
    };
  },
};
export const broadcast = {
  render(root) {
    if (!state.creator.canPublish) {
      root.innerHTML =
        '<section class="page livePage"><h1>Start vibe streaming</h1><p>Complete your creator setup before broadcasting.</p><a class="btn btn-play" href="/publish" data-link>Creator setup</a></section>';
      return;
    }
    root.innerHTML = `<section class="page livePage"><h1>Start vibe streaming</h1>
 <div class="sourceModes" role="group" aria-label="Broadcast source">
 <button data-source="browser">Share screen</button>
 <button data-source="encoder">OBS / Streaming software</button></div>
 <p id="sourceHelp"></p><form class="airForm">
 <input name="title" aria-label="Stream title" required maxlength="100" placeholder="What are you building?">
 <select name="category" aria-label="Category">${options}</select>
 <select name="game" aria-label="Game"><option value="">No linked game</option></select>
 <label><input name="mic" type="checkbox"> Include microphone</label>
 <label><input name="save" type="checkbox"> Publish a replay for up to 7 days (first 256 MB, subject to available space)</label>
 <button class="btn btn-play">Share screen and start</button></form>
 <div class="encoderSetup airForm" hidden>
   <h2></h2>
   <div class="keyFields">
     <p>In OBS, open Settings → Stream and choose Custom. Paste these values, then select Start Streaming.</p>
     <label for="encoderURL">Server URL</label>
     <div><input id="encoderURL" readonly><button class="btn" data-copy="encoderURL">Copy</button></div>
     <label for="encoderKey">Stream key</label>
     <div><input id="encoderKey" type="password" readonly autocomplete="off"><button id="reveal" class="btn">Show</button><button class="btn" data-copy="encoderKey">Copy</button></div>
     <small>Keep this one-time key private. It expires in 10 minutes if unused.</small>
     <p>H.264 video · AAC audio · 2-second keyframes · 2,500 kbps</p>
   </div>
   <p role="note">Stop streaming in your encoder when you’re done. You can close this page while broadcasting.</p>
 </div>
 <p role="status"></p><button hidden id="stopAir" class="btn">End stream</button><video muted playsinline autoplay></video><div class="chatLog"></div></section>`;
    const form = root.querySelector('form'),
      status = root.querySelector('[role=status]'),
      video = root.querySelector('video'),
      end = root.querySelector('#stopAir');
    serviceDisabled(false);
    function serviceDisabled(active) {
      form.querySelector('button').disabled = active;
      root.querySelectorAll('[data-source]').forEach(b=>b.disabled=active);
      form.elements.save.disabled = active;
      end.hidden = !active;
    }
    api.creator
      .games()
      .then((games) =>
        games
          .filter((g) => g.mine && state.games.some((v) => v.id === g.id))
          .forEach((g) => form.elements.game.add(new Option(g.title, g.id))),
      )
      .catch(() => {});
    let stream,
      id,
      timer,
      rec,
      closed = false,
      run = 0;
    const modes=root.querySelectorAll('[data-source]');
    const intro=root.querySelector('#sourceHelp'), submit=form.querySelector('button');
    const setup=root.querySelector('.encoderSetup');
    let external=false, encoderRoom=null, refresh, configured=false, revision=0;
    function selectMode(encoder){
      external=encoder;
      modes.forEach(b=>b.setAttribute('aria-pressed',String((b.dataset.source==='encoder')===encoder)));
      form.elements.mic.parentElement.hidden=external;
      video.hidden=external;
      submit.textContent=external?'Get stream key':'Share screen and start';
      submit.disabled=external&&!configured;
      intro.textContent=!external?'Choose a window to share. Hide private details before you start. Viewers will see a short delay.':
        configured?'Set your stream details, then connect OBS or any encoder that supports custom RTMP.':'The encoder server is not configured on this site yet.';
    }
    for(const b of modes)b.onclick=()=>selectMode(b.dataset.source==='encoder');
    function showEncoder(room){
      if(closed)return;
      encoderRoom=room;
      serviceDisabled(true);
      form.hidden=true;
      setup.hidden=false;
      const waiting=!!room.key;
      setup.querySelector('.keyFields').hidden=!waiting;
      setup.querySelector('#encoderURL').value=room.server;
      setup.querySelector('#encoderKey').value=room.key||'';
      setup.querySelector('h2').textContent=room.title;
      end.textContent=waiting?'Cancel and revoke key':'End stream';
      status.textContent=waiting?'Waiting for encoder · Connect by '+new Date(room.expires).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}):
        room.live?'● Live · ':'Receiving video…';
      if(room.live){
        const link=document.createElement('a');
        link.href='/watch/'+room.id;
        link.target='_blank';
        link.rel='noopener';
        link.textContent='Open channel ↗';
        status.append(link);
      }
      clearTimeout(refresh);
      refresh=setTimeout(syncEncoder,3000);
    }
    function resetEncoder(){
      revision++;
      clearTimeout(refresh);
      encoderRoom=null;
      setup.hidden=true;
      form.hidden=false;
      setup.querySelector('#encoderKey').value='';
      setup.querySelector('#encoderKey').type='password';
      setup.querySelector('#reveal').textContent='Show';
      end.textContent='End stream';
      status.textContent='Stream closed. Generate a new key to reconnect.';
      serviceDisabled(false);
      selectMode(true);
    }
    async function syncEncoder(){
      const requested=revision;
      try{
        const state=await service.encoder();
        if(closed||id||stream||requested!==revision)return;
        configured=state.configured;
        if(state.room){
          selectMode(true);
          showEncoder(state.room);
        }else if(encoderRoom)resetEncoder();
        else if(external)selectMode(true);
      }catch{
        if(encoderRoom&&!closed)refresh=setTimeout(syncEncoder,5000);
      }
    }
    setup.querySelector('#reveal').onclick=e=>{
      const key=setup.querySelector('#encoderKey');
      key.type=key.type==='password'?'text':'password';
      e.currentTarget.textContent=key.type==='password'?'Show':'Hide';
    };
    for(const b of setup.querySelectorAll('[data-copy]'))b.onclick=async()=>{
      const input=setup.querySelector('#'+b.dataset.copy);
      try{
        await navigator.clipboard.writeText(input.value);
        b.textContent='Copied';
        setTimeout(()=>b.textContent='Copy',1500);
      }catch{input.select();toast('Press Ctrl+C or ⌘C to copy')}
    };
    selectMode(false);
    syncEncoder();

    function stop(message = 'Stream ended') {
      run++;
      clearTimeout(timer);
      if (rec?.state === 'recording') rec.stop();
      stream?.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
      if (id) service.stop(id).catch(() => {});
      id = null;
      status.textContent = message;
      serviceDisabled(false);
    }
    form.onsubmit = async (e) => {
      e.preventDefault();
      const n = ++run;
      const save=form.elements.save.checked;
      serviceDisabled(true);
      const active = () => n === run && !closed;
      try {
        if(external){
          const room=await service.start({...Object.fromEntries(new FormData(form)),encoder:true,save});
          if(active())showEncoder(room);
          return;
        }
        if (!navigator.mediaDevices?.getDisplayMedia || !window.MediaRecorder)
          throw Error(
            'Screen sharing needs a supported desktop browser on HTTPS or localhost.',
          );
        const type = ['video/webm', 'video/mp4'].find((t) =>
          MediaRecorder.isTypeSupported(t),
        );
        if (!type) throw Error('No supported recording format');
        const capture = await navigator.mediaDevices.getDisplayMedia({
          video: { width: { ideal: 1280 }, frameRate: { ideal: 24 } },
          audio: false,
        });
        if (!active()) {
          capture.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = capture;
        capture.getVideoTracks()[0].onended = () => {
          if (active()) stop();
        };
        if (form.elements.mic.checked) {
          const mic = await navigator.mediaDevices.getUserMedia({
            audio: true,
          });
          if (!active()) {
            mic.getTracks().forEach((t) => t.stop());
            return;
          }
          capture.addTrack(mic.getAudioTracks()[0]);
        }
        const room = await service.start(
          {...Object.fromEntries(new FormData(form)),save},
        );
        if (!active()) {
          await service.stop(room.id);
          return;
        }
        id = room.id;
        video.srcObject = stream;
        status.innerHTML = `Live · <a href="/watch/${id}" target="_blank" rel="noopener">Open channel ↗</a>`;
        let sending = false;
        function record() {
          if (!active()) return;
          const part = new MediaRecorder(capture, {
            mimeType: type,
            videoBitsPerSecond: 1100000,
            audioBitsPerSecond: 64000,
          });
          rec = part;
          part.onerror = () => {
            if (active()) stop('Capture interrupted');
          };
          part.ondataavailable = async (event) => {
            if (!active() || !event.data.size) return;
            if (sending) {
              stop('Upload fell behind. Check your connection.');
              return;
            }
            sending = true;
            try {
              const bytes = new Uint8Array(await event.data.arrayBuffer());
              let binary = '';
              for (let i = 0; i < bytes.length; i += 8192)
                binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
              if (!active()) return;
              const { seq, saving } = await service.send(id, {
                type,
                data: btoa(binary),
              });
              if (active()) {
                if(save&&!saving)status.textContent="Live · Replay storage full or unavailable. Further video will not be saved.";
                service
                  .poll(room.id, seq)
                  .then((r) => {
                    if (active())
                      root.querySelector('.chatLog').innerHTML = r.chat
                        .map(
                          (m) => `<p><b>${esc(m.name)}</b> ${esc(m.text)}</p>`,
                        )
                        .join('');
                  })
                  .catch(() => {});
              }
            } catch (err) {
              if (active()) stop(err.message);
            } finally {
              sending = false;
            }
          };
          part.start();
          timer = setTimeout(() => {
            if (active()) {
              part.stop();
              record();
            }
          }, 2500);
        }
        record();
      } catch (err) {
        if (active()) stop(err.message);
      }
    };
    end.onclick = async () => {
      if(!encoderRoom)return stop();
      end.disabled=true;
      try{await service.stop(encoderRoom.id);resetEncoder()}
      catch(e){toast(esc(e.message))}
      finally{end.disabled=false}
    };
    const leave = () => {if(!encoderRoom)stop()};
    window.addEventListener('pagehide', leave);
    return () => {
      closed = true;
      clearTimeout(refresh);
      window.removeEventListener('pagehide', leave);
      stop();
    };
  },
};
