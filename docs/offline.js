// Sonora — playlists téléchargées dans l'appli : les fichiers sont gardés dans la mémoire de l'appli (IndexedDB) et lus sans réseau.
// Concerne les titres téléchargeables (voir download.js) ; les fichiers importés sont déjà sur l'appareil. Les titres YouTube restent en ligne.
(() => {
  'use strict';
  if (typeof S === 'undefined' || !window.api || !window.api.offlineSave || !window.sonoraDownload) return;
  const DL = window.sonoraDownload, KEY = (t) => 'o:' + t.id;
  let keys = new Set(), job = null;

  const has = (t) => !!t && keys.has(KEY(t));
  const here = (t) => has(t) || !!(t && t.fileId);                // lisible sans réseau
  const n = (k, w) => k + ' ' + w + (k > 1 ? 's' : '');
  const paint = () => { if (S.view === 'playlist') render(); };
  const ready = window.api.offlineKeys().then((l) => { keys = new Set(l); if (l.length) paint(); }).catch(() => { /* stockage indisponible */ });

  async function save(p) {
    if (job) { toast('Un téléchargement est déjà en cours…'); return; }
    await ready;
    const seen = new Set(), todo = p.tracks.filter((t) => DL.can(t) && !has(t) && !seen.has(t.id) && seen.add(t.id));
    const online = p.tracks.filter((t) => !DL.can(t) && !here(t)).length;
    const note = online ? ' · ' + n(online, 'titre') + ' en ligne seulement' : '';
    if (!todo.length) { toast(p.tracks.some(here) ? 'Déjà sur ton appareil' + note : 'Aucun titre téléchargeable : ceux de cette playlist se lisent en ligne'); return; }
    const j = job = { id: p.id, stop: false };
    let ok = 0, full = false;
    try {
      try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (e) { /* facultatif */ }
      for (let i = 0; i < todo.length && !j.stop; i++) {
        toast('Téléchargement ' + (i + 1) + '/' + todo.length + '…');
        try { await window.api.offlineSave(KEY(todo[i]), await DL.mp3Url(todo[i])); keys.add(KEY(todo[i])); ok++; }
        catch (e) { if (e && e.name === 'QuotaExceededError') { full = true; break; } }
      }
    } finally { job = null; }
    paint();
    toast(full ? 'Plus assez de place sur l’appareil (' + n(ok, 'titre') + ' enregistré' + (ok > 1 ? 's' : '') + ')'
      : j.stop ? 'Téléchargement arrêté' : ok + '/' + todo.length + ' téléchargé' + (ok > 1 ? 's' : '') + note);
  }

  // on garde les titres qui servent encore dans une autre playlist
  async function remove(p) {
    if (job && job.id === p.id) job.stop = true;
    await ready;
    const used = new Set(S.playlists.filter((x) => x.id !== p.id).flatMap((x) => x.tracks.map(KEY)));
    for (const k of new Set(p.tracks.filter(has).map(KEY))) if (!used.has(k)) { await window.api.offlineRemove(k); keys.delete(k); }
    paint();
  }

  function items(p) {
    const l = [];
    if (job && job.id === p.id) l.push({ label: 'Arrêter le téléchargement', fn: () => { if (job) job.stop = true; } });
    else l.push({ label: 'Télécharger la playlist', fn: () => save(p) });
    if (p.tracks.some(has)) l.push({ label: 'Supprimer les téléchargements', fn: () => remove(p).then(() => toast('Téléchargements supprimés')) });
    return l;
  }

  // lecture : le fichier de l'appareil passe avant le réseau
  const basePlay = playIndex;
  let tok = 0;
  playIndex = async function (i) {
    const my = ++tok;
    await ready;
    if (my !== tok) return;
    if (navigator.onLine === false && S.queue[i] && !here(S.queue[i])) {   // sans réseau : on passe au prochain titre présent sur l'appareil
      const j = S.queue.findIndex((t, k) => k > i && here(t));
      if (j < 0) { toast('Pas de connexion : ce titre n’est pas téléchargé'); return; }
      i = j;
    }
    const t = S.queue[i];
    if (has(t)) {
      try {
        const u = await window.api.fileURL(KEY(t));
        if (my !== tok) return;
        if (t.src && !/^blob:/.test(t.src)) t.osrc = t.src;
        t.src = u;
      } catch (e) { keys.delete(KEY(t)); }                          // fichier effacé par le système : on repasse en ligne
    }
    if (t && !has(t) && !t.fileId && /^blob:/.test(t.src || '')) { if (t.osrc) t.src = t.osrc; else delete t.src; }
    return basePlay(i);
  };

  window.sonoraOffline = { has, items, remove, mark: (t) => (has(t) ? `<span class="off-ok" title="Téléchargé">${I.download}</span>` : '') };
})();
