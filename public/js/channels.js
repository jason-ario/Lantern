import {api} from './api.js';
import {state} from './state.js';
import {esc,toast} from './ui.js';
let channels=[],revision=0,lastUser,compact=false;
const mobile=matchMedia('(max-width:900px)');
try{compact=localStorage.getItem('vg:compact')==='1'}catch{}
export function portrait(c){
  const name=c.name||c.creator;
  const art=c.art===0?'/premiere/1.jpg':c.image;
  return `<span class="channelFace" aria-hidden="true">${art?`<img src="${esc(art)}" alt="">`:c.art?`<span class="scene scene${c.art}"></span>`:esc(name.slice(0,2).toUpperCase())}</span>`;
}
function row(c){
  const href=c.room?'/watch/'+encodeURIComponent(c.room):c.studio?'/creators/'+encodeURIComponent(c.studio):'/creators?following=1';
  const label=c.live?'Live':c.preview?'Preview':'Offline';
  return `<a data-link href="${href}" class="channelRow" title="${esc(c.name)} · ${label}">
    ${portrait(c)}<span><b>${esc(c.name)}</b><small>${esc(c.category==='Gameplay'&&c.game?c.game:c.category||c.game||'Offline')}</small></span>
    <em class="${c.live?'now':''}">${label}</em></a>`;
}
export function followButton(c){
  if(!state.user)return '<a class="btn btn-play" data-link href="/profile">Sign in to follow</a>';
  return `<button class="btn btn-play followChannel" data-channel="${esc(c.id)}" aria-pressed="${!!c.following}">${c.following?'✓ Following':'♡ Follow'}</button>`;
}
function paint(){
  const rail=document.querySelector('#channelRows');
  const following=channels.filter(c=>c.following);
  const available=channels.filter(c=>!c.following);
  const live=available.filter(c=>c.live);
  const more=available.filter(c=>!c.live).sort((a,b)=>Number(!!b.preview)-Number(!!a.preview));
  const section=(label,items)=>items.length?`<h3>${label}</h3>${items.slice(0,6).map(row).join('')}`:'';
  const html=`<a class="railTitle" data-link href="/creators?following=1">Following <span>${following.length}</span></a>
    ${following.slice(0,6).map(row).join('')||'<p>Follow creators to see them here.</p>'}
    ${following.length>6?'<a class="railAll" href="/creators?following=1" data-link>Show all →</a>':''}
    ${section('Live channels',live)}${section('Suggested creators',more)}
    <a class="railAll" data-link href="/creators">Explore creators →</a>
    ${state.creator.admin?'<a class="railAll" data-link href="/admin?tab=streams">Streaming admin →</a>':''}`;
  if(rail&&rail.innerHTML!==html)rail.innerHTML=html;
  const grid=document.querySelector('#creatorFollowing');
  if(grid){
    const only=grid.dataset.only==='true';
    const entries=only?following:channels;
    grid.innerHTML=entries.map(c=>`<article>${row(c)}${followButton(c)}</article>`).join('')||
      `<p>${only?'You haven’t followed anyone yet.':'No channels available.'}</p>`;
  }
  for(const b of document.querySelectorAll('button[data-channel]')){
    const c=channels.find(x=>x.id===b.dataset.channel);
    if(c){b.setAttribute('aria-pressed',String(c.following));b.textContent=c.following?'✓ Following':'♡ Follow'}
  }
}
export async function refreshChannels(){
  const n=++revision;
  try{
    const data=await api.streams.channels();
    if(n!==revision)return;
    channels=data;paint();
  }catch{if(n===revision)paint()}
}
export function showCreators(){paint();refreshChannels()}
export function installRail(){
  const rail=document.querySelector('#creatorRail'),toggle=document.querySelector('#railToggle');
  const open=document.querySelector('#openRail');
  function update(drawer=false){
    document.body.classList.toggle('railCompact',compact);
    document.body.classList.toggle('railOpen',drawer);
    const expanded=mobile.matches?drawer:!compact;
    toggle.setAttribute('aria-label',expanded?'Collapse channels':'Expand channels');
    toggle.setAttribute('aria-expanded',expanded);
    open.setAttribute('aria-expanded',drawer);
  }
  update();
  mobile.addEventListener('change',()=>update());
  toggle.onclick=()=>{if(!mobile.matches){compact=!compact;try{localStorage.setItem('vg:compact',compact?'1':'0')}catch{}}update()};
  open.onclick=()=>update(!document.body.classList.contains('railOpen'));
  document.querySelector('#railShade').onclick=()=>update();
  document.addEventListener('keydown',e=>{if(e.key==='Escape')update()});
  document.addEventListener('click',async e=>{
    if(e.target.closest('a[data-link]'))update();
    const b=e.target.closest('button[data-channel]');
    if(!b)return;
    b.disabled=true;
    try{
      await api.streams.followChannel(b.dataset.channel,b.getAttribute('aria-pressed')!=='true');
      await refreshChannels();
    }catch(err){toast(esc(err.message))}
    finally{b.disabled=false}
  });
  setInterval(()=>{if(!document.hidden&&rail.offsetWidth)refreshChannels()},15000);
}
export function syncRail(){
  if(lastUser!==state.user?.id){channels=[];lastUser=state.user?.id;paint()}
  refreshChannels();
}
