// Keep posters visible until a preview has actually settled in the viewport.
// Native controls stay available even when automatic playback is disabled.
export function allowPreview() {
  return !matchMedia('(prefers-reduced-motion: reduce)').matches &&
    !navigator.connection?.saveData && !['slow-2g', '2g'].includes(navigator.connection?.effectiveType);
}

export function mountTrailer(video, src, { autoplay = true, onFailure } = {}) {
  let visible = false, stopped = false, startTimer, watchdog;
  let resume = autoplay && allowPreview();
  video.preload = 'none';
  video.src = src;
  function fail() {
    if (!stopped) onFailure?.();
  }
  function watch() {
    clearTimeout(watchdog);
    if (onFailure && visible && !document.hidden) watchdog = setTimeout(fail, 12000);
  }
  function sync() {
    clearTimeout(startTimer);
    clearTimeout(watchdog);
    const active = visible && !document.hidden;
    if (!active) {
      if (!video.paused) {
        resume = true;
        video.pause();
      }
      return;
    }
    if (!resume || video.ended) return;
    startTimer = setTimeout(() => {
      if (stopped || !video.isConnected || video.parentElement.querySelector('.chosenShot')) return;
      resume = false;
      watch();
      video.play().catch(err => {
        clearTimeout(watchdog);
        // An autoplay restriction should leave native controls available.
        if (err.name !== 'AbortError' && !(err.name === 'NotAllowedError' && video.controls)) fail();
      });
    }, 250);
  }
  const observer = new IntersectionObserver(([entry]) => {
    if (stopped) return;
    visible = entry.intersectionRatio >= 0.4;
    sync();
  }, { threshold: [0, 0.4] });
  observer.observe(video);
  document.addEventListener('visibilitychange', sync);
  video.onplaying = () => { resume = false; clearTimeout(watchdog); };
  video.onwaiting = watch;
  video.onerror = fail;
  return () => {
    stopped = true;
    clearTimeout(startTimer);
    clearTimeout(watchdog);
    observer.disconnect();
    document.removeEventListener('visibilitychange', sync);
    video.onplaying = video.onwaiting = video.onerror = null;
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.remove();
  };
}
