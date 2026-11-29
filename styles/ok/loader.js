/* Альтернатива @require: динамическая загрузка стилей через GM_xmlhttpRequest.
   Вставь в основной скрипт после gmFetch() (строка ~3693) и вызови loadStyles()
   внутри ветки readyok (строка ~3713). */
(function () {
  'use strict';
  window.__CA_STYLES_BASE__ = window.__CA_STYLES_BASE__ ||
    'https://raw.githubusercontent.com/<USER>/<REPO>/main/styles/';

  window.__CA_STYLES_LOADED__ = false;

  window.loadStyles = function () {
    const base = window.__CA_STYLES_BASE__;
    const files = ['_common.js', 'balanced.js', 'defensive.js', 'aggressive.js',
      'gambit.js', 'positional.js', 'sharp.js', 'solid.js', 'human.js', 'hunter.js', 'brilliant.js'];

    return files.reduce(function (chain, file) {
      return chain.then(function () {
        return window.__CA_GM_FETCH__(base + file + '?v=1', 'text').then(function (code) {
          // eslint-disable-next-line no-new-func
          new Function(code)();
        });
      });
    }, Promise.resolve()).then(function () {
      window.__CA_STYLES_LOADED__ = !!(window.__CA_STYLE_UTIL__ &&
        window.__CHESS_ASSIST_STYLES__ &&
        Object.keys(window.__CHESS_ASSIST_STYLES__).length === 10);
      return window.__CA_STYLES_LOADED__;
    }).catch(function (err) {
      console.error('[CA styles] load failed:', err);
      return false;
    });
  };
})();
