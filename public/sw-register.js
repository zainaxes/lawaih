(function () {
  var fontSheet = document.getElementById('lawaih-encore-fonts');
  if (fontSheet && fontSheet.media !== 'all') {
    fontSheet.media = 'all';
  }
  if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker
        .register('/sw.js')
        .then(function (reg) {
          var notifyReady = function () {
            try {
              window.dispatchEvent(new Event('lawaih-sw-update-ready'));
            } catch (e) {
              // ignore
            }
          };

          if (reg.waiting) {
            notifyReady();
          }

          reg.addEventListener('updatefound', function () {
            var nextWorker = reg.installing;
            if (!nextWorker) return;
            nextWorker.addEventListener('statechange', function () {
              if (nextWorker.state === 'installed' && navigator.serviceWorker.controller) {
                notifyReady();
              }
            });
          });
        })
        .catch(function () {});
    });
  }
})();
