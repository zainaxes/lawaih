(function () {
  var fontSheet = document.getElementById('lawaih-encore-fonts');
  if (fontSheet && fontSheet.media !== 'all') {
    fontSheet.media = 'all';
  }
  if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js').catch(function () {});
    });
  }
})();
