// Late-bound navigation so views don't import the shell (avoids import cycles).
let impl = (p) => { location.href = p; };
// Kept for the tab, not just in memory: opening a game can be a full page load (see ads.js).
const KEY = 'vibe.previous';
export const setNavigator = (fn) => { impl = fn; };
export const go = (path, opts) => impl(path, opts);
export const setPrevious = (p) => { try { sessionStorage.setItem(KEY, p); } catch { /* ignore */ } };
export const previousPath = () => { try { return sessionStorage.getItem(KEY); } catch { return null; } };
