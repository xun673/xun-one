/* ===== 入口 ===== */
(function (root) {
  'use strict';
  var STS = root.STS = root.STS || {};

  var app = document.getElementById('app');
  var current = null;

  STS.startRun = function (seed) {
    current = STS.createGame(String(seed));
    current.newRun();
    STS.UI.setGame(current);
    STS.UI.render();
    return current;
  };

  STS.getGame = function () { return current; };

  STS.continueRun = function () {
    var g = STS.loadGame();
    if (!g) { STS.clearSave(); return null; }
    current = g;
    STS.UI.setGame(current);
    STS.UI.render();
    return current;
  };

  STS.UI.init(app, null);
  STS.UI.render();
})(typeof window !== 'undefined' ? window : globalThis);
