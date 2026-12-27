// Sonora — si tu possèdes le MP3 d’un titre (« Ma musique »), c’est ton fichier qui est lu, même sans réseau.
(() => {
  'use strict';

  // 1. Retrouver mon fichier : même titre et même artiste
  const findMine = (t) => S.library.find((x) => x.fileId && tkey(x) === tkey(t));

  // 2. Dire au titre d'utiliser ce fichier
  function useMine(t) {
    if (t.fileId) return;                 // c'est déjà un fichier à moi
    const mine = findMine(t);
    if (!mine) return;                    // je ne l'ai pas : on ne change rien
    t.fileId = mine.fileId;
    t.source = 'local';
    t.lazy = false;                       // inutile de chercher une vidéo
  }

  // 3. Se brancher juste avant la lecture
  const basePlay = playIndex;
  playIndex = function (i) {
    S.queue.forEach(useMine);
    return basePlay(i);
  };
})();
