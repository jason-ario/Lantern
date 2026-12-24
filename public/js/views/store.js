import { allowPreview, mountTrailer } from '../trailers.js';
import { loadingArt } from '../loading.js';
import {mountFeed,mountReplays,signal} from './streams.js';
import { api } from '../api.js';
import { state, released, shelf } from '../state.js';
import { esc, capsule, price, ratingLabel, gameFacts, date, icons, $, $$ } from '../ui.js';
import { go } from '../nav.js';
import { adSlot, fillAds } from '../ads.js';

export function storeBar(active = 'home', q = '') {
  return `<div class="store-bar"><div class="page store-bar-inner">
    <a href="/store" data-link class="${active === 'home' ? 'on' : ''}">Home</a>
    <a href="/search?sort=new" data-link class="${active === 'new' ? 'on' : ''}">Fresh drops</a>
    <a href="/search?demo=1" data-link class="${active === 'demo' ? 'on' : ''}">Try instantly</a>
    <a href="/search?sort=top" data-link class="${active === 'top' ? 'on' : ''}">Top sellers</a>
    <a href="/search?sort=played" data-link class="${active === 'played' ? 'on' : ''}">Most played</a>
    <form class="store-search" role="search" id="storeSearch">
      <input name="q" type="search" placeholder="Search games or genres" value="${esc(q)}" autocomplete="off" aria-label="Search the store">
      <button aria-label="Search">${icons.search}</button>
    </form>
  </div></div>`;
}

export function bindStoreBar(root) {
  $('#storeSearch', root)?.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = new FormData(e.target).get('q').trim();
    go(`/search${q ? `?q=${encodeURIComponent(q)}` : ''}`);
  });
}

function recommendations() {
  const owned = [...state.owned].map((id) => state.byId.get(id)).filter(Boolean);
  const weights = {};
  owned.forEach((g) => g.tags.forEach((t) => { weights[t] = (weights[t] ?? 0) + 1; }));
  const pool = released().filter((g) => !state.owned.has(g.id));
  const pool2 = pool.filter((g) => g.rank?.status === 'promoted' || g.rank?.status === 'new');
  const scored = pool2.map((g) => ({ g, s: g.tags.reduce((t, tag) => t + (weights[tag] ?? 0), 0) + (g.rank?.score ?? 0) / 50 }))
    .sort((a, b) => b.s - a.s);
  const basis = owned.sort((a, b) => b.tags.filter((t) => weights[t] > 1).length - a.tags.filter((t) => weights[t] > 1).length)[0];
  return { basis, games: scored.slice(0, 4).map((x) => x.g) };
}

const pad = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 12h4m-2-2v4m7-1h.01M18 11h.01M7 6h10c3 0 4 3 5 10 .5 4-2 5-5 2l-2-2H9l-2 2c-3 3-5.5 2-5-2C3 9 4 6 7 6Z"/></svg>';
const codeIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m8 6-6 6 6 6m8-12 6 6-6 6"/></svg>';
const cost = g => state.owned.has(g.id) ? 'Owned' : price(g.priceCents);
const tags = g => `<div class="tags">${g.tags.slice(0,4).map(t=>`<span><a data-link href="/search?tag=${encodeURIComponent(t)}">${esc(t)}</a></span>`).join('')}</div>`;

function freshCard(g,i) {
  return `<div class="fresh"><a href="/app/${esc(g.id)}" data-link>
    <div class="cover"><img loading="lazy" alt="" src="${esc(g.media.header)}"><strong>${g.demo?'▶ Instant demo':i<3?'NEW':cost(g)}</strong></div>
    <div class="line"><h3>${esc(g.title)}</h3><b>${cost(g)}</b></div>
    <dl class="gp-facts">${gameFacts(g)}</dl></a>${tags(g)}</div>`;
}
function listRow(g,i) {
  return `<button class="list-row chartRow" data-preview="${esc(g.id)}" aria-pressed="false">
    <small>${i+1}</small><span class="thumb"><img loading="lazy" src="${esc(g.media.header)}" alt=""></span>
    <span>${esc(g.title)}<small>${esc(g.tags.slice(0,4).join(', '))}</small>
    <small>${g.status==='coming_soon'?'Releases '+date(g.releaseDate):ratingLabel(g.rating).label}${g.demo?' · Instant demo':''}</small></span>
    <b>${cost(g)}</b></button>`;
}
function details(panel,g,player,onShot) {
  const shots=g.media.screenshots.slice(0,4);
  panel.innerHTML=`<h2><a data-link href="/app/${esc(g.id)}">${esc(g.title)}</a></h2>
    ${shots.length?`<div class="stills">${shots.map((src,i)=>`<button aria-pressed="false"><img loading="lazy" alt="Screenshot ${i+1}" src="${esc(src)}"></button>`).join('')}</div>`:''}
    <p>${esc(g.shortDescription)}</p>${tags(g)}
    <dl class="gp-facts">${gameFacts(g)}</dl>
    <div class="actions"><a class="lime" href="/app/${esc(g.id)}" data-link>Play game · ${cost(g)}</a>
    ${g.demo?`<a class="plain" href="/play/${esc(g.id)}?demo=1" data-link>Instant demo</a>`:''}</div>`;
  const summary=panel.querySelector('.gp-facts');
  Promise.all(['full',...(g.demo?['demo']:[])].map(e=>api.reviews.list(g.id,'',e))).then(([full,demo])=>{
    if(!summary.isConnected)return;
    if(demo?.rating){
      const label=document.createElement('dt'), value=document.createElement('dd');
      label.textContent='Demo reviews';
      value.textContent=ratingLabel(demo.rating).label+' ('+demo.rating.count.toLocaleString()+')';
      summary.append(label,value);
    }
    const written=r=>r.text?.trim();
    const review=full.reviews.find(written)||demo?.reviews.find(written);
    if(review){
      const quote=document.createElement('blockquote');
      const edition=full.reviews.includes(review)?'Full game':'Demo';
      quote.textContent=`“${review.text.trim()}” — ${review.author.name} · ${edition}`;
      summary.after(quote);
    }
  }).catch(()=>{});
  let selected=-1;
  const buttons=panel.querySelectorAll('.stills button');
  buttons.forEach((b,i)=>b.onclick=()=>{
    selected=selected===i?-1:i;
    buttons.forEach((btn,j)=>btn.setAttribute('aria-pressed',String(j===selected)));
    player.querySelector('.chosenShot')?.remove();
    const video=player.querySelector('video');
    if(selected!==-1){
      const img=new Image();
      img.src=shots[selected]; img.alt=g.title+' gameplay'; img.className='chosenShot';
      player.append(img);
      video?.pause();
    }else if (onShot) video?.play().catch(()=>{});
    onShot?.(selected!==-1);
  });
}


export async function render(root) {
  const feat = shelf('featured').slice();
  const latest = released().sort((a,b)=>b.releaseDate.localeCompare(a.releaseDate));
  if (!feat.length) {
    const trailers = latest.filter(g=>g.media.trailer);
    feat.push(...(trailers.length ? trailers : latest).slice(0,8));
  }
  const fresh = shelf('new').length ? shelf('new') : latest;
  const trending = shelf('trending');
  const tabs = {
    trending: trending.length ? trending : fresh,
    top: shelf('top').slice(0, 8),
    played: shelf('played').slice(0, 8),
    new: fresh.slice(0, 8),
    soon: state.games.filter((g) => g.status === 'coming_soon').sort((a, b) => a.releaseDate.localeCompare(b.releaseDate)),
  };
  const rec = state.owned.size ? recommendations() : {games:[]};
  const topTags = [...new Set(state.games.map(g=>g.tags[0]).filter(Boolean))];
  const welcomeBanner = `<section class="store-welcome" aria-labelledby="welcome-title">
    <div>
      <h1 id="welcome-title">A new way to <span>make, market, and sell</span> your game.</h1>
      <p>Watch creators build games live, try their demos, and play the finished games.</p>
    </div>
    <a href="/creators" data-link>Explore creators <span aria-hidden="true">→</span></a>
  </section>`;
  // Launch state: no games on the shelves yet (e.g. sample content hidden, nothing published).
  if (!released().length) {
    const soon = state.games.filter((g) => g.status === 'coming_soon');
    root.innerHTML = `${storeBar('home')}
    <div class="page store">
      ${welcomeBanner}
      <div id="feed"></div><section class="vg-hero">
        <div>
          <span class="vg-hero-kicker"><i></i>The shelves are being stocked</span>
          <h1>Prompted into existence.<br><em>Playable in one&nbsp;click.</em></h1>
          <p>Vibe-Games is the home of games built with AI, free and paid. The first games are on their way. Made one yourself? Be the first on the shelf.</p>
          <div class="vg-cta">
            <a class="btn btn-buy btn-lg" href="/developers" data-link>Ship your vibe-coded game</a>
            <a class="btn btn-ghost btn-lg" href="/publish" data-link>Open Publish</a>
          </div>
        </div>
        <div class="vg-term" aria-hidden="true">
          <div class="vg-term-h"><span></span><span></span><span></span><small>~/vibe-games</small></div>
          <div class="vg-term-b">
            <div class="ln"><span class="pr">&gt;</span> open the store</div>
            <div class="ln dim">  …stocking shelves</div>
            <div class="ln ok">✓ checkout, cloud saves, offline play ready</div>
            <div class="ln"><span class="pr">&gt;</span> <a href="/developers" data-link>waiting for your game</a><span class="caret"></span></div>
          </div>
        </div>
      </section>
      ${soon.length ? `<section class="block"><div class="sec-h"><h2>Still cooking</h2></div><div class="capsule-grid">${soon.slice(0, 8).map((g) => capsule(g)).join('')}</div></section>` : ''}
    </div>`;
    bindStoreBar(root);
    return mountFeed(root.querySelector("#feed"));
  }

  root.innerHTML = `<div class="page store">
    ${welcomeBanner}
    <div id="feed"></div>
    <div class="prem">
      <section aria-label="Featured Games">
        <div class="heading"><h2>${pad}Featured Games</h2>
          ${feat.length>1?'<div class="steps"><button class="feat-arrow prev" aria-label="Previous game">‹</button><button class="feat-arrow next" aria-label="Next game">›</button></div>':''}</div>
        <div class="stage" id="feat">
          <div class="player"><a id="featMain" href="#" data-link></a><button class="feat-sound" id="featSound" type="button" hidden></button></div>
          <div class="side" id="featSide"></div>
        </div>
        <div class="pips" id="featDots">${feat.length>1?feat.map((g,i)=>`<button data-i="${i}" aria-label="Show ${esc(g.title)}"></button>`).join(''):''}</div>
      </section>
      <div id="past"></div>
      <form class="storebar" role="search" id="storeSearch">
        <a data-link href="/search">All games</a><a data-link href="/search?demo=1">Demos</a><a data-link href="/wishlist">Wishlist</a>
        <label>${icons.search}<input type="search" name="q" placeholder="Search games or genres" aria-label="Search games or genres"></label>
      </form>
      <div class="heading"><h2>Fresh off the prompt</h2><a href="/search?sort=new" data-link>See all</a></div>
      <div class="cards new-grid">${fresh.slice(0,4).map(freshCard).join('')}</div>
      ${rec.games.length?`<div class="heading"><h2>Recommended for you</h2></div><div class="cards">${rec.games.map(g=>`<a data-link href="/app/${esc(g.id)}"><div class="cover"><img loading="lazy" src="${esc(g.media.header)}" alt=""></div><h3>${esc(g.title)}</h3><small>${esc(g.developer?.name||'')} · ${cost(g)}</small><dl class="gp-facts">${gameFacts(g)}</dl></a>`).join('')}</div>`:''}
      <section class="audiences" aria-label="Explore Vibe Games">
        <a href="/search?demo=1" data-link><h2>${pad}Gamers</h2><p>Try a demo, tell the creator what you liked and follow the game through launch.</p><b>Play a demo →</b></a>
        <a href="/broadcast" data-link><h2>${signal}Streamers</h2><p>Stream your build, get ideas from chat and invite viewers to play the latest version.</p><b>Start vibe streaming →</b></a>
        <a href="/publish" data-link><h2>${codeIcon}Game developers</h2><p>Show off your trailer, gather demo reviews and sell your game from its store page.</p><b>List your game →</b></a>
      </section>
      ${adSlot()}
      ${topTags.length ? `<nav class="tags genres" aria-label="Browse by genre">
        ${topTags.map(t=>`<a href="/search?tag=${encodeURIComponent(t)}" data-link>${esc(t)}</a>`).join('')}
      </nav>` : ''}
      <div class="heading"><h2><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 18l7-7 4 4 9-9m-7 0h7v7"/></svg>Trending games</h2></div>
      <div class="chartTabs tabs">${Object.entries({trending:'Trending',top:'Top sellers',played:'Most played',new:'New releases',soon:'Still cooking'}).map(([k,v])=>`<button data-tab="${k}">${v}</button>`).join('')}</div>
      <div class="charts"><div id="tabList"></div><aside class="desktopDetail detailPreview" id="tabPreview"></aside></div>
    </div>
  </div>`;

  bindStoreBar(root);
  fillAds(root);
  const stopReplays=mountReplays(root.querySelector('#past'));
  const stopFeed=mountFeed(root.querySelector("#feed"));

  // --- featured carousel ---
  // A game with a trailer plays it (muted until the viewer turns sound on) in place of the
  // banner, and the carousel waits for it to finish instead of moving on after 7 seconds.
  let viewingShot=false, fi = 0, timer = null, hovering = false, video = null, muted = true;
  let stopFeatured, stopChart, inView = false;
  const previews = allowPreview();
  const soundBtn = $('#featSound', root);
  const paintSound = () => {
    soundBtn.hidden = !video;
    soundBtn.innerHTML = muted ? icons.soundOff : icons.soundOn;
    soundBtn.setAttribute('aria-label', muted ? 'Turn trailer sound on' : 'Mute trailer');
    soundBtn.title = muted ? 'Sound on' : 'Mute';
  };
  const stopVideo = () => { if (!feat.length) return; stopFeatured?.(); stopFeatured = null; video = null; $('#featMain', root)?.classList.remove('has-video'); paintSound(); };
  const showFeat = (i) => {
    fi = (i + feat.length) % feat.length;
    const g = feat[fi];
    viewingShot=false;
    const main = $('#featMain', root);
    stopVideo();
    main.href = `/app/${g.id}`;
    // Nothing is printed over the picture: featured art carries its own logo, and the title
    // and description sit in the side panel. Games without featured art show their banner.
    const art = g.media.featured ?? g.media.hero;
    main.setAttribute('aria-label', g.title);
    main.style.backgroundImage = `url('${art}')`;
    main.innerHTML = '';
    loadingArt(main, art);
    if (g.media.trailer && previews) {
      const v = document.createElement('video');
      Object.assign(v, { poster: art, muted, playsInline: true, className: 'feat-video' });
      // Attributes as well as properties: iOS Safari and some Chromium builds only allow
      // muted autoplay when the attributes are present.
      if (muted) v.setAttribute('muted', '');
      v.setAttribute('playsinline', '');
      v.setAttribute('aria-hidden', 'true');
      // If the trailer can't play (missing file, unsupported codec, autoplay blocked, a stalled
      // download), keep the banner and resume the carousel instead of sitting on a black frame.
      v.addEventListener('ended', () => { if (video === v) { showFeat(fi + 1); auto(); } });
      main.prepend(v); main.classList.add('has-video');
      video = v;
      clearInterval(timer);
      stopFeatured = mountTrailer(v, g.media.trailer, {
        onFailure() { if (video === v) { stopVideo(); auto(); } },
      });
    }
    paintSound();
    details($('#featSide',root),g,main,chosen=>{
      viewingShot=chosen;
      soundBtn.hidden=chosen||!video;
      auto();
    });
    $$('#featDots button',root).forEach((b,j)=>b.setAttribute('aria-current',String(j===fi)));
  };
  // Images rotate every 7s (not while hovered); a trailer moves on when it ends.
  const auto = () => { clearInterval(timer); if (inView && !document.hidden && !viewingShot && !hovering && !video && feat.length > 1) timer = setInterval(() => showFeat(fi + 1), 7000); };
  const observer = new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    auto();
  });
  if (feat.length) {
    observer.observe($('#feat', root));
    document.addEventListener('visibilitychange', auto);
    showFeat(0); auto();
    $('#feat', root).addEventListener('mouseenter', () => { hovering = true; clearInterval(timer); });
    $('#feat', root).addEventListener('mouseleave', () => { hovering = false; auto(); });
    $('.feat-arrow.prev', root)?.addEventListener('click', () => { showFeat(fi - 1); auto(); });
    $('.feat-arrow.next', root)?.addEventListener('click', () => { showFeat(fi + 1); auto(); });
    $('#featDots', root).onclick = (e) => { if (e.target.dataset.i) { showFeat(+e.target.dataset.i); auto(); } };
    soundBtn.onclick = () => {
      muted = !muted;
      if (video) { video.muted = muted; if (video.paused) video.play().catch(() => {}); }
      paintSound();
    };
  }

  const list=$('#tabList',root), detail=$('#tabPreview',root);
  const narrow=matchMedia('(max-width:880px)');
  let active;
  function positionDetail(){
    if(!active)return;
    if(narrow.matches)active.after(detail);
    else list.after(detail);
  }
  function choose(row){
    if(!row||row===active)return;
    active?.setAttribute('aria-pressed','false');
    active=row;
    row.setAttribute('aria-pressed','true');
    const g=state.byId.get(row.dataset.preview);
    positionDetail();
    detail.hidden=false;
    stopChart?.();
    detail.innerHTML=`<div class="player">${g.media.trailer?`<video controls muted playsinline preload="none" poster="${esc(g.media.hero)}"></video>`:`<img src="${esc(g.media.hero)}" alt="">`}</div><div class="side"></div>`;
    // Row hover changes rapidly. Let the visitor start a preview explicitly.
    stopChart = g.media.trailer ? mountTrailer(detail.querySelector('video'), g.media.trailer, { autoplay: false }) : null;
    details(detail.lastElementChild,g,detail.firstElementChild);
  }
  function showTab(k){
    $$('.chartTabs button',root).forEach(b=>{
      b.classList.toggle('on',b.dataset.tab===k);
      b.setAttribute('aria-pressed',String(b.dataset.tab===k));
    });
    list.after(detail);
    stopChart?.(); stopChart = null;
    detail.hidden=true;
    detail.replaceChildren();
    list.innerHTML=tabs[k].map(listRow).join('')||'<p>No games in this chart yet.</p>';
    choose(list.querySelector('[data-preview]'));
  }
  $('.chartTabs',root).onclick=e=>{if(e.target.dataset.tab)showTab(e.target.dataset.tab)};
  for(const event of ['mouseover','focusin','click'])list.addEventListener(event,e=>{
    if(event==='mouseover'&&!matchMedia('(hover:hover)').matches)return;
    choose(e.target.closest('[data-preview]'));
  });
  narrow.addEventListener('change',positionDetail);
  showTab('trending');
  return () => {
    narrow.removeEventListener('change', positionDetail);
    document.removeEventListener('visibilitychange', auto);
    observer.disconnect();
    stopChart?.(); stopFeed(); stopReplays(); clearInterval(timer); stopVideo();
  };
}
