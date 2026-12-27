/* ===== 入口 ===== */
(function (root) {
  'use strict';
  var STS = root.STS = root.STS || {};

  var app = document.getElementById('app');
  var current = null;

  STS.startRun = function (seed, level) {
    var unlocked = STS.getUnlockedDifficulty ? STS.getUnlockedDifficulty() : 0;
    current = STS.createGame(String(seed));
    current.newRun(Math.min(parseInt(level, 10) || 0, unlocked));
    STS.UI.setNotice('');
    STS.UI.setGame(current);
    STS.UI.render();
    return current;
  };

  STS.getGame = function () { return current; };

  // 放弃本局：清除存档并回到干净的标题状态
  STS.abandonRun = function () {
    STS.clearSave();
    current = STS.createGame(String(Date.now()));
    STS.UI.setGame(current);
    STS.UI.render();
    return current;
  };

  STS.continueRun = function () {
    var g = STS.loadGame();
    if (!g) {
      STS.clearSave();
      STS.UI.setNotice('存档读取失败或已损坏，已清除，请重新开始');
      STS.UI.render();
      return null;
    }
    STS.UI.setNotice('');
    current = g;
    STS.UI.setGame(current);
    STS.UI.render();
    return current;
  };

  STS.UI.init(app, null);
  STS.UI.render();
})(typeof window !== 'undefined' ? window : globalThis);
