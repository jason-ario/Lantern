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
const card = (r) =>
  `<a class="streamCard" href="/watch/${r.id}" data-link><div>${r.game ? `<img src="${esc(state.byId.get(r.game)?.media.header)}" alt="">` : ''}<strong>● LIVE</strong></div><b>${esc(r.title)}</b><small>${esc(r.creator)} · ${esc(r.category)}</small></a>`;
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
export function mountFeed(root) {
  let stop,
    closed = false,
    index = 0,
    rooms = [],
    last = '',
    timer;
  function show() {
    stop?.();
    const r = rooms[index % rooms.length];
    const game =
      state.games.find((g) => g.id === 'good-boy') ||
      state.games.find((g) => g.media.trailer) ||
      state.games[0];
    const hero = r
      ? `<video muted playsinline></video>`
      : game?.media.trailer
        ? `<video controls muted playsinline loop autoplay poster="${esc(game.media.hero)}" src="${esc(game.media.trailer)}"></video>`
        : `<img src="${esc(game?.media.hero)}" alt="">`;
    root.innerHTML = `<div class="sec-h"><h2>Featured vibe streams</h2>${rooms.length > 1 ? '<button class="btn btn-sm" id="prevStream" aria-label="Previous stream">‹</button><button class="btn btn-sm" id="nextStream" aria-label="Next stream">›</button>' : ''}<a href="/live" data-link>All vibe streams →</a></div>
   <section class="airhero">${hero}<div><small class="liveStatus">${r ? '● LIVE · ' + esc(r.creator) : 'GAME PREVIEW · OFFLINE'}</small>
   <h1>${esc(r?.title || game?.title)}</h1><p>${r ? titleLink(r) : esc(game?.shortDescription)}</p>
   ${r ? `<a href="/watch/${r.id}" data-link class="btn btn-play">▶ Watch now</a>` : `<a class="btn btn-play" href="/app/${esc(game?.id)}" data-link>View game</a>`}</div></section>
   <div class="sec-h"><h2>Building live</h2><a href="/broadcast" data-link>Start vibe streaming →</a></div>${rooms.length ? `<div class="streamGrid">${rooms.slice(0, 8).map(card).join('')}</div>` : empty}`;
    if (r) stop = poll(root, r.id, true);
    root.querySelectorAll('#nextStream,#prevStream').forEach(
      (b) =>
        (b.onclick = () => {
          index =
            (index + rooms.length + (b.id === 'nextStream' ? 1 : -1)) %
            rooms.length;
          show();
        }),
    );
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
      show();
    }
    timer = setTimeout(load, 12000);
  }
  load();
  return () => {
    closed = true;
    clearTimeout(timer);
    stop?.();
  };
}
export const live = {
  render(root) {
    root.innerHTML = `<div class="page livePage"><div class="sec-h"><h2>Vibe Streaming</h2>${start}</div><select aria-label="Categories"><option value="">All categories</option>${state.user ? ' <option value="following">Following</option>' : ''}${options}</select><div id="rooms"></div></div>`;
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
        ? `<div class="streamGrid">${rows.map(card).join('')}</div>`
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
    filter.onchange = paint;
    load();
    return () => {
      closed = true;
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
          target.innerHTML = `<div class="sec-h"><h2>Streaming now</h2></div><div class="streamGrid">${channels.map(card).join('')}</div>`;
      })
      .catch(() => {});
  },
};
export const watch = {
  render(root, [id]) {
    const box = document.createElement('div');
    box.className = 'airRoom';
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
              .map(card)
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
    root.innerHTML = `<section class="page livePage"><h1>Start vibe streaming</h1><p>Choose a window to share. Hide private details before you start. Viewers will see a short delay.</p><form class="airForm">
 <input name="title" aria-label="Stream title" required maxlength="100" placeholder="What are you building?">
 <select name="category" aria-label="Category">${options}</select>
 <select name="game" aria-label="Game"><option value="">No linked game</option></select>
 <label><input name="mic" type="checkbox"> Include microphone</label>
 <button class="btn btn-play">Share screen and start</button></form><button hidden id="stopAir" class="btn">End stream</button><p role="status"></p><video muted playsinline autoplay></video><div class="chatLog"></div></section>`;
    const form = root.querySelector('form'),
      status = root.querySelector('[role=status]'),
      video = root.querySelector('video'),
      end = root.querySelector('#stopAir');
    serviceDisabled(false);
    function serviceDisabled(active) {
      form.querySelector('button').disabled = active;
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
      serviceDisabled(true);
      const active = () => n === run && !closed;
      try {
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
          Object.fromEntries(new FormData(form)),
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
              const { seq } = await service.send(id, {
                type,
                data: btoa(binary),
              });
              if (active()) {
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
    end.onclick = () => stop();
    const leave = () => stop();
    window.addEventListener('pagehide', leave);
    return () => {
      closed = true;
      window.removeEventListener('pagehide', leave);
      stop();
    };
  },
};
