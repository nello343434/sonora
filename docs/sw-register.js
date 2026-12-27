// Dans un fichier à part : la politique de sécurité de la page (CSP) interdit les scripts écrits dans le HTML.
// Inutile dans l'appli Android, dont les fichiers sont déjà sur le téléphone.
if ('serviceWorker' in navigator && !(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform())) navigator.serviceWorker.register('sw.js').catch(function () {});
