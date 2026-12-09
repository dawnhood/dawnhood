/* dawnhood.pages.dev → dawnhood.xyz (production pages.dev host only, only when config.redirectToDomain is true,
   and only if dawnhood.xyz is reachable from this browser — some ISPs cache a stale "no such domain" for a while). */
(function () {
  var C = window.DAWNHOOD || {};
  if (!C.redirectToDomain || location.hostname !== 'dawnhood.pages.dev') return;
  var target = 'https://dawnhood.xyz' + location.pathname + location.search + location.hash;
  var done = false, t = setTimeout(function () { done = true; }, 3500);
  try {
    fetch('https://dawnhood.xyz/robots.txt?ping=' + Date.now(), { mode: 'no-cors', cache: 'no-store' })
      .then(function () { if (!done) { clearTimeout(t); location.replace(target); } })
      .catch(function () {});
  } catch (e) {}
})();
