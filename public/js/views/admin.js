import {samples} from '../stream-samples.js';
// Admin console (/admin): review queue, reports, games, orders & refunds,
// accounts, creators, site settings and the email outbox.
import { api } from '../api.js';
import { state, applyUserState, loadCatalog } from '../state.js';
import { esc, toast, modal, date, ago, bytes, price, hours, vibeChips } from '../ui.js';
import { go } from '../nav.js';

const TABS = [['queue', 'Review queue'], ['reports', 'Reports'], ['games', 'Games'], ['streams','Vibe Streaming'], ['reviews','Player reviews'], ['orders', 'Orders & refunds'], ['accounts', 'Accounts'], ['creators', 'Creators'], ['settings', 'Settings'], ['outbox', 'Email outbox']];
const LISTING = { pending: 'Awaiting review', live: 'Live', rejected: 'Changes requested', removed: 'Taken down' };
const listingPill = (l) => `<span class="lst lst-${esc(l)}">${esc(LISTING[l] ?? l)}</span>`;
const REASONS = { broken: 'Doesn’t work', malware: 'Malware / suspicious', stolen: 'Stolen content', offensive: 'Offensive', misleading: 'Misleading store page', spam: 'Spam', other: 'Other' };

// Small "note" dialog used for approve / reject / takedown.
function withNote(title, { required = false, label = 'Note to the creator', cta = 'Confirm', danger = false } = {}) {
  return new Promise((resolve) => {
    modal(`<form class="confirm"><h3>${esc(title)}</h3>
      <label class="f"><span>${esc(label)}${required ? '' : ' <small>optional</small>'}</span><textarea name="note" rows="4" ${required ? 'required' : ''}></textarea></label>
      <div class="co-actions"><button type="button" class="btn btn-ghost" data-close>Cancel</button><button class="btn ${danger ? 'btn-danger' : 'btn-buy'}">${esc(cta)}</button></div></form>`, {
      onMount(el, close) {
        el.querySelector('[data-close]').onclick = () => { close(); resolve(null); };
        el.querySelector('form').onsubmit = (e) => { e.preventDefault(); const v = e.target.note.value.trim(); if (required && !v) return; close(); resolve(v); };
      },
    });
  });
}

async function renderQueue(el) {
  const q = await api.admin.queue();
  const card = (g) => `<article class="adm-card">
    <div class="adm-art" style="background-image:url('${esc(g.media?.header ?? '')}')"></div>
    <div class="adm-main">
      <h4>${esc(g.title)} ${listingPill(g.listing)}</h4>
      <div class="muted small">by ${esc(g.creator?.name ?? '—')} ${g.creator?.email ? `· ${esc(g.creator.email)}` : ''} · submitted ${ago(g.submittedAt)} · v${esc(g.version?.version ?? '?')} · ${bytes(g.version?.sizeBytes ?? 0)} · ${price(g.priceCents)}</div>
      <p>${esc(g.shortDescription)}</p>
      <div class="adm-tags">${(g.tags ?? []).map((t) => `<span class="genre">${esc(t)}</span>`).join('')} ${vibeChips(g.builtWith, { max: 5, size: 'sm' })}</div>
    </div>
    <div class="adm-actions">
      <a class="btn btn-ghost btn-sm" href="/app/${esc(g.id)}" data-link>Store page</a>
      <a class="btn btn-ghost btn-sm" href="/play/${esc(g.id)}" data-link>Play it</a>
      <button class="btn btn-ghost btn-sm" data-g="${esc(g.id)}" data-act="reject">Request changes</button>
      <button class="btn btn-play btn-sm" data-g="${esc(g.id)}" data-act="approve">Approve</button>
    </div>
  </article>`;
  const upd = (u) => `<article class="adm-card">
    <div class="adm-art" style="background-image:url('${esc(u.media?.header ?? '')}')"></div>
    <div class="adm-main">
      <h4>${esc(u.title)} <span class="lst lst-pending">Update ${esc(u.currentVersion ?? '')} → ${esc(u.version)}</span></h4>
      <div class="muted small">by ${esc(u.creator?.name ?? '—')} · ${ago(u.submittedAt)} · ${u.fileCount} files · ${bytes(u.sizeBytes)}</div>
      <p class="adm-notes">${esc(u.notes)}</p>
    </div>
    <div class="adm-actions">
      <button class="btn btn-ghost btn-sm" data-playv="${esc(u.id)}" data-game="${esc(u.gameId)}">Play this build</button>
      <button class="btn btn-ghost btn-sm" data-v="${esc(u.id)}" data-act="reject">Request changes</button>
      <button class="btn btn-play btn-sm" data-v="${esc(u.id)}" data-act="approve">Approve update</button>
    </div>
  </article>`;
  el.innerHTML = `
    <h3 class="adm-h">New games <span class="count">${q.games.length}</span></h3>
    ${q.games.map(card).join('') || '<p class="muted">Nothing waiting. 🎉</p>'}
    <h3 class="adm-h">Updates <span class="count">${q.updates.length}</span></h3>
    ${q.updates.map(upd).join('') || '<p class="muted">No updates waiting.</p>'}`;
  el.onclick = async (e) => {
    const b = e.target.closest('[data-act]');
    const pv = e.target.closest('[data-playv]');
    if (pv) { sessionStorage.setItem('vibe.reviewVersion', JSON.stringify({ gameId: pv.dataset.game, versionId: pv.dataset.playv })); go(`/play/${pv.dataset.game}`); return; }
    if (!b) return;
    const approve = b.dataset.act === 'approve';
    const note = await withNote(approve ? 'Approve and go live?' : 'What should the creator change?', { required: !approve, cta: approve ? 'Approve' : 'Send back' });
    if (note === null) return;
    try {
      if (b.dataset.g) await api.admin.gameAction(b.dataset.g, b.dataset.act, note);
      else await api.admin.versionAction(b.dataset.v, b.dataset.act, note);
      toast(approve ? 'Approved and live' : 'Sent back to the creator', { kind: 'ok' });
      await loadCatalog(); renderQueue(el);
    } catch (err) { toast(esc(err.message), { kind: 'error' }); }
  };
}

async function renderReports(el, status = 'open') {
  const rows = await api.admin.reports(status);
  el.innerHTML = `<div class="adm-filter">${['open', 'resolved', 'dismissed', 'all'].map((s) => `<button data-st="${s}" class="${s === status ? 'on' : ''}">${s[0].toUpperCase() + s.slice(1)}</button>`).join('')}</div>
    ${rows.map((r) => `<article class="adm-card slim">
      <div class="adm-main">
        <h4>${r.type === 'game' ? 'Game' : r.review?.edition==='demo'?'Demo review':'Full game review'} · <a href="/app/${esc(r.game.id)}" data-link>${esc(r.game.title)}</a> <span class="lst lst-pending">${esc(REASONS[r.reason] ?? r.reason)}</span></h4>
        <div class="muted small">${ago(r.createdAt)} · reported by ${esc(r.reporter?.name ?? 'guest')} · ${esc(r.status)}</div>
        ${r.details ? `<p>${esc(r.details)}</p>` : ''}
        ${r.review ? `<blockquote>${r.review.up ? '👍' : '👎'} ${esc(r.review.author ?? '')}: ${esc(r.review.text || '(no text)')}</blockquote>` : ''}
      </div>
      ${r.status === 'open' ? `<div class="adm-actions"><button class="btn btn-ghost btn-sm" data-rep="${esc(r.id)}" data-act="dismiss">Dismiss</button><button class="btn btn-danger btn-sm" data-rep="${esc(r.id)}" data-act="remove">${r.type === 'game' ? 'Take game down' : 'Delete review'}</button></div>` : ''}
    </article>`).join('') || '<p class="muted">No reports here.</p>'}`;
  el.onclick = async (e) => {
    const f = e.target.closest('[data-st]'); if (f) { renderReports(el, f.dataset.st); return; }
    const b = e.target.closest('[data-rep]'); if (!b) return;
    try { await api.admin.resolveReport(b.dataset.rep, b.dataset.act); toast('Report resolved', { kind: 'ok' }); await loadCatalog(); renderReports(el, status); } catch (err) { toast(esc(err.message), { kind: 'error' }); }
  };
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const statTile = (n, label, sub = '') => `<div class="adm-stat"><b>${n}</b><span>${esc(label)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;

// One game's numbers, with players per day for the last 30 days.
async function showGameStats(id) {
  let s;
  try { s = await api.admin.gameStats(id); } catch (err) { toast(esc(err.message), { kind: 'error' }); return; }
  const pct = (n, of) => (of ? `${Math.round((n / of) * 100)}%` : '—');
  const dayName = (d) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  const max = Math.max(1, ...s.daily.map((d) => d.players));
  const tip = (d) => `${dayName(d.day)}: ${plural(d.players, 'player')} · ${plural(d.plays, 'play')} · ${hours(d.seconds)}`;
  const played = s.daily.filter((d) => d.plays).reverse();
  modal(`<div class="adm-lib">
      <div class="adm-lib-head"><div><h3>${esc(s.title)}: stats</h3><div class="muted small">${s.lastPlayedAt ? `Last played ${esc(ago(s.lastPlayedAt).toLowerCase())}` : 'Nobody has played this yet'}${s.ownPlays ? ` · ${plural(s.ownPlays, 'play')} by you or its creator not counted` : ''}</div></div><button type="button" class="btn btn-ghost btn-sm" data-close>Close</button></div>
      <div class="adm-stats adm-stats-3">
        ${statTile(s.players, 'Players', `${s.players24h} today · ${s.players7d} this week`)}
        ${statTile(s.playingNow, 'Playing now')}
        ${statTile(s.plays, 'Times played')}
        ${statTile(hours(s.seconds), 'Total playtime')}
        ${statTile(s.players ? hours(s.avgSeconds) : '—', 'Average per player')}
        ${statTile(pct(s.returning, s.players), 'Came back', 'played on 2 or more days')}
      </div>
      <section class="adm-days"><h4>Players per day <small>last 30 days</small></h4>
        <div class="adm-days-tip muted small" aria-live="polite">${played.length ? 'Point at or tap a day to see its numbers.' : 'No plays in the last 30 days.'}</div>
        <div class="adm-days-plot"><span class="adm-days-max">${max}</span>${s.daily.map((d) => `<button type="button" data-tip="${esc(tip(d))}" aria-label="${esc(tip(d))}"><i style="height:${(d.players / max) * 100}%"></i></button>`).join('')}</div>
        <div class="adm-days-x"><span>${esc(dayName(s.daily[0].day))}</span><span>Today</span></div>
        ${played.length ? `<details><summary class="muted small">Show as a table</summary><table class="adm-table"><thead><tr><th>Day</th><th>Players</th><th>Plays</th><th>Playtime</th></tr></thead><tbody>${played.map((d) => `<tr><td>${esc(dayName(d.day))}</td><td>${d.players}</td><td>${d.plays}</td><td>${hours(d.seconds)}</td></tr>`).join('')}</tbody></table></details>` : ''}
      </section>
      <table class="adm-table adm-facts"><tbody>
        <tr><th>In libraries</th><td>${plural(s.owners, 'account')}</td></tr>
        <tr><th>Only played the demo</th><td>${plural(s.demoOnly, 'player')}</td></tr>
        <tr><th>Wishlists</th><td>${s.wishlists}</td></tr>
        <tr><th>Reviews</th><td>${s.reviews.total ? `${s.reviews.total} · ${pct(s.reviews.up, s.reviews.total)} positive` : 'None yet'}</td></tr>
        <tr><th>Sales</th><td>${s.sales.count ? `${s.sales.count} · ${price(s.sales.grossCents)}` : 'None'}${s.sales.refunds ? ` · ${s.sales.refunds} refunded` : ''}</td></tr>
        <tr><th>Plays with an error</th><td>${s.plays ? `${s.errorPlays} of ${s.plays}` : '—'}</td></tr>
      </tbody></table>
    </div>`, {
    cls: 'modal-wide',
    onMount(el, close) {
      el.querySelector('[data-close]').onclick = close;
      const out = el.querySelector('.adm-days-tip'), idle = out.textContent;
      const plot = el.querySelector('.adm-days-plot');
      const show = (e) => { const b = e.target.closest('[data-tip]'); if (b) out.textContent = b.dataset.tip; };
      plot.addEventListener('pointerover', show); plot.addEventListener('focusin', show); plot.addEventListener('click', show);
      plot.addEventListener('pointerleave', () => { out.textContent = idle; });
    },
  });
}

const GAME_SORTS = [['newest', 'Newest'], ['players', 'Most players'], ['time', 'Most playtime'], ['today', 'Most played today']];
const SORT_KEY = { players: (g) => g.plays.players, time: (g) => g.plays.seconds, today: (g) => g.plays.players24h };
async function renderGames(el, q = '', sort = 'newest') {
  const [rows, t] = await Promise.all([api.admin.games(q), api.admin.playTotals()]);
  if (SORT_KEY[sort]) rows.sort((a, b) => SORT_KEY[sort](b) - SORT_KEY[sort](a)); // ties keep the newest-first order
  el.innerHTML = `<div class="adm-stats adm-stats-ro">
      ${statTile(t.playingNow, 'Playing now')}
      ${statTile(t.players24h, 'Players today', 'last 24 hours')}
      ${statTile(t.players7d, 'Players this week', 'last 7 days')}
      ${statTile(t.players, 'Players all time', plural(t.plays, 'play'))}
      ${statTile(hours(t.seconds), 'Total playtime')}
    </div>
    <p class="muted small">All games together. Your own plays, and creators playing their own games, aren’t counted.</p>
    <div class="adm-filter">${GAME_SORTS.map(([k, l]) => `<button type="button" data-sort="${k}" class="${k === sort ? 'on' : ''}">${l}</button>`).join('')}</div>
    <form class="adm-search" id="gSearch"><input name="q" placeholder="Search games" value="${esc(q)}"><button class="btn btn-ghost btn-sm">Search</button></form>
    <table class="adm-table"><thead><tr><th>Game</th><th>Status</th><th>Creator</th><th>Players</th><th>Playtime</th><th>Last played</th><th>Sales</th><th>Reports</th><th></th></tr></thead><tbody>
    ${rows.map((g) => `<tr>
      <td><a href="/app/${esc(g.id)}" data-link><b>${esc(g.title)}</b></a>${g.sample ? ' <span class="sample-pill">Sample</span>' : ''}<div class="muted small">v${esc(g.version?.version ?? '—')} · ${price(g.priceCents)}</div></td>
      <td>${listingPill(g.listing)}${g.pinned ? ' <span class="lst lst-pinned">Featured</span>' : ''}${g.needsFix ? '<div class="muted small">Many recent plays hit errors</div>' : ''}</td>
      <td>${esc(g.creator?.name ?? (g.sample ? 'Sample content' : '—'))}<div class="muted small">${esc(g.creator?.email ?? '')}</div></td>
      <td>${g.plays.players ? `<b>${g.plays.players}</b><div class="muted small">${plural(g.plays.plays, 'play')}${g.plays.players24h ? ` · ${g.plays.players24h} today` : ''}</div>` : '<span class="muted small">None yet</span>'}${g.plays.playingNow ? `<div><span class="lst lst-live">${g.plays.playingNow} playing now</span></div>` : ''}</td>
      <td>${g.plays.seconds ? hours(g.plays.seconds) : '<span class="muted small">—</span>'}</td>
      <td>${g.plays.lastPlayedAt ? ago(g.plays.lastPlayedAt) : '<span class="muted small">—</span>'}</td>
      <td>${g.sales.count}${g.sales.refunds ? ` <span class="muted small">(${g.sales.refunds} refunded)</span>` : ''}</td>
      <td>${g.openReports || ''}</td>
      <td class="adm-row-actions"><button class="btn btn-ghost btn-sm" data-stats="${esc(g.id)}">Stats</button> ${g.pinned ? `<button class="btn btn-ghost btn-sm" data-g="${esc(g.id)}" data-act="unfeature">Stop featuring</button> ` : g.canPin ? `<button class="btn btn-ghost btn-sm" data-g="${esc(g.id)}" data-act="feature">Feature on home page</button> ` : ''}${g.listing === 'live' ? `<button class="btn btn-danger btn-sm" data-g="${esc(g.id)}" data-act="takedown">Take down</button>` : g.listing === 'removed' ? `<button class="btn btn-ghost btn-sm" data-g="${esc(g.id)}" data-act="restore">Restore</button>` : `<button class="btn btn-play btn-sm" data-g="${esc(g.id)}" data-act="approve">Approve</button>`}</td>
    </tr>`).join('')}</tbody></table>`;
  el.querySelector('#gSearch').onsubmit = (e) => { e.preventDefault(); renderGames(el, e.target.q.value.trim(), sort); };
  el.onclick = async (e) => {
    const st = e.target.closest('[data-stats]'); if (st) { showGameStats(st.dataset.stats); return; }
    const so = e.target.closest('[data-sort]'); if (so) { renderGames(el, q, so.dataset.sort); return; }
    const b = e.target.closest('[data-act]'); if (!b) return;
    const note = b.dataset.act === 'takedown' ? await withNote('Take this game off the store?', { label: 'Reason (kept in the moderation log)', cta: 'Take down', danger: true }) : '';
    if (note === null) return;
    try { await api.admin.gameAction(b.dataset.g, b.dataset.act, note); toast({ feature: 'Featured first on the home page', unfeature: 'Removed from the home page carousel' }[b.dataset.act] ?? 'Done', { kind: 'ok' }); await loadCatalog(); renderGames(el, q, sort); } catch (err) { toast(esc(err.message), { kind: 'error' }); }
  };
}

async function renderOrders(el, q = '') {
  const rows = await api.admin.orders(q);
  el.innerHTML = `<form class="adm-search" id="oSearch"><input name="q" placeholder="Order id, buyer email or game id" value="${esc(q)}"><button class="btn btn-ghost btn-sm">Search</button></form>
    <table class="adm-table"><thead><tr><th>Order</th><th>Game</th><th>Buyer</th><th>Amount</th><th>Status</th><th></th></tr></thead><tbody>
    ${rows.map((o) => `<tr>
      <td class="mono">${esc(o.id)}<div class="muted small">${date(o.paidAt ?? o.createdAt)} · ${esc(o.provider)}</div></td>
      <td>${esc(o.title)}</td>
      <td>${esc(o.buyer?.name ?? '—')}<div class="muted small">${esc(o.buyer?.email ?? 'guest')}</div>
        ${o.streamer ? `<div class="small">Via ${esc(o.streamer.name)} · ${o.referral ? 'Referral link' : esc(o.streamTitle) + (o.replay ? ' (replay)' : ' (live)')}</div>` : ''}</td>
      <td>${price(o.amountCents)}${o.taxCents ? ` <span class="muted small">+ ${price(o.taxCents)} tax</span>` : ''}</td>
      <td>${o.status === 'refunded' ? `<span class="lst lst-removed">Refunded</span><div class="muted small">by ${esc(o.refundedBy ?? '')}</div>` : `<span class="lst lst-live">${esc(o.status)}</span>`}</td>
      <td class="adm-row-actions">${o.status === 'paid' ? `<button class="btn btn-ghost btn-sm" data-refund="${esc(o.id)}">Refund</button>` : ''}</td>
    </tr>`).join('') || '<tr><td colspan="6" class="muted">No paid orders yet.</td></tr>'}</tbody></table>`;
  el.querySelector('#oSearch').onsubmit = (e) => { e.preventDefault(); renderOrders(el, e.target.q.value.trim()); };
  el.onclick = async (e) => {
    const b = e.target.closest('[data-refund]'); if (!b) return;
    const reason = await withNote('Refund this order?', { label: 'Reason', cta: 'Refund', danger: true });
    if (reason === null) return;
    try { await api.admin.refund(b.dataset.refund, reason); toast('Refunded. The buyer has been emailed.', { kind: 'ok' }); renderOrders(el, q); } catch (err) { toast(esc(err.message), { kind: 'error' }); }
  };
}

const ACCOUNT_FILTERS = [['all', 'All'], ['active', 'Active'], ['inactive', 'Inactive'], ['unconfirmed', 'Unconfirmed'], ['creators', 'Creators']];
async function renderAccounts(el, filter = 'all', q = '') {
  const { summary: s, foundVia: fv, users, matched } = await api.admin.accounts(filter, q);
  const tile = (n, label, sub = '', f = '') => `<button type="button" class="adm-stat${f === filter ? ' on' : ''}" ${f ? `data-f="${f}"` : 'disabled'}><b>${n}</b><span>${esc(label)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</button>`;
  el.innerHTML = `<div class="adm-stats">
      ${tile(s.total, 'Accounts set up', s.newThisWeek ? `+${s.newThisWeek} this week` : 'none new this week', 'all')}
      ${tile(s.active30d, 'Active', `last ${s.activeDays} days · ${s.active7d} this week · ${s.active24h} today`, 'active')}
      ${tile(s.inactive, 'Inactive', `no visit in ${s.activeDays}+ days`, 'inactive')}
      ${tile(s.unconfirmed, 'Unconfirmed email', `${s.verified} confirmed`, 'unconfirmed')}
      ${tile(s.creators, 'Creators', 'active creator accounts', 'creators')}
    </div>
    <section class="adm-found"><h3>Where players found us</h3>
      ${fv.answered ? `<p class="muted small">${fv.answered} of ${s.total} accounts answered. The question is optional and was added in December 2026.</p>
      <ul>${fv.sources.map((x) => { const pct = Math.round((x.count / fv.answered) * 100); return `<li><span>${esc(x.label)}</span><i><b style="width:${pct}%"></b></i><em>${x.count} · ${pct}%</em></li>`; }).join('')}</ul>
      ${fv.notes.length ? `<p class="muted small">“Somewhere else” answers: ${fv.notes.map(esc).join(' · ')}</p>` : ''}` : '<p class="muted small">No answers yet. New players can answer this when they sign up.</p>'}
    </section>
    <div class="adm-filter">${ACCOUNT_FILTERS.map(([k, l]) => `<button data-f="${k}" class="${k === filter ? 'on' : ''}">${l}</button>`).join('')}</div>
    <form class="adm-search" id="aSearch"><input name="q" placeholder="Search name, username or email" value="${esc(q)}"><button class="btn btn-ghost btn-sm">Search</button></form>
    <p class="muted small">${matched} account${matched === 1 ? '' : 's'} shown, most recently active first. “Active” means signed in and used the site in the last ${s.activeDays} days.</p>
    <table class="adm-table"><thead><tr><th>Account</th><th>Status</th><th>Last active</th><th>Joined</th><th>Library</th><th>Playtime</th><th>Role</th><th></th></tr></thead><tbody>
    ${users.map((u) => `<tr>
      <td><b>${esc(u.name)}</b>${u.username ? ` <span class="muted small">@${esc(u.username)}</span>` : ''}<div class="muted small">${esc(u.email ?? '(no email)')}${u.google ? ' · Google' : ''}</div></td>
      <td>${u.active ? '<span class="lst lst-live">Active</span>' : '<span class="lst lst-removed">Inactive</span>'}${u.verified ? '' : '<div><span class="lst lst-pending">Email not confirmed</span></div>'}</td>
      <td>${u.lastActiveAt ? `${ago(u.lastActiveAt)}<div class="muted small">${date(u.lastActiveAt)}</div>` : '—'}</td>
      <td>${u.memberSince ? date(u.memberSince) : '—'}</td>
      <td>${u.games ? `${u.games} game${u.games === 1 ? '' : 's'}` : '<span class="muted small">—</span>'}</td>
      <td>${u.playtimeSeconds ? hours(u.playtimeSeconds) : '<span class="muted small">—</span>'}</td>
      <td>${[u.admin ? 'Admin' : '', u.creator === 'active' ? 'Creator' : u.creator === 'suspended' ? 'Creator (suspended)' : ''].filter(Boolean).join('<br>') || '<span class="muted small">Player</span>'}</td>
      <td class="adm-row-actions"><button class="btn btn-ghost btn-sm" data-acct="${esc(u.id)}">Library</button></td>
    </tr>`).join('') || '<tr><td colspan="8" class="muted">No accounts match.</td></tr>'}</tbody></table>`;
  el.querySelector('#aSearch').onsubmit = (e) => { e.preventDefault(); renderAccounts(el, filter, e.target.q.value.trim()); };
  el.onclick = (e) => {
    const a = e.target.closest('[data-acct]'); if (a) { showAccountLibrary(a.dataset.acct); return; }
    const f = e.target.closest('[data-f]'); if (f) renderAccounts(el, f.dataset.f, q);
  };
}

const HOW = { purchase: 'Bought', developer: 'Creator’s own game', demo: 'Demo only', refunded: 'Refunded' };
async function showAccountLibrary(id) {
  let d;
  try { d = await api.admin.account(id); } catch (err) { toast(esc(err.message), { kind: 'error' }); return; }
  const { user: u, totals: t, library } = d;
  const how = (x) => x.owned
    ? `${esc(HOW[x.source] ?? x.source)}${x.source === 'purchase' && x.pricePaidCents != null ? ` · ${price(x.pricePaidCents)}` : ''}${x.acquiredAt ? `<div class="muted small">${date(x.acquiredAt)}</div>` : ''}`
    : `<span class="muted small">${esc(HOW[x.source] ?? 'Not owned')}</span>`;
  modal(`<div class="adm-lib">
      <div class="adm-lib-head"><div><h3>${esc(u.name)}’s library</h3><div class="muted small">${esc(u.email ?? '')}${u.memberSince ? ` · joined ${date(u.memberSince)}` : ''}</div></div><button type="button" class="btn btn-ghost btn-sm" data-close>Close</button></div>
      <div class="adm-stats">
        <div class="adm-stat"><b>${t.owned}</b><span>Games owned</span></div>
        <div class="adm-stat"><b>${hours(t.playtimeSeconds)}</b><span>Total playtime</span><small>${t.sessions} session${t.sessions === 1 ? '' : 's'}</small></div>
        <div class="adm-stat"><b>${t.lastPlayedAt ? esc(ago(t.lastPlayedAt)) : '—'}</b><span>Last played</span></div>
      </div>
      <table class="adm-table"><thead><tr><th>Game</th><th>How they got it</th><th>Playtime</th><th>Sessions</th><th>Last played</th><th>Achievements</th></tr></thead><tbody>
      ${library.map((x) => `<tr>
        <td><a href="/app/${esc(x.gameId)}" data-link data-close-link><b>${esc(x.title)}</b></a>${x.listing !== 'live' ? ` ${listingPill(x.listing)}` : ''}</td>
        <td>${how(x)}</td>
        <td>${x.playtimeSeconds ? hours(x.playtimeSeconds) : '<span class="muted small">Not played</span>'}</td>
        <td>${x.sessions || '—'}</td>
        <td>${x.lastPlayedAt ? `${ago(x.lastPlayedAt)}<div class="muted small">${date(x.lastPlayedAt)}</div>` : '—'}</td>
        <td>${x.achievements.total ? `${x.achievements.unlocked}/${x.achievements.total}` : '—'}</td>
      </tr>`).join('') || '<tr><td colspan="6" class="muted">No games yet.</td></tr>'}</tbody></table>
    </div>`, {
    cls: 'modal-wide',
    onMount(el, close) {
      el.querySelector('[data-close]').onclick = close;
      el.querySelectorAll('[data-close-link]').forEach((a) => a.addEventListener('click', close));
    },
  });
}

async function renderCreators(el) {
  const rows = await api.admin.creators();
  el.innerHTML = `<table class="adm-table"><thead><tr><th>Creator</th><th>Since</th><th>Games</th><th>Payouts</th><th>Status</th><th></th></tr></thead><tbody>
    ${rows.map((c) => `<tr>
      <td><b>${esc(c.name)}</b><div class="muted small">${esc(c.email ?? '')}</div></td>
      <td>${c.since ? date(c.since) : '—'}</td>
      <td>${c.games.map((g) => `<a href="/app/${esc(g.id)}" data-link>${esc(g.title)}</a> ${listingPill(g.listing)}`).join('<br>') || '—'}</td>
      <td>${c.payoutsReady ? '<span class="lst lst-live">Ready</span>' : '<span class="muted small">Not set up</span>'}</td>
      <td>${c.creator === 'active' ? '<span class="lst lst-live">Active</span>' : '<span class="lst lst-removed">Suspended</span>'}</td>
      <td class="adm-row-actions">${c.creator === 'active' ? `<button class="btn btn-ghost btn-sm" data-c="${esc(c.id)}" data-act="suspend">Suspend</button>` : `<button class="btn btn-ghost btn-sm" data-c="${esc(c.id)}" data-act="reinstate">Reinstate</button>`}</td>
    </tr>`).join('') || '<tr><td colspan="6" class="muted">No creators yet.</td></tr>'}</tbody></table>`;
  el.onclick = async (e) => {
    const b = e.target.closest('[data-c]'); if (!b) return;
    try { await api.admin.creatorAction(b.dataset.c, b.dataset.act); toast('Updated', { kind: 'ok' }); renderCreators(el); } catch (err) { toast(esc(err.message), { kind: 'error' }); }
  };
}

async function renderSettings(el) {
  const s = await api.admin.settings();
  el.innerHTML = `<section class="panel">
      <h3>Game review</h3>
      <p class="muted small">When on, new games and updates from creators wait in the review queue before players see them. Admins’ own uploads always go live straight away.</p>
      <div class="seg" id="apprSeg">${[[true, 'Review everything'], [false, 'Go live instantly']].map(([v, l]) => `<button type="button" data-appr="${v}" class="${s.requireApproval === v ? 'on' : ''}">${l}</button>`).join('')}</div>
    </section>
    <section class="panel">
      <h3>Sample content</h3>
      <p class="muted small">The fictional demo games and their reviews. Hide them for launch, preview them yourself, or show them to everyone.</p>
      <div class="seg" id="demoSeg">${[['off', 'Hidden'], ['admins', 'Admins only'], ['everyone', 'Everyone']].map(([v, l]) => `<button type="button" data-demo="${v}" class="${s.demoContent === v ? 'on' : ''}">${l}</button>`).join('')}</div>
    </section>`;
  el.onclick = async (e) => {
    const a = e.target.closest('[data-appr]'); const d = e.target.closest('[data-demo]');
    if (!a && !d) return;
    try {
      const r = await api.admin.saveSettings(a ? { requireApproval: a.dataset.appr === 'true' } : { demoContent: d.dataset.demo });
      applyUserState(r.state); await loadCatalog(); toast('Saved', { kind: 'ok' }); renderSettings(el);
    } catch (err) { toast(esc(err.message), { kind: 'error' }); }
  };
}

function confirmDialog(title, body, cta) {
  return new Promise((resolve) => {
    modal(`<div class="confirm"><h3>${esc(title)}</h3><p class="muted">${body}</p>
      <div class="co-actions"><button type="button" class="btn btn-ghost" data-no>Cancel</button><button type="button" class="btn btn-buy" data-yes>${esc(cta)}</button></div></div>`, {
      onMount(el, close) {
        el.querySelector('[data-no]').onclick = () => { close(); resolve(false); };
        el.querySelector('[data-yes]').onclick = () => { close(); resolve(true); };
      },
    });
  });
}

async function renderOutbox(el) {
  const [rows, u] = await Promise.all([api.admin.outbox(), api.admin.unverified()]);
  const btnLabel = u.running ? `Sending… ${u.running.sent + u.running.failed}/${u.running.total}` : `Resend verification to all unconfirmed accounts (${u.pending})`;
  const disabled = !u.emailEnabled || !!u.running || !u.pending;
  el.innerHTML = `<section class="panel">
      <h3>Unconfirmed accounts <span class="count">${u.count}</span></h3>
      <p class="muted small">${!u.emailEnabled
        ? 'Email isn’t set up on this server yet (no <code>RESEND_API_KEY</code>), so this button is off. Set the key on your host and redeploy first.'
        : 'Sends each unconfirmed account a fresh 48-hour confirmation link. Everyone gets it at most once, so pressing it again only reaches people it missed or new sign-ups.'}</p>
      <button class="btn btn-buy" id="bulkVerify" ${disabled ? 'disabled' : ''}>${esc(btnLabel)}</button>
      ${u.count ? `<details class="adm-mail"><summary class="muted small">Show accounts</summary><table class="adm-table"><thead><tr><th>Account</th><th>Signed up</th><th>Bulk link</th></tr></thead><tbody>
        ${u.users.map((x) => `<tr><td><b>${esc(x.name)}</b><div class="muted small">${esc(x.email)}</div></td><td>${x.memberSince ? ago(x.memberSince) : '—'}</td><td>${x.bulkSentAt ? `Sent ${ago(x.bulkSentAt)}` : '<span class="muted small">Not yet</span>'}</td></tr>`).join('')}
      </tbody></table></details>` : ''}
    </section>
    <h3 class="adm-h">Email outbox</h3>
    <p class="muted small">The last emails the site sent (or, without a Resend key, would have sent). Useful for checking templates and finding verification links while testing.</p>
    ${rows.map((m) => `<details class="adm-mail"><summary><b>${esc(m.subject)}</b> <span class="muted small">to ${esc(m.to)} · ${ago(m.createdAt)} · ${esc(m.status)}</span></summary><pre>${esc(m.text)}</pre>${m.error ? `<p class="muted small">Error: ${esc(m.error)}</p>` : ''}</details>`).join('') || '<p class="muted">No emails yet.</p>'}`;
  if (u.running) setTimeout(() => { if (el.isConnected && el.querySelector('#bulkVerify')) renderOutbox(el).catch(() => {}); }, 3000);
  const b = el.querySelector('#bulkVerify');
  b.onclick = async () => {
    const ok = await confirmDialog(`Email ${u.pending} unconfirmed account${u.pending === 1 ? '' : 's'}?`, 'Each one gets a fresh link to confirm their email. Older links keep working until they expire.', 'Send links');
    if (!ok) return;
    b.disabled = true;
    try {
      const r = await api.admin.resendUnverified();
      toast(r.queued ? `Sending ${r.queued} confirmation email${r.queued === 1 ? '' : 's'}. Results show up below.` : 'Everyone has already been sent a link.', { kind: 'ok' });
      setTimeout(() => renderOutbox(el).catch(() => {}), 1500);
    } catch (err) { b.disabled = false; toast(esc(err.message), { kind: 'error' }); }
  };
}

async function renderStreaming(el){
  const data=await api.admin.streams();
  const {policy:p,configured}=data;
  const toggle=(key,text)=>`<label><input type="checkbox" name="${key}" ${p[key]?'checked':''}> ${text}</label>`;
  const options=(pairs,value)=>pairs.map(([k,title])=>`<option value="${k}" ${value===k?'selected':''}>${esc(title)}</option>`).join('');
  el.innerHTML=`<section class="streamAdmin">
    <div class="adm-stats"><div class="adm-stat"><b id="liveTotal"></b>Live now</div><div class="adm-stat"><b id="waitTotal"></b>Connecting</div><div class="adm-stat"><b id="archiveTotal"></b>Replays</div><div class="adm-stat"><b id="bytesTotal"></b>Replay storage</div></div>
    <form class="streamSettings">
      <section class="panel"><h3>Broadcast access</h3>
        ${toggle('browser','Screen sharing')}${toggle('encoder','OBS and streaming software')}${toggle('recording','Allow creators to save replays')}
        <small>Encoder gateway ${configured?'configured':'not configured'}. Changes apply to new sessions.</small>
      </section>
      <section class="panel"><h3>Homepage previews</h3>
        <label>Show sample streams<select name="audience">${options([['inherit','Use sample game setting'],['everyone','Everyone'],['admins','Admins only'],['off','Off']],p.audience)}</select></label>
        <label>First preview<select name="lead">${options(samples.map(s=>[s.id,s.name]),p.lead)}</select></label>
        <small>Live broadcasts take priority. With previews off, Featured Games leads when nobody is live.</small>
      </section>
      <button class="btn btn-play">Save settings</button><a data-link href="/store">View homepage →</a>
    </form>
    <div class="sec-h"><h2>Broadcasts</h2><button class="btn btn-sm" data-refresh>Refresh</button></div>
    <div id="activeRooms"></div>
    <h2>Recorded replays</h2><p class="muted">Replays expire after seven days. Hiding a replay keeps it until its original expiration date.</p>
    <div id="archives"></div>
  </section>`;
  const form=el.querySelector('form');
  let closed=false,busy=false;
  function draw(d){
    const q=s=>el.querySelector(s);
    const n=d.sessions.filter(r=>r.live).length;
    q('#liveTotal').textContent=n;
    q('#waitTotal').textContent=d.sessions.length-n;
    q('#archiveTotal').textContent=d.replays.length;
    q('#bytesTotal').textContent=bytes(d.used)+' / '+bytes(d.maxBytes);
    const action=(key,label,danger=false)=>`<button class="btn btn-sm ${danger?'btn-danger':'btn-ghost'}" data-command="${key}">${label}</button>`;
    const open=new Set([...el.querySelectorAll('details[open]')].map(det=>det.closest('article').dataset.id));
    const live=d.sessions.map(r=>`<article class="adm-card slim" data-id="${r.id}">
      <div class="adm-main"><h4>${esc(r.title)} ${r.featured?'★ Featured':''}</h4><span>${esc(r.creator)} · ${r.encoder?'OBS / RTMP':'Browser'} · ${r.status}${r.saving?' · Recording':''}</span>
      ${r.live?`<details ${open.has(r.id)?'open':''}><summary>Chat (${r.chat.length}) ${r.locked?'· Paused':''}</summary>
        ${r.chat.map(m=>`<p><b>${esc(m.name)}</b> ${esc(m.text)} <button class="btn btn-sm" data-command="removeMessage" data-message="${m.id}">Remove</button></p>`).join('')}</details>`:''}</div>
      <div class="adm-actions">${r.live?`<a class="btn btn-sm" data-link href="/watch/${r.id}">Watch</a>${action(r.featured?'unfeature':'feature',r.featured?'Unfeature':'Feature first')}${action(r.locked?'unlock':'lock',r.locked?'Resume chat':'Pause chat')}`:''}
        ${action('stop',r.live?'End stream':r.encoder?'Revoke key':'Cancel session',true)}</div></article>`).join('');
    const past=d.replays.map(r=>`<article class="adm-card slim" data-id="${r.id}"><div class="adm-main"><h4>${esc(r.title)}</h4>
      ${esc(r.creator)} · ${r.hidden?'Hidden':r.visible?'Public':'Unavailable'} · ${bytes(r.bytes)} · Expires ${date(new Date(r.expires).toISOString())}</div>
      <div class="adm-actions">${r.visible?`<a class="btn btn-sm" data-link href="/watch/replay-${r.id}">Watch</a>`:''}
      ${action(r.hidden?'restore':'hide',r.hidden?'Restore':'Hide')}${action('delete','Delete',true)}</div></article>`).join('');
    q('#activeRooms').innerHTML=live||'<p class="muted">No active broadcasts or pending keys.</p>';
    q('#archives').innerHTML=past||'<p class="muted">No saved replays.</p>';
  }
  draw(data);
  async function refresh(){
    if(closed||busy)return;
    busy=true;
    try{const d=await api.admin.streams();if(!closed)draw(d)}
    catch(e){toast(esc(e.message))}
    finally{busy=false}
  }
  form.onsubmit=async e=>{
    e.preventDefault();
    const f=form.elements;
    const btn=form.querySelector('button');
    btn.disabled=true;
    try{
      applyUserState(await api.admin.streamSettings({browser:f.browser.checked,encoder:f.encoder.checked,recording:f.recording.checked,audience:f.audience.value,lead:f.lead.value}));
      toast('Streaming settings saved',{kind:'ok'});
    }catch(err){toast(esc(err.message))}
    finally{btn.disabled=false}
  };
  el.onclick=async e=>{
    if(e.target.closest('[data-refresh]'))return refresh();
    const btn=e.target.closest('[data-command]');
    if(!btn)return;
    const id=btn.closest('article').dataset.id,cmd=btn.dataset.command;
    if(cmd==='stop'&&!confirm('End this session, revoke its key and discard any recording in progress?'))return;
    if(cmd==='delete'&&!confirm('Permanently delete this replay?'))return;
    btn.disabled=true;
    try{
      if(cmd==='delete')await api.streams.removeReplay(id);
      else await api.admin.moderateStream(id,cmd,btn.dataset.message);
      await refresh();
    }catch(err){toast(esc(err.message))}
    finally{btn.disabled=false}
  };
  const interval=setInterval(()=>{if(!document.hidden&&!el.querySelector('details[open]'))refresh()},10000);
  return ()=>{closed=true;clearInterval(interval)};
}

async function renderPlayerReviews(el){
  el.innerHTML=`<form class="reviewSearch"><select aria-label="Review edition" name="edition"><option value="">All editions</option><option value="demo">Demo</option><option value="full">Full game</option></select>
    <input type="search" name="q" aria-label="Find player reviews" placeholder="Game, player or review"><button class="btn btn-play">Search</button></form><div id="reviewResults"></div>`;
  const form=el.querySelector('form'),results=el.querySelector('#reviewResults');
  let offset=0,ticket=0;
  async function load(){
    const n=++ticket;
    try{
      const {rows,total}=await api.admin.reviews(form.elements.edition.value,form.elements.q.value,offset);
      if(n!==ticket)return;
      if(!rows.length&&offset){offset=0;return load()}
      results.innerHTML=`<p>${total} player reviews</p>${rows.map(r=>`<article class="adm-card slim"><div class="adm-main">
        <h4><a data-link href="/app/${encodeURIComponent(r.game)}">${esc(r.title)}</a> · ${r.edition==='demo'?'Demo':'Full game'}</h4>
        <small>${esc(r.name)} · ${date(r.date)} · ${r.up?'Recommended':'Not recommended'}</small>
        <p>${esc(r.text||'No written comment')}</p></div>
        <button class="btn btn-sm btn-danger" data-remove="${esc(r.id)}">Remove review</button></article>`).join('')}
        ${offset?'<button class="btn" data-page="-30">Previous</button>':''}${offset+30<total?'<button class="btn" data-page="30">Next</button>':''}`;
    }catch(e){toast(esc(e.message))}
  }
  form.onsubmit=e=>{e.preventDefault();offset=0;load()};
  form.elements.edition.onchange=()=>form.requestSubmit();
  results.onclick=async e=>{
    const {page,remove}=e.target.dataset;
    if(page){offset+=Number(page);return load()}
    if(remove&&confirm('Permanently remove this review?')){
      try{await api.reviews.moderate(remove);await loadCatalog();await load()}
      catch(err){toast(esc(err.message))}
    }
  };
  await load();
}


const RENDER = { streams:renderStreaming, reviews:renderPlayerReviews, queue: renderQueue, reports: renderReports, games: renderGames, orders: renderOrders, accounts: renderAccounts, creators: renderCreators, settings: renderSettings, outbox: renderOutbox };

export async function render(root, _, query) {
  if (!state.creator?.admin) {
    root.innerHTML = `<div class="page empty-state"><h2>Admins only</h2><p>Sign in with an admin account to use this page.</p>${state.creator?.passwordLogin ? '<form id="admLogin" class="pub-lock-form"><input type="password" name="password" placeholder="Admin password" required><button class="btn btn-buy">Unlock</button></form>' : ''}</div>`;
    const f = root.querySelector('#admLogin');
    if (f) f.onsubmit = async (e) => { e.preventDefault(); try { applyUserState(await api.admin.login(f.password.value)); go('/admin'); } catch (err) { toast(esc(err.message), { kind: 'error' }); } };
    return null;
  }
  const tab = RENDER[query.get('tab')] ? query.get('tab') : 'queue';
  root.innerHTML = `<div class="page admin">
    <div class="pub-head"><div><div class="eyebrow">vibe-games admin</div><h1>Admin</h1></div></div>
    <nav class="adm-tabs">${TABS.map(([k, l]) => `<a href="/admin?tab=${k}" data-link class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</nav>
    <div id="admBody"><div class="spinner lg"></div></div>
  </div>`;
  const el = root.querySelector('#admBody');
  // Warn on every tab when uploaded files have vanished from the server's disk.
  api.admin.settings().then((s) => {
    if (!s.missingFiles?.length || !root.isConnected) return;
    const box = document.createElement('section');
    box.className = 'panel adm-alert';
    box.innerHTML = `<h3>Uploaded files are missing on this server</h3>
      <p class="muted small">The database still lists these files, but the server’s disk doesn’t have them, so they show up broken for players. This happens when the server restarts without a persistent disk or object storage. Re-upload them from Publish → Edit store page / Upload update, and set up object storage (S3_BUCKET…) or a persistent disk so it doesn’t happen again.</p>
      <ul>${s.missingFiles.map((m) => `<li><a href="/app/${esc(m.id)}" data-link><b>${esc(m.title)}</b></a>: ${esc(m.missing.join(', '))}</li>`).join('')}</ul>`;
    root.querySelector('.adm-tabs')?.before(box);
  }).catch(() => {});
  try { return await RENDER[tab](el); } catch (err) { el.innerHTML = `<p class="muted">${esc(err.message)}</p>`; }
  return null;
}
