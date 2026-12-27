/* Sonora mobile : remplace window.api (normalement fourni par Electron) par des versions qui marchent dans l'appli Android. */
(function () {
  const RELAY = 'https://sonora.akapzz007.workers.dev';
  const HOSTS = new Set(['api.jamendo.com', 'archive.org', 'www.googleapis.com', 'api.deezer.com', 'open.spotify.com', 'music.apple.com', 'rss.applemarketingtools.com', 'api.github.com']);
  const timeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('délai')), ms))]);
  // version web (iPhone, navigateur) : pas de moteur natif, donc les appels vers ces sites passent par le relais (qui ajoute les droits CORS)
  const NATIVE = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  if (!NATIVE && !window.__sonoraNoProxy) {
    const PROXY = new Set(['api.deezer.com', 'lrclib.net', 'itunes.apple.com', 'rss.applemarketingtools.com', 'www.youtube.com', 'archive.org', 'api.jamendo.com', 'open.spotify.com', 'music.apple.com']);
    const of = window.fetch.bind(window);
    window.fetch = (u, o) => {
      try {
        const s = typeof u === 'string' ? u : (u && u.url) || '';
        if (/^https:\/\//.test(s) && s.indexOf(RELAY) !== 0 && PROXY.has(new URL(s).hostname)) {
          const n = Object.assign({}, o || {}), h = n.headers || {}, ct = h['Content-Type'] || h['content-type'];
          n.headers = ct ? { 'Content-Type': ct } : undefined;
          return of(RELAY + '/p?u=' + encodeURIComponent(s), n);
        }
      } catch (e) { /* on tente l'appel direct */ }
      return of(u, o);
    };
  }
  const none = async () => null, no = async () => false;
  const ls = { get: (k) => { try { return localStorage.getItem('sonora.db.' + k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem('sonora.db.' + k, v); } catch (e) { /* plein */ } } };
  const ua = {};   // les requêtes passent par le moteur natif (CapacitorHttp) : pas de blocage CORS

  // téléphone : la bibliothèque s'ouvre en liste (comme Spotify) tant que tu n'as pas choisi autre chose
  try { if (!localStorage.getItem('sonora.libui')) localStorage.setItem('sonora.libui', JSON.stringify({ view: 'list', filter: 'all', sort: 'recent' })); } catch (e) { /* ignoré */ }

  // recherche publique YouTube (même méthode que la version PC), via le moteur natif : pas de CORS
  const dur = (t) => (t && /^\d+(:\d{1,2}){1,2}$/.test(t) ? t.split(':').reduce((a, n) => a * 60 + (+n), 0) : 0);
  const txt = (o) => (o && (o.simpleText || (o.runs && o.runs.map((r) => r.text).join('')))) || '';
  const collect = (n, out, d = 0) => { if (!n || typeof n !== 'object' || d > 40) return; if (Array.isArray(n)) { n.forEach((x) => collect(x, out, d + 1)); return; } if (n.videoRenderer && n.videoRenderer.videoId) out.push(n.videoRenderer);
    // nouveau format de résultats YouTube (lockupViewModel)
    if (n.lockupViewModel && /^[\w-]{11}$/.test(String(n.lockupViewModel.contentId || '')) && /VIDEO/.test(String(n.lockupViewModel.contentType || 'VIDEO'))) {
      const L = n.lockupViewModel, M = (L.metadata && L.metadata.lockupMetadataViewModel) || {}, found = [];
      const walk = (x, dd) => { if (!x || typeof x !== 'object' || dd > 30) return; if (typeof x.text === 'string' && /^\d+(:\d{1,2}){1,2}$/.test(x.text.trim())) found.push(x.text.trim()); for (const k in x) walk(x[k], dd + 1); };
      walk(L.contentImage, 0);
      let owner = ''; try { owner = M.metadata.contentMetadataViewModel.metadataRows[0].metadataParts[0].text.content || ''; } catch (e) { /* ignoré */ }
      out.push({ videoId: L.contentId, title: { simpleText: (M.title && M.title.content) || '' }, lengthText: { simpleText: found[0] || '' }, ownerText: { simpleText: owner } });
    }
    for (const k in n) if (k !== 'videoRenderer') collect(n[k], out, d + 1); };
  // 2e méthode : la page de résultats YouTube (le cookie évite l'écran de consentement européen)
  async function htmlSearch(q) {
    const res = await timeout(fetch('https://www.youtube.com/results?hl=en&gl=BE&sp=EgIQAQ%253D%253D&search_query=' + encodeURIComponent(q), { headers: { 'Cookie': 'SOCS=CAI; CONSENT=YES+cb', 'Accept-Language': 'en-US,en;q=0.9' } }), 10000);
    if (!res.ok) throw new Error('PUBLIC_HTML_' + res.status);
    const h = await res.text(), i = h.indexOf('ytInitialData = ');
    if (i < 0) throw new Error('PUBLIC_HTML_NODATA');
    let j = null; try { const st = h.indexOf('{', i), en = h.indexOf(';</script>', st); j = JSON.parse(h.slice(st, en)); } catch (e) { throw new Error('PUBLIC_HTML_JSON'); }
    return packRaw(j);
  }
  async function innerTube(q) {
    const res = await timeout(fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false&key=AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-YouTube-Client-Name': '1', 'X-YouTube-Client-Version': '2.20250101.00.00', 'Cookie': 'SOCS=CAI; CONSENT=YES+cb' },
      body: JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion: '2.20250101.00.00', hl: 'en', gl: 'US' } }, query: q, params: 'EgIQAQ==' })
    }), 9000);
    if (!res.ok) throw new Error('PUBLIC_INNERTUBE_' + res.status);
    const j = JSON.parse(await res.text());
    return packRaw(j);
  }
  function packRaw(j) {
    const raw = [], seen = new Set(), out = [];
    collect(j, raw);
    for (const v of raw) {
      const id = String(v.videoId || ''), d = dur(txt(v.lengthText));
      if (!/^[\w-]{11}$/.test(id) || seen.has(id) || !d) continue;
      seen.add(id);
      out.push({ id: 'y:' + id, videoId: id, title: txt(v.title).slice(0, 200), artist: txt(v.ownerText || v.longBylineText || v.shortBylineText).slice(0, 120), cover: 'https://i.ytimg.com/vi/' + id + '/mqdefault.jpg', duration: d, source: 'youtube' });
      if (out.length >= 20) break;
    }
    if (!out.length) throw new Error('PUBLIC_EMPTY');
    return out;
  }

  // galerie du téléphone : sélecteur de fichier natif
  const pickImg = () => new Promise((res) => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.style.cssText = 'position:fixed;left:-9999px;opacity:0';
    let done = false; const fin = (v) => { if (done) return; done = true; res(v); setTimeout(() => i.remove(), 500); };
    i.onchange = () => { const f = i.files && i.files[0]; if (!f) return fin(null); const r = new FileReader(); r.onload = () => fin(typeof r.result === 'string' && r.result.startsWith('data:image') && r.result.length > 200 ? r.result : null); r.onerror = () => fin(null); r.readAsDataURL(f); };
    i.addEventListener('cancel', () => fin(null));
    document.body.appendChild(i); i.click();
  });

  // ---- fichiers audio du téléphone (import dans « Ma musique ») : stockés par local-cache.js
  const pickAudio = () => new Promise((res) => {
    const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.accept = 'audio/*,.mp3,.m4a,.aac,.flac,.wav,.ogg,.opus'; i.style.cssText = 'position:fixed;left:-9999px;opacity:0';
    let done = false; const fin = (v) => { if (done) return; done = true; res(v); setTimeout(() => i.remove(), 500); };
    i.onchange = async () => {
      const out = []; let bad = 0, full = false;
      for (const f of [...(i.files || [])]) {
        try { out.push(await window.SonoraCache.add(f)); } catch (e) { bad++; if (e && e.message === 'QUOTA') { full = true; break; } }
      }
      if (full) toast('Espace de stockage plein : import interrompu'); else if (bad) toast(bad + ' fichier(s) impossible(s) à importer');
      fin(out);
    };
    i.addEventListener('cancel', () => fin([]));
    document.body.appendChild(i); i.click();
  });

  window.api = {
    isMobile: true,
    fetchJson: async (url) => {
      const u = new URL(url);
      if (u.protocol !== 'https:' || !HOSTS.has(u.hostname)) throw new Error('Hôte non autorisé');
      const res = await timeout(fetch(url, { headers: ua }), 9000);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const txt = await res.text();
      try { return JSON.parse(txt); } catch (e) { return { __text: txt }; }
    },
    ytSearch: async (q) => {
      // 1) ton relais (clé YouTube) ; 2) si quota épuisé / erreur : recherche publique YouTube directement depuis le téléphone
      try {
        let res = await timeout(fetch(RELAY + '/yt?q=' + encodeURIComponent(q)), 9000);
        if (res.status >= 500) { await new Promise((r) => setTimeout(r, 700)); res = await timeout(fetch(RELAY + '/yt?q=' + encodeURIComponent(q)), 9000); }   // une erreur serveur passagère : on réessaie une fois
        if (!res.ok) throw new Error('RELAY_' + res.status);
        const list = JSON.parse(await res.text());
        if (!Array.isArray(list)) throw new Error('RELAY_FORMAT');
        const out = list.slice(0, 20).filter((v) => v && /^[\w-]{11}$/.test(String(v.videoId))).map((v) => ({
          id: 'y:' + v.videoId, videoId: v.videoId, title: String(v.title || '').slice(0, 200), artist: String(v.artist || '').slice(0, 120),
          cover: typeof v.cover === 'string' && v.cover.startsWith('https://') ? v.cover : '',
          duration: Number.isFinite(+v.duration) && +v.duration > 0 ? +v.duration : undefined, source: 'youtube'
        }));
        if (out.length) return out;
        throw new Error('RELAY_EMPTY');
      } catch (e) {
        try { return await innerTube(q); } catch (e2) {
          try { return await htmlSearch(q); } catch (e3) { throw new Error(String(e && e.message || e) + ' + ' + String(e2 && e2.message || e2) + ' + ' + String(e3 && e3.message || e3)); }
        }
      }
    },
    openExternal: async (url) => { if (/^https:\/\//.test(url)) window.open(url, '_blank'); },
    // comptes Sonora (même relais que sur PC)
    acctAvailable: async () => true,
    acct: async (route, method, body, token) => {
      if (!/^[a-z]{3,10}$/.test(String(route))) return { status: 0, body: { error: 'bad_route' } };
      try {
        const m = ['GET', 'PUT', 'DELETE'].includes(method) ? method : 'POST';
        const res = await timeout(fetch(RELAY + '/auth/' + route, {
          method: m, headers: Object.assign({ 'Content-Type': typeof body === 'string' ? 'text/plain' : 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}),
          body: m === 'GET' || m === 'DELETE' ? undefined : (typeof body === 'string' ? body : JSON.stringify(body || {}))
        }), 15000);
        const txt = await res.text(); let j = {}; try { j = JSON.parse(txt); } catch (e) { /* texte brut (photo) */ }
        return { status: res.status, body: j, text: route === 'avatar' ? txt : undefined };
      } catch (e) { return { status: 0, body: { error: 'network' } }; }
    },
    // stockage
    dbGet: (k) => ls.get(k), dbSet: (k, v) => ls.set(k, v),
    appInfo: async () => ({ version: 'mobile', platform: 'android', electron: '', chrome: '', node: '' }),
    cacheInfo: async () => ({ size: 0, free: 0 }), cacheClear: async () => true, setCacheLimit: async () => true,
    // clé YouTube : le relais s'en occupe
    ytKeyStatus: async () => ({ pub: true, hasKey: false }), ytKeySave: no, ytKeyClear: no, ytPublicSet: no, ytPublicTest: no,
    // fonctions de bureau : sans objet sur téléphone
    pickFolder: none, pickFiles: pickAudio, fileURL: (id) => window.SonoraCache.url(id), pickImage: pickImg, pickImageData: pickImg,
    winCmd: () => {}, winIsMax: no, onWinState: () => {},
    overlayConfig: none, overlayState: () => {}, onOverlayCmd: () => {},
    checkUpdate: async () => ({ ok: false, error: 'Mise à jour : télécharge le nouvel APK.' }), installUpdate: no, onUpdate: () => {},
    eqHost: none, onEqHost: () => {}, captureMode: none,
    scrapeImport: async () => { throw new Error('Import indisponible sur téléphone'); },
    rpcConfig: none, rpcLogin: none, rpcLogout: none, rpcGet: none, rpcActivity: none, onRpcStatus: () => {}
  };
})();
