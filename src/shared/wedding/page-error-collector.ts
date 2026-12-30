// Inline before theme hydration. No URL, exception text, DOM text or stack leaves this collector.
export const pageErrorCollector = String.raw`
(function () {
  if (window.__wcPageErrors) return;
  window.__wcPageErrors = true;
  var seen = new Set(), until = 0;
  function page() {
    var p = location.pathname.replace(/^\/(?:en|zh|pt-BR|it|de|fr|ko|th)(?=\/|$)/, '').replace(/\/$/, '') || '/';
    if (/^\/design\/[^/]+$/.test(p)) return '/design';
    if (/^\/wedding-crest\/[^/]+$/.test(p)) return '/wedding-crest';
    if (/^\/blog\/[^/]+$/.test(p)) return '/blog';
    return /^\/(?:create|pricing|human-design|my-designs|wedding-crest-examples|wedding-crest-generator|wedding-monogram-maker|wedding-logo-maker|wedding-welcome-sign-maker|table-number-maker|blog|contact|privacy-policy|terms-of-service|acceptable-use)?$/.test(p) ? p : null;
  }
  function reason(msg) {
    if (/loading chunk|ChunkLoadError|dynamically imported module/i.test(msg)) return 'chunk';
    if (/cannot read propert(y|ies) of (null|undefined)/i.test(msg)) {
      if (/reading ['"]length['"]/.test(msg)) return 'nullLength';
      return /of null/i.test(msg) ? 'nullRead' : 'undefinedRead';
    }
    if (/is not defined/i.test(msg)) return 'undefinedVariable';
    if (/is not a function/i.test(msg)) return 'notFunction';
    if (/failed to fetch|networkerror|load failed/i.test(msg)) return 'network';
    if (/hydration failed|hydration mismatch|react error #418\b/i.test(msg)) return 'hydration';
    if (/quotaexceeded/i.test(msg)) return 'quota';
    if (/maximum call stack/i.test(msg)) return 'stackOverflow';
    if (/unexpected token.*json|json.parse/i.test(msg)) return 'json';
    if (/script error\.?$/i.test(msg)) return 'opaque';
    if (/typeerror/i.test(msg)) return 'type';
    if (/referenceerror/i.test(msg)) return 'reference';
    if (/syntaxerror/i.test(msg)) return 'syntax';
    return 'other';
  }
  function file(src) {
    if (!src) return 'unknown';
    var u = new URL(src, location.href);
    if (u.origin !== location.origin) return 'external';
    if (u.pathname === location.pathname) return 'inline';
    var m = u.pathname.match(/^\/_next\/static\/chunks\/(?:[^/]+\/)*((?:[0-9]{1,6}|page|layout|webpack|main-app|framework|main)-[a-f0-9]{8,20}\.js)$/);
    return m ? m[1] : 'sameSite';
  }
  function send(ev) {
    try {
      var path = page();
      if (!path) return;
      var time = Date.now();
      if (time >= until) { seen.clear(); until = time + 60000; }
      if (seen.size >= 5) return;
      var rejection = ev.type === 'unhandledrejection';
      var target = ev.target, resource = target && target !== window;
      var code, source, line = 0, column = 0;
      if (resource) {
        code = ({IMG:'image', SCRIPT:'script', LINK:'link', VIDEO:'video', AUDIO:'audio'})[target.tagName];
        if (!code) return;
        source = file(target.currentSrc || target.src || target.href);
      } else {
        var err = rejection ? ev.reason : ev.error;
        var name = err && typeof err.name === 'string' ? err.name : '';
        var msg = ev.message || (typeof err === 'string' ? err : err && err.message);
        code = reason(name.slice(0,40)+' '+(typeof msg === 'string' ? msg.slice(0,400) : ''));
        var frame = err && typeof err.stack === 'string' && err.stack.slice(0,3000).match(/\n[^\n]*?(https?:\/\/[^\s]+?):(\d+):(\d+)\)?(?:\n|$)/);
        source = file(ev.filename || (frame && frame[1]));
        line = ev.lineno || (frame && +frame[2]) || 0;
        column = ev.colno || (frame && +frame[3]) || 0;
        if (source === 'external' || source === 'unknown') line = column = 0;
      }
      var payload = JSON.stringify({page:path,kind:resource?'resource':rejection?'promise':'js',code:code,source:source,
        line:line,column:column,automation:navigator.webdriver === true});
      if (seen.has(payload)) return;
      seen.add(payload);
      fetch('/api/wedding/page-error', {method:'POST',mode:'same-origin',credentials:'omit',referrerPolicy:'no-referrer',
        cache:'no-store',redirect:'error',keepalive:true,headers:{'Content-Type':'application/json'},body:payload}).catch(function(){});
    } catch (_) {}
  }
  window.addEventListener('error',send,true);
  window.addEventListener('unhandledrejection',send);
})();
`;
