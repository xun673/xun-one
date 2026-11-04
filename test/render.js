/* UI 渲染检查：Node 中用极简 DOM 桩跑通所有界面
   运行： node test/render.js
*/
const path = require('path');

/* ---------- 极简 DOM 桩 ---------- */
const registry = {};
function makeEl(tag, id) {
  var el = {
    tagName: tag || 'div', id: id || '', children: [], innerHTML: '', style: {},
    dataset: {}, _attrs: {}, parentNode: null,
    classList: {
      _s: {},
      add: function (c) { this._s[c] = 1; },
      remove: function (c) { delete this._s[c]; },
      contains: function (c) { return !!this._s[c]; }
    },
    getBoundingClientRect: function () { return { left: 10, top: 10, width: 100, height: 100 }; },
    appendChild: function (c) { c.parentNode = el; el.children.push(c); return c; },
    removeChild: function (c) { var i = el.children.indexOf(c); if (i >= 0) el.children.splice(i, 1); },
    addEventListener: function () { },
    removeEventListener: function () { },
    querySelector: function () { return null; },
    querySelectorAll: function () { return []; },
    setAttribute: function (k, v) { el._attrs[k] = String(v); },
    getAttribute: function (k) { return el._attrs[k] === undefined ? null : el._attrs[k]; },
    closest: function () { return null; }
  };
  return el;
}
var appEl = makeEl('div', 'app');
global.document = {
  body: makeEl('body'),
  getElementById: function (id) {
    if (id === 'app') return appEl;
    if (!registry[id]) registry[id] = makeEl('div', id);
    return registry[id];
  },
  createElement: function (tag) { return makeEl(tag); },
  addEventListener: function () { },
  querySelector: function () { return null; },
  querySelectorAll: function () { return []; },
  elementFromPoint: function () { return null; }
};

const DIR = path.join(__dirname, '..', 'js');
require(path.join(DIR, 'util.js'));
require(path.join(DIR, 'data.js'));
require(path.join(DIR, 'engine.js'));
require(path.join(DIR, 'map.js'));
require(path.join(DIR, 'ui.js'));
require(path.join(DIR, 'main.js'));

const STS = globalThis.STS;

/* ---------- localStorage 桩（Node 环境无浏览器存储） ---------- */
if (typeof globalThis.localStorage === 'undefined') {
  var _ls = {};
  globalThis.localStorage = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(_ls, k) ? _ls[k] : null; },
    setItem: function (k, v) { _ls[k] = String(v); },
    removeItem: function (k) { delete _ls[k]; }
  };
}

var failCount = 0;
function step(name, fn) {
  try {
    fn();
    console.log('  OK  ' + name);
  } catch (e) {
    failCount++;
    console.error('  FAIL ' + name + '\n       ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
  }
}
function assert(c, m) { if (!c) throw new Error(m || 'assert failed'); }
function valid(label) {
  assert(typeof appEl.innerHTML === 'string', label + '：无 HTML');
  assert(appEl.innerHTML.length > 50, label + '：内容过少');
  var bad = appEl.innerHTML.match(/undefined|NaN|\[object Object\]/);
  assert(!bad, label + '：渲染结果包含 ' + bad);
}

console.log('\n[A] 界面渲染');

step('标题界面', function () {
  STS.UI.render();
  valid('标题界面');
  assert(appEl.innerHTML.indexOf('深渊尖塔') >= 0, '缺少标题');
  assert(appEl.innerHTML.indexOf('data-act="start"') >= 0, '缺少开始按钮');
});

step('地图界面与顶栏', function () {
  var g = STS.startRun('render-map');
  assert(g.screen === 'map', '开局未进入地图');
  valid('地图界面');
  assert(appEl.innerHTML.indexOf('id="topbar"') >= 0, '缺少顶栏');
  assert(appEl.innerHTML.indexOf('map-node available') >= 0, '没有可进入节点');
});

step('地图节点使用百分比坐标且横向不越界', function () {
  for (var act = 1; act <= 3; act++) {
    var map = STS.buildMap(act, STS.util.makeRng(act * 31));
    Object.keys(map.nodes).forEach(function (id) {
      var n = map.nodes[id];
      assert(typeof n.xPct === 'number', '节点缺少百分比坐标：' + id);
      assert(n.xPct >= 5 && n.xPct <= 95, '节点横向越界：' + n.xPct + '%');
    });
  }
  STS.startRun('render-map-pct');
  var html = appEl.innerHTML;
  var pctNodes = html.match(/left:[\d.]+%;top:\d+px/g) || [];
  assert(pctNodes.length > 10, '百分比定位的节点数量异常：' + pctNodes.length);
  assert(!/left:\d+px;top:\d+px/.test(html), '地图仍存在像素定位的节点');
  console.log('       地图节点 ' + pctNodes.length + ' 个，全部使用百分比定位');
});

step('战斗界面（敌人/手牌/能量/意图）', function () {
  var g = STS.getGame();
  g.startCombat(['jawWorm', 'acidSlime'], 'monster');
  STS.UI.render();
  valid('战斗界面');
  var h = appEl.innerHTML;
  assert(h.indexOf('id="combat"') >= 0, '缺少战斗容器');
  assert(h.indexOf('class="intent"') >= 0, '缺少敌人意图');
  assert(h.indexOf('data-act="endturn"') >= 0, '缺少结束回合按钮');
  assert((h.match(/class="card-cost"/g) || []).length === g.combat.hand.length, '手牌数量渲染不一致');
});

step('出牌后渲染（含浮动数字特效路径）', function () {
  var g = STS.getGame();
  STS.UI.selectedIndex = 0;
  g.playCard(0, 0);
  STS.UI.render();
  valid('出牌后');
});

step('敌人回合后渲染', function () {
  var g = STS.getGame();
  g.endPlayerTurn();
  STS.UI.render();
  valid('敌人回合后');
});

step('普通战斗奖励界面', function () {
  var g = STS.getGame();
  g.combat.enemies.forEach(function (e) { e.hp = 0; e.alive = false; });
  g.endPlayerTurn();
  STS.UI.render();
  valid('奖励界面');
  assert(appEl.innerHTML.indexOf('战斗胜利') >= 0, '未显示胜利面板');
  assert((appEl.innerHTML.match(/data-act="rewardcard"/g) || []).length === 3, '奖励卡数量不是 3');
});

step('精英奖励（含遗物）界面', function () {
  var g = STS.getGame();
  g.closeReward();
  g.startCombat(['gremlinNob'], 'elite');
  g.combat.enemies.forEach(function (e) { e.hp = 0; e.alive = false; });
  g.endPlayerTurn();
  STS.UI.render();
  valid('精英奖励界面');
  assert(appEl.innerHTML.indexOf('data-act="rewardrelic"') >= 0, '精英未掉落遗物');
});

step('点击遗物可查看效果弹窗', function () {
  var g = STS.getGame();
  assert(g.player.relics.length > 0, '玩家无遗物，无法测试');
  g.relicView = g.player.relics[0];
  STS.UI.render();
  var html = appEl.innerHTML;
  assert(html.indexOf('data-act="closerelic"') >= 0, '未渲染遗物详情弹窗');
  assert(html.indexOf(STS.RELICS[g.player.relics[0]].name) >= 0, '弹窗未显示遗物名称');
  g.relicView = null;
  STS.UI.render();
  assert(appEl.innerHTML.indexOf('data-act="closerelic"') < 0, '关闭后弹窗未消失');
});

step('存档与读档（继续游戏）', function () {
  var g = STS.startRun('save-test-种子');
  g.player.hp = 50;
  g.player.gold = 123;
  g.player.relics.push('vajra');
  STS.saveGame(g);
  assert(STS.hasSave(), '保存后应有存档');
  var g2 = STS.loadGame();
  assert(g2 && g2.player.hp === 50, '读档后生命未恢复');
  assert(g2.player.gold === 123, '读档后金币未恢复');
  assert(g2.player.relics.indexOf('vajra') >= 0, '读档后遗物未恢复');
  assert(g2.map && g2.map.rowCount === 13, '读档后地图未恢复');
  assert(typeof g2.player.deck[0].name === 'function', '读档后卡牌方法丢失（非 Card 实例）');
  assert(g2.seed === 'save-test-种子', '读档后种子未恢复');
  STS.clearSave();
  assert(!STS.hasSave(), '清除后不应再有存档');
});


step('休息点/宝箱/商店/事件界面', function () {
  var g = STS.getGame();
  ['rest', 'treasure', 'shop', 'event'].forEach(function (type) {
    var nodeId = null;
    Object.keys(g.map.nodes).forEach(function (id) {
      if (!nodeId && g.map.nodes[id].type === type) nodeId = id;
    });
    if (!nodeId) throw new Error('地图缺少节点：' + type);
    g.map.rows[0].length = 0;
    g.map.rows[0].push(g.map.nodes[nodeId]);
    g.currentNodeId = null;
    assert(g.enterNode(nodeId), '无法进入 ' + type);
    STS.UI.render();
    valid(type + ' 界面');
    if (type === 'treasure') { g.openTreasure(); STS.UI.render(); valid('宝箱开启后'); }
    if (type === 'shop') {
      g.player.gold = 999;
      g.shopBuyCard(0);
      g.shopRemoveCard();
      if (g.pending) g.choosePendingCard(g.pending.cards[0]);
      STS.UI.render(); valid('购物后商店界面');
    }
    if (type === 'event') {
      g.chooseEventOption(0);
      STS.UI.render(); valid('事件结算后');
    }
    g.overlay = null; g.pending = null; g.screen = 'map';
  });
});

step('流浪铁匠事件：选择后出现继续按钮（不卡死）', function () {
  var g = STS.getGame();
  var ev = STS.EVENTS.filter(function (e) { return e.id === 'wanderingSmith'; })[0];
  assert(ev, '未找到流浪铁匠事件');
  g.player.gold = 100;
  g.overlay = { type: 'event', data: ev, result: null, done: false };
  STS.UI.render();
  assert(appEl.innerHTML.indexOf('data-act="eventoption"') >= 0, '未显示事件选项');

  g.chooseEventOption(0);
  STS.UI.render();
  assert(appEl.innerHTML.indexOf('data-act="pick"') >= 0, '未弹出选牌窗口');

  g.choosePendingCard(g.pending.cards[0]);
  STS.UI.render();
  assert(appEl.innerHTML.indexOf('data-act="closeevent"') >= 0, '选牌后未出现继续按钮');
  g.closeEvent();
  STS.UI.render();
  valid('事件结束');
});

step('牌组查看与锻造选牌弹窗', function () {
  var g = STS.getGame();
  g.viewDeck();
  STS.UI.render();
  valid('牌组界面');
  assert(appEl.innerHTML.indexOf('data-act="closepending"') >= 0, '牌组弹窗缺少关闭按钮');
  g.closePending();
  g.restUpgrade();
  STS.UI.render();
  valid('锻造选牌界面');
  assert(appEl.innerHTML.indexOf('data-act="pick"') >= 0, '锻造弹窗没有可选卡牌');
  g.closePending();
});

step('手牌满载（10 张）仍完整落在可见区域内', function () {
  var g = STS.getGame();
  g.startCombat(['jawWorm'], 'monster');
  while (g.combat.hand.length < 10) g.combat.hand.push(new STS.Card('strike'));
  STS.UI.render();
  var html = appEl.innerHTML;
  var cards = html.split('data-act="card"').length - 1;
  assert(cards === 10, '渲染的手牌数量不是 10：' + cards);
  var re = /margin-left:(-?\d+)px/g, m, negative = 0, applied = 0;
  while ((m = re.exec(html)) !== null) { negative += parseInt(m[1], 10); applied++; }
  assert(applied === cards - 1, '重叠样式未覆盖全部后续卡牌');
  var total = cards * 138 + (cards - 1) * 8 + negative;
  assert(total <= 940, '手牌总宽 ' + total + ' 超出可用区 938');
  assert(total > 300, '手牌过度重叠：' + total);
  console.log('       10 张手牌总宽 ' + total + 'px（可用 938px）');
});

step('首领战 → 通关界面', function () {
  var g = STS.getGame();
  g.act = 3;
  g.startCombat(['abyssalLord'], 'boss');
  g.combat.enemies.forEach(function (e) { e.hp = 0; e.alive = false; });
  g.endPlayerTurn();
  STS.UI.render(); valid('首领奖励界面');
  g.closeReward();
  assert(g.victory, '击败最终首领后未判定通关');
  STS.UI.render(); valid('通关界面');
  assert(appEl.innerHTML.indexOf('登 顶') >= 0, '未显示通关标题');
});

step('失败界面', function () {
  var g = STS.getGame();
  g.startCombat(['jawWorm'], 'monster');
  g.player.hp = 1;
  g.endPlayerTurn();
  g.endPlayerTurn();
  STS.UI.render();
  valid('失败界面');
  assert(appEl.innerHTML.indexOf('倒下') >= 0, '未显示失败面板');
});

console.log('\n渲染检查完成：' + (failCount ? failCount + ' 项失败' : '全部通过'));
process.exitCode = failCount ? 1 : 0;
