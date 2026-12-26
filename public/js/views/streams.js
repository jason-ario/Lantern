import { mountTrailer } from '../trailers.js';
import {passActions,badge} from '../passes.js';
import {portrait,followButton,refreshChannels,showCreators} from '../channels.js';
import { samples } from '../stream-samples.js';
function previews(){
  const config=state.site.streams;
  if(!(config?.previews??state.site.demoVisible))return [];
  return [...samples].sort((a,b)=>Number(b.id===config?.lead)-Number(a.id===config?.lead));
}
async function directory(){
  const result=await service.directory();
  state.site.streams=result.settings;
  return result.rooms;
}
import { api } from '../api.js';
import { openCheckout } from './checkout.js';
import { state, onChange, released } from '../state.js';
import { esc, capsule, toast, price } from '../ui.js';
const service = api.streams;
const categories = [
  'Game development',
  'Gameplay',
  'Vibe coding',
  'Art & animation',
  'Playtesting',
];
const options = categories.map((c) => `<option>${esc(c)}</option>`).join('');
const titleLink = (r) =>
  state.byId.has(r.game)
    ? `<a href="/app/${esc(r.game)}" data-link>${esc(state.byId.get(r.game)?.title)} →</a>`
    : '';
const card = (r,replay=false) =>
  `<a class="streamCard" href="/watch/${replay?"replay-":""}${r.id}" data-link><div>${state.byId.has(r.game) ? `<img src="${esc(state.byId.get(r.game)?.media.header)}" alt="">` : ''}<strong class="${replay?"past":""}">${replay?"REPLAY":"● LIVE"}</strong></div><b>${esc(r.title)}</b><small>${esc(r.creator)} · ${esc(r.category)}${r.category==='Gameplay' ? ` · ${esc(state.byId.get(r.game)?.title || '')}` : ''}</small></a>`;
const start =
  '<a href="/broadcast" class="btn btn-play" data-link>Start vibe streaming</a>';
const empty = `<p>No one is broadcasting right now. <a href="/creators" data-link>Explore creators →</a></p>`;
function poll(root, id, preview = false) {
  const video = root.querySelector('video'),
    chat = root.querySelector('.chatLog'),
    status = root.querySelector('.liveStatus');
  const viewer=preview?'':crypto.randomUUID();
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
        const { segment, chat: rows, locked, viewers, member } = await service.poll(id, seq,viewer);
        if (closed) return;
        if (segment) {
          pending = segment;
          seq = segment.seq;
          if (!video.src || video.ended) play();
        }
        if (chat) {
          const actions=root.querySelector('.passActions');
          if(member && actions?.querySelector('.passJoin')){
            actions.querySelector('.passJoin').outerHTML=`<a href="/profile?passes" data-link>${badge} Active</a>`;
            toast('You received a Vibe Pass for this channel!');
          }
          const count=root.querySelector('.watchCount');
          if(count)count.textContent=viewers+' watching';
          const input=root.querySelector('form input');
          if(input){input.disabled=locked;input.placeholder=locked?'Chat paused':'Send a message'}
          const html = rows
            .map((row) => `<p><time>${row.time?new Date(row.time).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"}):""}</time> ${row.member?badge:""} <b>${esc(row.name)}</b> ${esc(row.text)}${row.giftable?` <button type="button" data-chat-gift="${esc(row.id)}" data-name="${esc(row.name)}" aria-label="Gift a Pass to ${esc(row.name)}">Gift a Pass</button>`:''}</p>`)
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
const art = r => r.art === 0 ? '<img src="/premiere/1.jpg" alt="Good Boy gameplay">' : `<span class="scene scene${r.art}"></span>`;
// Update the offer without replacing the video or interrupting chat.
function mountGameOffer(root, id, stream) {
  const offer = root.querySelector('.streamGame');
  if (!id || !offer) return;
  function render() {
    const game = state.byId.get(id);
    if (!game || game.unlisted || game.listing !== 'live') {
      offer.replaceChildren();
      return;
    }
    let action = '<span class="muted">Coming soon</span>';
    if (game.status === 'released' && game.version) {
      action = state.owned.has(id)
        ? `<a class="btn btn-play" href="/play/${esc(id)}" data-link>Play now</a>`
        : `<button class="btn btn-buy">${game.priceCents ? 'Buy · ' + price(game.priceCents) : 'Add to library · Free'}</button>`;
    }
    offer.innerHTML = `<a href="/app/${esc(id)}" data-link>
      <img src="${esc(game.media.header)}" alt="">
      <span><b>${esc(game.title)}</b><small class="muted">${esc(game.developer?.name || '')}</small></span>
    </a>${action}`;
    const buy = offer.querySelector('button');
    if (buy && game.priceCents && state.features.streamerShare) {
      const disclosure = document.createElement('small');
      disclosure.className = 'muted';
      disclosure.textContent = 'The streamer may earn a commission on this purchase.';
      offer.querySelector('span').append(disclosure);
    }
    if (buy) buy.onclick = async () => {
      buy.disabled = true;
      try { await openCheckout(game, { stream }); }
      finally { buy.disabled = false; }
    };
  }
  render();
  return onChange(render);
}

function watchLayout(box,r,sample=false){
  const game=state.byId.get(r.game);
  const url=location.href;
  const media=sample&&r.art?`<div class="teaser">${art(r)}</div>`:
    `<video controls muted playsinline ${sample?'loop poster="/premiere/1.jpg"':'autoplay'}></video>`;
  box.innerHTML=`<section class="watchMain">
    <div class="watchVideo">${media}</div>
    ${sample ? '' : '<div class="streamGame"></div>'}
    <div class="watchInfo">
      <div class="watchFace">${portrait({...r,name:r.creator,image:game?.media.cover})}<small class="liveStatus">${sample?'PREVIEW':'LIVE'}</small></div>
      <div class="watchDetails"><h2>${esc(r.creator)}</h2><h1>${esc(r.title)}</h1>
      ${sample?`<div>${r.name}</div>`:''}<div class="prem-tags">${[r.category,...(game?.tags||[])].slice(0,5).map(t=>`<span>${esc(t)}</span>`).join('')}</div></div>
      <div class="watchActions">${r.mine?'':followButton({id:sample?r.id:r.channelId,following:r.following})}
      ${sample?'':'<small class="watchCount"></small>'}
      <div class="passActions"></div><button class="btn btn-sm" id="shareRoom">Copy link</button>
      ${!sample&&(r.mine||state.creator.admin)?'<button class="btn" id="endRoom">End stream</button>':''}</div>
    </div>
    <div class="watchAbout"><h3>About ${esc(game?.title || r.creator)}</h3>
      <p>${sample?'This is a sample broadcast for '+r.name+'.':esc(game?.shortDescription||r.category)}</p>
      <a href="/live" data-link>Explore vibe streams →</a></div>
  </section>
  <aside class="airChat">
    <header><button aria-label="Collapse chat" aria-expanded="true">⇥</button><b>${sample?'Sample chat':'Stream chat'}</b></header>
    <div class="chatLog" role="log"></div>
    <div class="chatWelcome">${sample?'Chat is available during live broadcasts.':'Welcome to '+esc(r.creator)+'’s chat.'}</div>
    ${sample?'':state.user?'<form><input autocomplete="off" aria-label="Chat message" maxlength="280" required placeholder="Send a message"><button class="btn btn-play">Chat</button></form>':'<a data-link href="/profile">Sign in to chat</a>'}
  </aside>`;
  if(!r.mine)passActions(box.querySelector('.passActions'),sample?r.id:r.channelId,r.creator,sample?null:r.id);
  if(sample){
    const lines=[
      ['mossy','Is that the courtyard from the first level?'],
      ['devkai','I love how Bicho stops to look back.'],
      ['luna','What happens if the ball rolls down the steps?'],
      ['orbitlab','That would be a fun way to find a hidden path.']
    ];
    box.querySelector('.chatLog').innerHTML=(r.art===0?lines:[['devkai','What are you using for the lighting?'],['mossy','Would love to try this build.']])
      .map(([name,message],i)=>`<p><time>0:${12+i*6}</time> <b>${name}</b> ${message}</p>`).join('');
  }
  const toggle=box.querySelector('.airChat button');
  toggle.onclick=()=>{
    const hidden=box.classList.toggle('chatClosed');
    toggle.setAttribute('aria-expanded',String(!hidden));
    toggle.setAttribute('aria-label',hidden?'Expand chat':'Collapse chat');
    toggle.textContent=hidden?'⇤':'⇥';
  };
  box.querySelector('#shareRoom').onclick=async e=>{
    const button=e.currentTarget;
    try{await navigator.clipboard.writeText(url);button.textContent='Copied'}
    catch{prompt('Copy stream link',url)}
  };
  refreshChannels();
}

function previewCard(r) {
  return `<a class="streamCard" href="/watch/${r.id}" data-link><div>${art(r)}<strong>● PREVIEW</strong></div><b>${r.title}</b><small>${r.creator} · ${r.category}</small></a>`;
}
export function mountFeed(root,onlyDeck=false) {
  let stop,closed=false,index=0,rooms=[],last='',timer;
  function show(){
    stop?.();
    root.replaceChildren();
    if(!rooms.length) return;
    const preview=rooms[0].art!==undefined;
    const r=rooms[index];
    const game=state.byId.get(r.game);
    const url='/watch/'+encodeURIComponent(r.id);
    const others=rooms.filter(s=>s!==r).slice(0,4);
    const at=n=>rooms[(index+n+rooms.length)%rooms.length];
    function flank(n){
      const s=at(n),image=state.byId.get(s.game)?.media.header;
      return `<button class="wing ${n<0?'left':'right'} depth${Math.abs(n)}" data-step="${n}" aria-label="Preview ${esc(s.title)}">
        ${preview?art(s):image?`<img alt="" src="${esc(image)}">`:`<span>${esc(s.creator)}</span>`}</button>`;
    }
    const visual=!preview?'<video muted playsinline></video>':
      r.art===0?'<video controls muted playsinline loop poster="/premiere/1.jpg"></video>':art(r);
    const nav=rooms.length>1;
    root.innerHTML=`<section aria-label="Featured vibe streams" aria-roledescription="carousel" class="streamDeck" tabindex="0">
      ${nav?`<button class="deckArrow prev" data-step="-1" aria-label="Previous stream">‹</button>
        ${rooms.length>=4?flank(-2)+flank(2):''}${flank(-1)+flank(1)}
        <button class="deckArrow next" data-step="1" aria-label="Next stream">›</button>`:''}
      <div class="airhero">
        <div class="teaser">${visual}<strong>● ${preview?'PREVIEW':'LIVE'}</strong>${preview&&r.art?`<a href="${url}" data-link aria-label="Watch ${esc(r.title)}"><i>▶</i></a>`:''}</div>
        <div class="prem-side" aria-live="polite">
          <div class="streamBy">${portrait({...r,name:r.creator,image:game?.media.cover})}<div><b>${esc(r.creator)}</b>
            <small>${preview?r.name:game?titleLink(r):esc(r.category)}</small></div></div>
          <div class="prem-tags">${[r.category,...(game?.tags||[]),...(r.art===0?['Dogs','Story Rich']:[])].slice(0,2).map(t=>`<span>${esc(t)}</span>`).join('')}</div>
          <h1>${esc(r.title)}</h1><a href="${url}" class="btn btn-play" data-link>▶ &nbsp;Watch now</a>
        </div>
      </div></section>
      <div class="prem-pips">${nav?rooms.map((s,i)=>`<button data-show="${i}" aria-current="${r===s}" aria-label="Show ${esc(s.title)}"></button>`).join(''):''}</div>
      ${!onlyDeck&&others.length?`<div class="sec-h"><h2>${signal}Building live</h2><a href="/live" data-link>All vibe streams</a></div>
      <div class="streamGrid">${others.map(item=>preview?previewCard(item):card(item)).join('')}</div>`:''}`;
    if(!preview){root.querySelector('.teaser video').controls=true;stop=poll(root,r.id,true)}
    else if (r.art === 0) stop = mountTrailer(root.querySelector('.teaser video'), '/premiere/trailer.mp4');
    const deck=root.querySelector('.streamDeck');
    function move(n){
      if(!nav)return;
      index=(index+n+rooms.length)%rooms.length;
      show();
      root.querySelector('.streamDeck').focus({preventScroll:true});
    }
    deck.onkeydown=e=>{
      if(e.target.tagName==='VIDEO')return;
      if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();move(e.key==='ArrowRight'?1:-1)}
    };
    let startX;
    deck.ontouchstart=e=>startX=e.touches[0].clientX;
    deck.ontouchend=e=>{const dx=startX-e.changedTouches[0].clientX;if(Math.abs(dx)>60)move(Math.sign(dx))};
    root.querySelectorAll('[data-step],[data-show]').forEach(b=>b.onclick=()=>{
      move(b.dataset.show!==undefined?Number(b.dataset.show)-index:Number(b.dataset.step));
    });
  }

  async function load() {
    try {
      rooms = await directory();
    } catch {
      rooms = [];
    }
    if (closed) return;
    if(!rooms.length) rooms=previews();
    const key = 'rooms:' + rooms.map((r) => r.id).join();
    if (last !== key) {
      last = key;
      index = 0;
      show();
    }
    timer = setTimeout(load, 5000);
  }
  rooms=previews();
  if(rooms.length){last="rooms:"+rooms.map(r=>r.id).join();show()}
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
  let stopOffer;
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
      <h1>${esc(r.title)}</h1><div class="streamGame"></div>${r.canRemove?'<button class="btn" data-remove>Remove replay</button>':''}</div>`;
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
    stopOffer = mountGameOffer(root, r.game, 'replay-' + r.id);
    root.querySelector('[data-remove]')?.addEventListener('click',async()=>{
      if(!confirm('Permanently remove this replay?'))return;
      try{await service.removeReplay(id);if(!closed)location.href='/live'}catch(e){toast(esc(e.message))}
    });
    play(1);
  }).catch(e=>{if(!closed)root.textContent=e.message});
  return ()=>{closed=true;stopOffer?.();root.querySelector('video')?.pause()};
}

export const live = {
  render(root) {
    root.innerHTML = `<div class="page livePage"><div id="feed"></div><div class="sec-h"><h2>Vibe Streaming</h2>${start}</div><select aria-label="Categories"><option value="">All categories</option>${state.user ? ' <option value="following">Following</option>' : ''}${options}</select><div id="rooms"><div class="loading-row" role="status" aria-label="Loading streams"></div></div><div id="past"></div></div>`;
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
          : previews().length && !filter.value
            ? `<h2>Stream previews</h2><div class="streamGrid">${previews().map(previewCard).join('')}</div>`
            : empty;
    }
    async function load() {
      try {
        rooms = await directory();
        paint();
      } catch {
        list.textContent = 'Unable to load streams.';
      }
      if (!closed) timer = setTimeout(load, 10000);
    }
    const stopFeed=mountFeed(root.querySelector('#feed'),true);
    const stopReplays=mountReplays(root.querySelector('#past'),100);
    filter.onchange = paint;
    load();
    return () => {
      closed = true;
      stopFeed();stopReplays();
      clearTimeout(timer);
    };
  },
};
export const creators = {
  render(root, [id], query) {
    const only=query.has('following');
    const games = state.games.filter((g) => !id || g.developer?.id === id);
    const studios = [
      ...new Map(
        games.filter((g) => g.developer).map((g) => [g.developer.id, g]),
      ).values(),
    ];
    root.innerHTML = `<section class="page livePage"><h1>${esc(id ? games[0]?.developer.name || 'Creator unavailable' : 'Creators')}</h1>
 <p>Make, promote and sell your game. Stream your build, invite players to test a demo and share the finished game with your audience.</p>
 <div class="airActions">${start}<a class="btn" href="/dashboard" data-link>Creator dashboard</a><a class="btn" href="/publish" data-link>Publish a game</a><a class="btn" href="/developers" data-link>Creator guide & SDK</a></div>
 ${!id?`<div class="sec-h"><h2>Channels</h2></div>
 <div class="channelTabs"><a href="/creators" data-link aria-current="${!only}">All creators</a><a href="/creators?following=1" data-link aria-current="${only}">Following</a></div>
 <div id="creatorFollowing" data-only="${only}"></div>`:''}
 <div id="airChannels"></div>
 ${only?'':`<div class="sec-h"><h2>${id ? 'Games' : 'Studios'}</h2></div>
 <div class="capsule-grid">${id ? games.map((g) => capsule(g)).join('') : studios.map((g) => `<a data-link href="/creators/${encodeURIComponent(g.developer.id)}"><img style="width:100%;border-radius:12px" src="${esc(g.media.header)}" alt=""><h3>${esc(g.developer.name)}</h3></a>`).join('')}</div>`}</section>`;
    if(!id)showCreators();
    const target = root.querySelector('#airChannels');
    if(only)return;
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
    const sample=previews().find(r=>r.id===id);

    if(id.startsWith('replay-'))return replayPage(root,id.slice(7));
    const box = document.createElement('div');
    box.className = 'airRoom watching';
    box.innerHTML='<div class="loading-row" role="status" aria-label="Loading stream"></div>';
    root.append(box);
    if (sample) {
      watchLayout(box, sample, true);
      const player = box.querySelector('video');
      return player ? mountTrailer(player, '/premiere/trailer.mp4') : undefined;
    }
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
        watchLayout(box,r);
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
        const stopOffer = mountGameOffer(box, r.game, r.id);
        const stopVideo = poll(box, id);
        stop = () => { stopOffer?.(); stopVideo(); };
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
 <a href="/dashboard" data-link>Creator dashboard →</a>
 <div class="sourceModes" role="group" aria-label="Broadcast source">
 <button data-source="browser">Share screen</button>
 <button data-source="encoder">OBS / Streaming software</button></div>
 <p id="sourceHelp"></p><form class="airForm">
 <input name="title" aria-label="Stream title" required maxlength="100" placeholder="What are you streaming?">
 <select name="category" aria-label="Category">${options}</select>
 <select name="game" aria-label="Game" aria-describedby="gameHelp"><option value="">No linked game</option></select>
 <small class="muted" id="gameHelp"></small>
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
      form.elements.category.disabled = form.elements.game.disabled = active;
      end.hidden = !active;
    }
    const { category, game } = form.elements;
    let mine = [];
    function updateGames() {
      const gameplay = category.value === 'Gameplay';
      const previous = game.value;
      game.required = gameplay;
      game.replaceChildren(new Option(gameplay ? 'Choose the game you’re playing' : 'No linked game', ''));
      const games = gameplay ? released().filter(g => g.version) : mine;
      for (const g of games.sort((a,b) => a.title.localeCompare(b.title))) {
        game.add(new Option(g.developer?.name ? `${g.title} — ${g.developer.name}` : g.title, g.id));
      }
      if (games.some(g => g.id === previous)) game.value = previous;
      root.querySelector('#gameHelp').textContent = gameplay
        ? games.length ? `Viewers can buy directly from your stream and replay. Earn ${Math.round(state.features.streamerShare * 100)}% of net sales on other publishers’ games.` : 'There are no released games in the store yet.'
        : 'Playing a game? Choose Gameplay to link any released store game.';
    }
    category.onchange = updateGames;
    updateGames();
    api.creator.games().then(games => {
      mine = games.filter(g => g.mine && state.games.some(v => v.id === g.id));
      if (category.value !== 'Gameplay') updateGames();
    }).catch(() => {});
    let stream,
      id,
      timer,
      rec,
      closed = false,
      run = 0;
    const modes=root.querySelectorAll('[data-source]');
    const intro=root.querySelector('#sourceHelp'), submit=form.querySelector('button');
    const setup=root.querySelector('.encoderSetup');
    const policyState=state.site.streams??(state.site.streams={});
    let external=false, encoderRoom=null, refresh, configured=false, revision=0;
    function selectMode(encoder){
      const policy=state.site.streams||{};
      const blocked=(encoder?policy.encoder:policy.browser)===false;
      form.elements.save.closest('label').hidden=policy.recording===false;
      if(policy.recording===false)form.elements.save.checked=false;
      external=encoder;
      modes.forEach(b=>b.setAttribute('aria-pressed',String((b.dataset.source==='encoder')===encoder)));
      form.elements.mic.parentElement.hidden=external;
      video.hidden=external;
      submit.textContent=external?'Get stream key':'Share screen and start';
      submit.disabled=blocked||(external&&!configured);
      intro.textContent=blocked?'An admin has paused new streams from this source.':!external?'Choose a window to share. Hide private details before you start. Viewers will see a short delay.':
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
        Object.assign(policyState,state.settings);
        selectMode(external);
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
    selectMode(state.site.streams?.browser===false&&state.site.streams?.encoder===true);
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
      const details = {...Object.fromEntries(new FormData(form)), save:form.elements.save.checked};
      serviceDisabled(true);
      const active = () => n === run && !closed;
      try {
        if(external){
          const room=await service.start({...details,encoder:true});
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
        const room = await service.start(details);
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
                if(details.save&&!saving)status.textContent="Live · Replay storage full or unavailable. Further video will not be saved.";
                service
                  .poll(room.id, seq)
                  .then((r) => {
                    if (active())
                      root.querySelector('.chatLog').innerHTML = r.chat
                        .map(
                          (m) => `<p>${m.member?badge:""} <b>${esc(m.name)}</b> ${esc(m.text)}</p>`,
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
