/* Sonora : cache local des fichiers audio (IndexedDB), pour les écouter hors ligne.
   À charger avant mobile-shim.js et app.js. Expose window.SonoraCache :
     add(file)            copie le fichier dans le cache et renvoie un titre prêt pour S.library (le même fichier n'est stocké qu'une fois)
     url(id)              adresse blob: à donner à <audio> ; erreur FILE_MISSING si le fichier n'est plus là
     meta(id) / list()    métadonnées d'un fichier / de tous les fichiers
     remove(id)           supprime le fichier, ses métadonnées et sa position
     usage()              { count, bytes, quota, used }
     begin(audio, t, r)   à appeler juste avant audio.src = … : reprend le titre là où il s'était arrêté (voir resumeAt)
     watch(audio)         enregistre la position pendant la lecture */
(function () {
  // ---------- stockage ----------
  // Base 'sonora-files' v1, magasin 'f' : id → fichier. Les métadonnées sont dans le même magasin sous 'meta:' + id,
  // ce qui évite de changer la version de la base (les fichiers déjà importés restent lisibles).
  const M = 'meta:';
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('sonora-files', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('f');
    r.onsuccess = () => { const db = r.result; db.onversionchange = () => { db.close(); dbp = null; }; db.onclose = () => { dbp = null; }; res(db); };
    r.onerror = () => { dbp = null; rej(r.error); };
  }));
  // une transaction : fn reçoit le magasin et peut renvoyer une requête, dont le résultat est rendu une fois tout écrit
  async function run(mode, fn) {
    const db = await open();
    return new Promise((res, rej) => {
      const tx = db.transaction('f', mode), rq = fn(tx.objectStore('f'));
      tx.oncomplete = () => res(rq ? rq.result : undefined);
      tx.onabort = () => rej(tx.error && tx.error.name === 'QuotaExceededError' ? new Error('QUOTA') : tx.error || new Error('IDB_ABORT'));
    });
  }

  // ---------- métadonnées ----------
  async function readTags(file) {
    const out = {};
    try {
      const buf = new Uint8Array(await file.slice(0, 1536 * 1024).arrayBuffer());
      if (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) {
        const ver = buf[3], sz = ((buf[6] & 127) << 21) | ((buf[7] & 127) << 14) | ((buf[8] & 127) << 7) | (buf[9] & 127);
        const end = Math.min(buf.length, 10 + sz);
        const dec = (a) => { if (!a.length) return ''; const e = a[0], d = a.subarray(1); try { return new TextDecoder(e === 0 ? 'iso-8859-1' : e === 1 ? 'utf-16' : e === 2 ? 'utf-16be' : 'utf-8').decode(d).replace(/\0/g, '').trim(); } catch (x) { return ''; } };
        let p = 10;
        while (p + 10 <= end) {
          const id = String.fromCharCode(buf[p], buf[p + 1], buf[p + 2], buf[p + 3]); if (!/^[A-Z0-9]{4}$/.test(id)) break;
          const fs = ver === 4 ? ((buf[p + 4] & 127) << 21) | ((buf[p + 5] & 127) << 14) | ((buf[p + 6] & 127) << 7) | (buf[p + 7] & 127) : buf[p + 4] * 16777216 + (buf[p + 5] << 16) + (buf[p + 6] << 8) + buf[p + 7];
          if (fs <= 0 || p + 10 + fs > buf.length) break;
          const body = buf.subarray(p + 10, p + 10 + fs);
          if (id === 'TIT2') out.title = dec(body); else if (id === 'TPE1') out.artist = dec(body); else if (id === 'TALB') out.album = dec(body);
          else if (id === 'APIC' && !out.pic) {
            const enc = body[0]; let i = 1; while (i < body.length && body[i] !== 0) i++; i += 2;
            if (enc === 0 || enc === 3) { while (i < body.length && body[i] !== 0) i++; i++; } else { while (i + 1 < body.length && !(body[i] === 0 && body[i + 1] === 0)) i += 2; i += 2; }
            if (i < body.length) out.pic = body.slice(i);
          }
          p += 10 + fs;
        }
      }
    } catch (e) { /* pas de tags : on utilisera le nom du fichier */ }
    return out;
  }
  async function smallCover(bytes) {
    try {
      const bmp = await createImageBitmap(new Blob([bytes])), S0 = 160, c = document.createElement('canvas'); c.width = c.height = S0;
      const m = Math.min(bmp.width, bmp.height), sx = (bmp.width - m) / 2, sy = (bmp.height - m) / 2;
      c.getContext('2d').drawImage(bmp, sx, sy, m, m, 0, 0, S0, S0); return c.toDataURL('image/jpeg', 0.72);
    } catch (e) { return ''; }
  }
  const audioDur = (url) => new Promise((res) => { const a = new Audio(); a.preload = 'metadata'; let d = false; const fin = (v) => { if (d) return; d = true; a.src = ''; res(v); }; a.onloadedmetadata = () => fin(isFinite(a.duration) ? Math.round(a.duration) : 0); a.onerror = () => fin(0); setTimeout(() => fin(0), 4000); a.src = url; });

  // ---------- fichiers ----------
  const urls = {};
  const list = async () => (await run('readonly', (s) => s.getAll(IDBKeyRange.bound(M, M + '\uffff')))).sort((a, b) => a.addedAt - b.addedAt);
  const meta = (id) => run('readonly', (s) => s.get(M + id));
  async function url(id) {
    if (urls[id]) return urls[id];
    const b = await run('readonly', (s) => s.get(id));
    if (!b) throw new Error('FILE_MISSING');
    return urls[id] || (urls[id] = URL.createObjectURL(b));
  }
  const toTrack = (m, src) => ({ id: m.id, fileId: m.id, title: m.title, artist: m.artist, album: m.album, duration: m.duration, image: m.image, source: 'local', src });
  async function add(file) {
    const same = (await list()).find((m) => m.name === file.name && m.size === file.size && m.modified === file.lastModified);
    if (same) return toTrack(same, await url(same.id));
    // sans cette demande, le navigateur peut effacer les fichiers quand le disque est plein
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) { /* ignoré */ }
    const id = 'f:' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    const tg = await readTags(file);
    const base = file.name.replace(/\.[^.]+$/, '').replace(/_/g, ' '), sp = /^(.+?)\s+[-–]\s+(.+)$/.exec(base);
    const tmp = URL.createObjectURL(file), duration = await audioDur(tmp); URL.revokeObjectURL(tmp);
    const m = {
      id, title: tg.title || (sp ? sp[2] : base), artist: tg.artist || (sp ? sp[1] : 'Fichier audio'), album: tg.album || '',
      duration, image: tg.pic ? await smallCover(tg.pic) : '',
      name: file.name, type: file.type, size: file.size, modified: file.lastModified, addedAt: Date.now()
    };
    await run('readwrite', (s) => { s.put(file, id); s.put(m, M + id); });      // les deux ou aucun
    return toTrack(m, await url(id));
  }
  async function remove(id) {
    await run('readwrite', (s) => { s.delete(id); s.delete(M + id); });
    if (urls[id]) { URL.revokeObjectURL(urls[id]); delete urls[id]; }
    forget(id);
  }
  async function usage() {
    const l = await list();
    let e = {}; try { e = await navigator.storage.estimate(); } catch (x) { /* non disponible */ }
    return { count: l.length, bytes: l.reduce((n, m) => n + m.size, 0), quota: e.quota || 0, used: e.usage || 0 };
  }

  // ---------- reprise de lecture ----------
  // localStorage plutôt qu'IndexedDB : l'écriture est immédiate, donc fiable même quand la page se ferme.
  const KEY = 'sonora.pos', MAX = 200, LONG = 600, START = 5, END = 10;
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
  const write = (o) => { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* plein */ } };
  function forget(id) { const o = read(); if (o[id]) { delete o[id]; write(o); } }
  let active = null, last = 0;                              // id du titre réellement chargé dans <audio> (S.qi change avant lui)
  function save(audio) {
    const p = audio.currentTime, d = audio.duration;
    if (!active || !audio.readyState || p < START) return;  // début ou chargement : on garde l'ancienne position
    last = Date.now();
    if (isFinite(d) && p > d - END) { forget(active); return; }
    const o = read(); o[active] = { p: Math.floor(p), d: isFinite(d) ? Math.round(d) : 0, t: last };
    const ks = Object.keys(o);
    if (ks.length > MAX) ks.sort((a, b) => o[a].t - o[b].t).slice(0, ks.length - MAX).forEach((k) => delete o[k]);
    write(o);
  }
  // Position de reprise en secondes, ou 0. Une chanson repart du début, sauf si force (session précédente restaurée) ;
  // un fichier de 10 min ou plus (podcast, mix, livre audio) reprend toujours.
  function resumeAt(id, force) { const e = read()[id]; return e && (force || e.d >= LONG) ? e.p : 0; }
  function begin(audio, t, force) {
    save(audio);
    active = t.source === 'local' && !t.preview30 ? t.id : null;      // ni les extraits de 30 s, ni les titres en ligne
    const at = active ? resumeAt(active, force) : 0, mine = active;
    if (at) audio.addEventListener('loadedmetadata', () => { if (active === mine) audio.currentTime = at; }, { once: true });
  }
  function watch(audio) {
    audio.addEventListener('timeupdate', () => { if (Date.now() - last > 5000) save(audio); });
    audio.addEventListener('pause', () => save(audio));
    audio.addEventListener('seeked', () => save(audio));
    audio.addEventListener('ended', () => { if (active) forget(active); });
    window.addEventListener('pagehide', () => save(audio));
    document.addEventListener('visibilitychange', () => { if (document.hidden) save(audio); });
  }

  // ---------- ouverture de l'appli hors ligne (version web ; l'APK contient déjà ses fichiers) ----------
  // Ici et pas dans index.html : la CSP de la page bloque les scripts en ligne.
  const native = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  if (!native && 'serviceWorker' in navigator) {
    // 1re visite : la page s'est chargée avant sw.js, on redemande ses fichiers pour qu'il les garde
    if (!navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener('controllerchange', () => {
      const l = [...document.querySelectorAll('script[src], link[href]')].map((e) => e.src || e.href).filter((u) => u.startsWith(location.origin));
      [location.href.split('#')[0], ...l].forEach((u) => fetch(u).catch(() => {}));
    }, { once: true });
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  window.SonoraCache = { add, url, meta, list, remove, usage, resumeAt, begin, watch };
})();
