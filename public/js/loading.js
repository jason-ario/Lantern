// Only decorate pending assets. Cached images and short gaps between live
// segments should never flash a placeholder.
export function watchMedia(view) {
  const pending = new WeakMap();
  function ready(el) {
    clearTimeout(pending.get(el));
    pending.delete(el);
    el.classList.remove('media-loading');
  }
  function wait(el) {
    if (pending.has(el)) return;
    pending.set(el, setTimeout(() => {
      if (!el.isConnected || el.error || el.complete || el.readyState >= 2) return ready(el);
      el.classList.add('media-loading');
    }, 200));
  }
  const selector = 'img, .stage video, .detailPreview video, .airRoom video, .teaser video, .replayPlayer video';
  for (const name of ['load', 'loadeddata', 'playing', 'error', 'abort']) {
    view.addEventListener(name, ({target}) => {
      if (pending.has(target)) ready(target);
    }, true);
  }
  view.addEventListener('loadstart', ({target}) => {
    if (target.matches(selector)) wait(target);
  }, true);
  function inspect(el) {
    if (el.matches(selector) && !el.complete) wait(el);
    for (const child of el.querySelectorAll(selector)) {
      if (!child.complete) wait(child);
    }
  }
  new MutationObserver(records => {
    for (const record of records) {
      for (const el of record.addedNodes) {
        if (el.nodeType === 1) inspect(el);
      }
    }
  }).observe(view, {childList:true,subtree:true});
}

export function loadingArt(el, url) {
  if (!url) return;
  const img = new Image();
  const finish = () => {
    if (el.dataset.loadingArt !== url) return;
    el.classList.remove('art-loading');
    delete el.dataset.loadingArt;
  };
  el.dataset.loadingArt = url;
  img.onload = img.onerror = finish;
  img.src = url;
  if (img.complete) finish();
  else el.classList.add('art-loading');
}
