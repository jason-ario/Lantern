// Google AdSense display units. Off unless the server sets ADSENSE_CLIENT and ADSENSE_SLOT (DEPLOY.md).
import { state } from './state.js';
import { isAdPath } from './ad-paths.js';

const meta = document.querySelector('meta[name="vibe-ads"]');
const pageHasAds = meta?.content === 'on'; // this document was served with the AdSense script

// Ad pages and ad-free pages have different security policies, and a policy can't change after the
// page has loaded. So crossing between them is a full page load instead of an in-app one.
export function needsFullLoad(path) {
  if (!meta) return false;
  const target = isAdPath(new URL(path, location.origin).pathname);
  if (target === pageHasAds) return false;
  return pageHasAds || !state.offline; // offline there are no ads to load: stay in the app
}

// Admins never see ads: AdSense suspends accounts whose owners view or click their own.
const showAds = () => pageHasAds && !state.offline && !state.creator?.admin;

export const adSlot = () => (showAds() ? `<aside class="ad-slot" aria-label="Advertisement"><span class="ad-label">Advertisement</span><ins class="adsbygoogle" data-ad-client="${meta.dataset.client}" data-ad-slot="${meta.dataset.slot}" data-ad-format="auto" data-full-width-responsive="true"></ins></aside>` : '');

// Call after the markup is in the page: AdSense measures the space when it fills a unit.
export function fillAds(root) {
  root.querySelectorAll('.ad-slot ins:not([data-asked])').forEach((el) => {
    el.dataset.asked = '1';
    try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch { /* blocked or no room: the slot stays empty */ }
  });
}
