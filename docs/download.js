// Sonora — « Télécharger le MP3 » pour les titres dont le fichier est proposé au téléchargement
// (Internet Archive, Jamendo quand l'artiste l'autorise). Les titres lus via YouTube ne sont pas concernés.
(() => {
  'use strict';
  if (typeof S === 'undefined' || !window.api || !window.api.downloadFile) return;

  const can = (t) => !!t && ((t.source === 'archive' && !!t.rawId) || (t.source === 'jamendo' && !!t.dl));
  const fileName = (t) => ([t.artist, t.title].filter(Boolean).join(' - ')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150).replace(/[. ]+$/, '') || 'titre') + '.mp3';

  async function mp3Url(t) {
    if (t.source === 'jamendo') return t.dl;
    const meta = await window.api.fetchJson('https://archive.org/metadata/' + encodeURIComponent(t.rawId));
    // fichiers « private » ou fiche à accès restreint : écoute seulement
    if (String((meta.metadata || {})['access-restricted-item']) === 'true') throw new Error('NO_MP3');
    const ok = (meta.files || []).filter((f) => /\.mp3$/i.test(f.name) && String(f.private) !== 'true');
    const url = (f) => 'https://archive.org/download/' + encodeURIComponent(t.rawId) + '/' + f.name.split('/').map(encodeURIComponent).join('/');
    const f = ok.find((x) => url(x) === t.src) || ok.find((x) => /mp3/i.test(x.format || '')) || ok[0];   // d'abord le fichier que l'on écoute
    if (!f) throw new Error('NO_MP3');
    return url(f);
  }

  const busy = new Set();
  async function download(t) {
    if (!can(t)) return;
    if (busy.has(t.id)) { toast('Téléchargement déjà en cours…'); return; }
    busy.add(t.id); toast('Téléchargement du MP3…');
    try {
      const r = await window.api.downloadFile(await mp3Url(t), fileName(t));
      if (r === 'saved') toast('MP3 enregistré');
      else if (r === 'opened') toast('MP3 ouvert dans le navigateur');
    } catch (e) {
      toast(/NO_MP3/.test(e && e.message) ? 'Pas de MP3 téléchargeable pour ce titre' : 'Téléchargement impossible, réessaie plus tard');
    } finally { busy.delete(t.id); }
  }

  window.sonoraDownload = { can, download, mp3Url, items: (t) => (can(t) ? [{ label: 'Télécharger le MP3', fn: () => download(t) }] : []) };
})();

// ---------- page « Musique libre » : recherche dans Internet Archive (ouverte depuis la bibliothèque) ----------
(() => {
  'use strict';
  if (typeof VIEWS === 'undefined' || !window.sonoraDownload) return;
  const F = { q: '', list: [], busy: false, msg: '', tok: 0 };

  VIEWS.free = () => `<div class="row" style="margin-bottom:10px"><button class="btn ghost small" data-act="goto" data-view="collection">${I.arrowLeft} Bibliothèque</button></div>
    <h1>Musique libre</h1>
    <form id="free-form" class="row"><input class="text-input" id="free-q" type="search" placeholder="Rechercher dans Internet Archive" autocomplete="off" value="${esc(F.q)}"><button class="btn">Rechercher</button></form>
    <div style="margin-top:20px">${F.busy ? '<div class="empty">Recherche…</div>'
      : trackRows(F.list, { empty: F.msg || 'Cherche un titre, puis menu « Plus » → Télécharger le MP3.' })}</div>`;

  const paint = () => { if (S.view === 'free') render(); };
  document.addEventListener('submit', async (e) => {
    if (e.target.id !== 'free-form') return;
    e.preventDefault();
    const inp = document.getElementById('free-q'), q = inp.value.trim(), my = ++F.tok;
    inp.blur();
    F.q = q; F.list = []; F.msg = ''; F.busy = !!q; paint();
    if (!q) return;
    let list = [], msg = '';
    try { list = await searchArchive(q); if (!list.length) msg = 'Aucun résultat.'; }
    catch (err) { msg = 'Internet Archive est injoignable, réessaie plus tard.'; }
    if (my !== F.tok) return;                                  // une recherche plus récente a été lancée
    F.list = list; F.msg = msg; F.busy = false; paint();
  });
})();
