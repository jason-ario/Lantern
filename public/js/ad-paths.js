// Pages that may show ads, shared by the server (which CSP and scripts a page gets) and the browser
// (when moving to another page needs a full load). Everything else stays free of third-party scripts:
// play, library, profile, checkout return, publish, admin, legal and the emailed account links.
export const isAdPath = (path) => /^\/(?:store\/?|search\/?|app\/[^/]+\/?)?$/.test(path);
