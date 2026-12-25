(function () {
  var LIGHT = 'closetmate';
  var DARK = 'closetmate-dark';

  function currentTheme() {
    return document.documentElement.getAttribute('data-theme') === DARK
      ? DARK
      : LIGHT;
  }

  function syncIcons() {
    var dark = currentTheme() === DARK;
    document.querySelectorAll('[data-theme-icon="sun"]').forEach(function (el) {
      el.classList.toggle('hidden', dark);
    });
    document
      .querySelectorAll('[data-theme-icon="moon"]')
      .forEach(function (el) {
        el.classList.toggle('hidden', !dark);
      });
    document.querySelectorAll('[data-theme-choice]').forEach(function (el) {
      var active = el.getAttribute('data-theme-choice') === currentTheme();
      el.classList.toggle('btn-primary', active);
      el.classList.toggle('btn-ghost', !active);
      el.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#000000' : '#0A84FF');
  }

  function applyTheme(theme) {
    var root = document.documentElement;
    root.classList.add('theme-transition');
    root.setAttribute('data-theme', theme);
    root.classList.toggle('dark', theme === DARK);
    try {
      localStorage.setItem('theme', theme);
    } catch (e) {
      // Private mode: theme still applies for this page.
    }
    window.setTimeout(function () {
      root.classList.remove('theme-transition');
    }, 400);
    syncIcons();
  }

  document.addEventListener('click', function (event) {
    var target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    if (target.closest('#theme-toggle')) {
      applyTheme(currentTheme() === DARK ? LIGHT : DARK);
      return;
    }
    var choice = target.closest('[data-theme-choice]');
    if (choice) applyTheme(choice.getAttribute('data-theme-choice'));
  });

  document.addEventListener('DOMContentLoaded', syncIcons);
  document.addEventListener('htmx:afterSettle', syncIcons);
  document.addEventListener('htmx:load', syncIcons);
  if (document.readyState !== 'loading') syncIcons();
})();
