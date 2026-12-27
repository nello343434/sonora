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
