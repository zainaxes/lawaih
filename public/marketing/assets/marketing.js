/* Lawaih Marketing & Creator Site — First-Party Interactions
 * Handles opaque accessible navigation drawer, persistent cookie consent,
 * and motion-safe IntersectionObserver reveals. Zero third-party trackers.
 */
(function () {
  'use strict';

  var CONSENT_KEY = 'lawaih_cookie_consent_v1';

  // 1. Opaque Full-Viewport Navigation Drawer
  var drawer = document.getElementById('site-drawer');
  var openBtn = document.querySelector('[data-drawer-open]');
  var closeBtns = document.querySelectorAll('[data-drawer-close]');
  var lastFocused = null;

  function setDrawerOpen(isOpen) {
    if (!drawer) return;
    drawer.classList.toggle('is-open', isOpen);
    drawer.setAttribute('aria-hidden', isOpen ? 'false' : 'true');
    document.body.classList.toggle('drawer-open', isOpen);
    if (openBtn) {
      openBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    }
    if (isOpen) {
      lastFocused = document.activeElement;
      var firstClose = drawer.querySelector('[data-drawer-close]');
      if (firstClose) firstClose.focus();
    } else if (lastFocused && typeof lastFocused.focus === 'function') {
      lastFocused.focus();
    }
  }

  if (openBtn && drawer) {
    openBtn.addEventListener('click', function () {
      var currentlyOpen = drawer.classList.contains('is-open');
      setDrawerOpen(!currentlyOpen);
    });
  }

  closeBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      setDrawerOpen(false);
    });
  });

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && drawer && drawer.classList.contains('is-open')) {
      setDrawerOpen(false);
    }
  });

  // 2. Compact Floating Cookie Consent Banner (Persistent in localStorage)
  var banner = document.getElementById('cookie-banner');
  var prefsPanel = document.getElementById('cookie-prefs');
  var prefCheckbox = document.getElementById('cookie-pref-functional');

  function readConsent() {
    try {
      var raw = window.localStorage.getItem(CONSENT_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function saveConsent(level, preferencesEnabled) {
    var record = {
      level: level,
      essential: true,
      preferences: Boolean(preferencesEnabled),
      updatedAt: new Date().toISOString()
    };
    try {
      window.localStorage.setItem(CONSENT_KEY, JSON.stringify(record));
    } catch (_) {
      // Storage unavailable (private mode); still dismiss banner cleanly.
    }
    if (banner) {
      banner.hidden = true;
    }
    if (prefsPanel) {
      prefsPanel.hidden = true;
    }
  }

  function showBanner(openPrefs) {
    if (!banner) return;
    banner.hidden = false;
    if (prefsPanel) {
      prefsPanel.hidden = !openPrefs;
    }
    var existing = readConsent();
    if (prefCheckbox) {
      prefCheckbox.checked = existing ? Boolean(existing.preferences) : true;
    }
  }

  if (banner) {
    if (!readConsent()) {
      banner.hidden = false;
    }

    var acceptBtn = banner.querySelector('[data-cookie-accept]');
    var declineBtn = banner.querySelector('[data-cookie-decline]');
    var customBtn = banner.querySelector('[data-cookie-customize]');
    var saveBtn = banner.querySelector('[data-cookie-save]');
    var closeBtn = banner.querySelector('[data-cookie-close]');

    if (acceptBtn) {
      acceptBtn.addEventListener('click', function () {
        saveConsent('accepted', true);
      });
    }
    if (declineBtn) {
      declineBtn.addEventListener('click', function () {
        saveConsent('essential_only', false);
      });
    }
    if (closeBtn) {
      closeBtn.addEventListener('click', function () {
        saveConsent('dismissed_essential', false);
      });
    }
    if (customBtn && prefsPanel) {
      customBtn.addEventListener('click', function () {
        var nextHidden = !prefsPanel.hidden;
        prefsPanel.hidden = nextHidden;
        customBtn.setAttribute('aria-expanded', nextHidden ? 'false' : 'true');
      });
    }
    if (saveBtn) {
      saveBtn.addEventListener('click', function () {
        saveConsent('custom', prefCheckbox ? prefCheckbox.checked : false);
      });
    }
  }

  document.querySelectorAll('[data-open-cookie-settings]').forEach(function (trigger) {
    trigger.addEventListener('click', function () {
      showBanner(true);
    });
  });

  // 3. Motion-Safe Crisp Scroll Reveals
  var revealNodes = document.querySelectorAll('.reveal');
  var reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reducedMotion && 'IntersectionObserver' in window && revealNodes.length > 0) {
    document.documentElement.classList.add('js-ready');
    var observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: '0px 0px -24px 0px' }
    );
    revealNodes.forEach(function (node) {
      observer.observe(node);
    });
  } else {
    revealNodes.forEach(function (node) {
      node.classList.add('is-visible');
    });
  }
})();
