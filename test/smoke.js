/* 无头冒烟测试：不依赖浏览器，验证游戏逻辑不报错
   运行： node test/smoke.js
*/
const path = require('path');
const DIR = path.join(__dirname, '..', 'js');
require(path.join(DIR, 'util.js'));
require(path.join(DIR, 'data.js'));
require(path.join(DIR, 'engine.js'));
require(path.join(DIR, 'map.js'));

const STS = globalThis.STS;
const { util, Card, CARDS, ENEMIES, RELICS } = STS;

let passed = 0;
function ok(name, fn) {
  try {
    fn();
    passed++;
    console.log('  OK  ' + name);
  } catch (e) {
    console.error('  FAIL ' + name + '\n       ' + e.message);
    process.exitCode = 1;
  }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || '断言失败'); }

console.log('\n[1] 卡牌数据');
ok('所有卡牌可实例化并生成描述', () => {
  Object.keys(CARDS).forEach(id => {
    const base = new Card(id);
    const up = new Card(id, true);
    assert(typeof base.text() === 'string' && base.text().length > 0, id + ' 描述为空');
    assert(base.name().length > 0, id + ' 无名称');
    assert(typeof base.def.play === 'function', id + ' 缺少 play');
    up.text();
  });
});

console.log('\n[2] 每张卡牌实战打出');
ok('逐张打出（普通/升级版）无异常', () => {
  Object.keys(CARDS).forEach(id => {
    [false, true].forEach(upgraded => {
      const g = STS.createGame('card-' + id);
      g.newRun();
      g.startCombat(['jawWorm', 'acidSlime'], 'monster');
      const c = g.combat;
      c.player.block = 12;
      c.hand.length = 0;
      const card = new Card(id, upgraded);
      c.hand.push(card);
      c.energy = 9;
      const before = c.enemies.map(e => e.hp).join(',');
      g.playCard(0, 0);
      const after = c.enemies.map(e => e.hp).join(',');
      if (card.type() === 'attack') {
        assert(before !== after || !c.enemies[0].alive, id + ' 攻击牌未造成伤害');
      }
      assert(g.player.hp >= 0, id + ' 生命值异常');
    });
  });
});

console.log('\n[3] 敌人 AI');
ok('每个敌人的每种招式可执行', () => {
  Object.keys(ENEMIES).forEach(id => {
    const def = ENEMIES[id];
    const g = STS.createGame('enemy-' + id);
    g.newRun();
    g.player.maxHp = 9999; g.player.hp = 9999;
    g.startCombat([id], def.elite ? 'elite' : def.boss ? 'boss' : 'monster');
    const seen = {};
    for (let t = 0; t < 14 && g.combat && !g.combat.over; t++) {
      const e = g.combat.enemies[0];
      if (e.alive) seen[e.intentId] = true;
      g.player.hp = 9999;
      e.hp = e.maxHp;
      g.endPlayerTurn();
    }
    Object.keys(def.moves).forEach(m => assert(seen[m], id + ' 未使用招式：' + m));
  });
});

console.log('\n[4] 敌人意图数值');
ok('意图伤害计算正确', () => {
  const g = STS.createGame('intent');
  g.newRun();
  g.startCombat(['jawWorm'], 'monster');
  const e = g.combat.enemies[0];
  assert(g.intentDamage(e) === 11, '初始颚虫意图应为 11，实际 ' + g.intentDamage(e));
  e.status.strength = 2;
  assert(g.intentDamage(e) === 13, '力量加成计算错误');
  e.status.weak = 1;
  assert(g.intentDamage(e) === Math.floor(13 * 0.75), '虚弱修正错误');
  g.combat.player.status.vulnerable = 1;
  assert(g.intentDamage(e) === Math.floor(Math.floor(13 * 0.75) * 1.5), '易伤修正错误');
});

console.log('\n[5] 伤害与格挡');
ok('格挡优先吸收，溢出扣血', () => {
  const g = STS.createGame('dmg');
  g.newRun();
  g.startCombat(['jawWorm'], 'monster');
  g.combat.player.block = 8;
  const hpBefore = g.player.hp;
  g.endPlayerTurn();
  assert(g.combat.player.block === 0, '格挡应在新回合清零');
  assert(g.player.hp === hpBefore - 3, '溢出伤害计算错误，实际扣血 ' + (hpBefore - g.player.hp));
});

console.log('\n[6] 地图');
ok('三幕地图连通且可从起点抵达首领', () => {
  [1, 2, 3].forEach(act => {
    for (let s = 0; s < 30; s++) {
      const rng = util.makeRng(act * 1000 + s);
      const map = STS.buildMap(act, rng);
      const q = map.rows[0].map(n => n.id);
      const seen = {};
      q.forEach(id => { seen[id] = true; });
      while (q.length) {
        const id = q.shift();
        (map.edges[id] || []).forEach(to => {
          if (!seen[to]) { seen[to] = true; q.push(to); }
        });
      }
      const bossNode = map.rows[map.rows.length - 1][0];
      assert(seen[bossNode.id], '第 ' + act + ' 幕首领不可达');
      map.rows.forEach(row => row.forEach(n => {
        if (n.row < map.rows.length - 1) {
          assert((map.edges[n.id] || []).length > 0, '第 ' + act + ' 幕存在无出口节点');
        }
      }));
    }
  });
});

console.log('\n[7] 遗物');
ok('全部遗物可获取且钩子不报错', () => {
  Object.keys(RELICS).forEach(id => {
    const g = STS.createGame('relic-' + id);
    g.newRun();
    g.grantRelic(id);
    g.startCombat(['jawWorm'], 'monster');
    g.combat.hand.push(new Card('strike'));
    g.combat.energy = 9;
    g.playCard(g.combat.hand.length - 1, 0);
    g.endPlayerTurn();
  });
});

console.log('\n[8] 商店 / 休息 / 事件');
ok('商店购买、移除卡牌、锻造均可用', () => {
  const g = STS.createGame('shop');
  g.newRun();
  g.player.gold = 5000;
  let shopNode = null;
  Object.keys(g.map.nodes).forEach(id => {
    if (g.map.nodes[id].type === 'shop' && !shopNode) shopNode = id;
  });
  assert(shopNode, '地图中没有商店节点');
  g.map.rows[0].length = 0;
  g.map.rows[0].push(g.map.nodes[shopNode]);
  assert(g.canEnterNode(shopNode), '无法进入商店');
  g.enterNode(shopNode);
  assert(g.overlay && g.overlay.type === 'shop', '商店未打开');
  assert(g.shopBuyCard(0), '购买卡牌失败');
  assert(g.shopRemoveCard(), '移除服务未开启');
  if (g.pending) g.choosePendingCard(g.pending.cards[0]);
  g.closeShop();

  const g2 = STS.createGame('rest');
  g2.newRun();
  const restNode = Object.keys(g2.map.nodes).find(id => g2.map.nodes[id].type === 'rest');
  assert(restNode, '地图中没有休息点');
  g2.map.rows[0].length = 0;
  g2.map.rows[0].push(g2.map.nodes[restNode]);
  assert(g2.enterNode(restNode), '无法进入休息点');
  g2.player.hp = 10;
  g2.restHeal();
  assert(g2.player.hp > 10, '休息未回血');
  g2.overlay = { type: 'rest' };
  g2.restUpgrade();
  assert(g2.pending, '锻造未弹出选牌');
  g2.choosePendingCard(g2.pending.cards[0]);
});

ok('所有事件的全部分支可执行', () => {
  STS.EVENTS.forEach(ev => {
    ev.options.forEach((opt, i) => {
      const g = STS.createGame('ev-' + ev.id + i);
      g.newRun();
      g.player.gold = 300;
      g.player.hp = 60;
      g.overlay = { type: 'event', data: ev, result: null, done: false };
      g.chooseEventOption(i);
      if (g.pending) g.choosePendingCard(g.pending.cards[0]);
      assert(g.player.hp <= g.player.maxHp && g.player.gold >= 0, '事件 ' + ev.id + ' 选项 ' + i + ' 后状态异常');
    });
  });
});

console.log('\n[8b] 事件后续流程');
ok('流浪铁匠：选牌完成 / 取消选牌 / 婉拒 都能继续（不卡死）', function () {
  var ev = STS.EVENTS.filter(function (e) { return e.id === 'wanderingSmith'; })[0];
  assert(ev, '未找到流浪铁匠事件');

  // 1) 支付升级并选择卡牌
  var g1 = STS.createGame('smith-1');
  g1.newRun();
  g1.player.gold = 100;
  g1.overlay = { type: 'event', data: ev, result: null, done: false };
  g1.chooseEventOption(0);
  assert(g1.pending, '未弹出选牌窗口');
  var upBefore = g1.player.deck.filter(function (c) { return c.upgraded; }).length;
  g1.choosePendingCard(g1.pending.cards[0]);
  assert(g1.player.deck.filter(function (c) { return c.upgraded; }).length === upBefore + 1, '卡牌未升级');
  assert(g1.overlay && g1.overlay.done === true, '选牌后事件未标记完成（界面会卡死）');

  // 2) 弹出选牌后取消
  var g2 = STS.createGame('smith-2');
  g2.newRun();
  g2.player.gold = 100;
  g2.overlay = { type: 'event', data: ev, result: null, done: false };
  g2.chooseEventOption(0);
  g2.closePending();
  assert(g2.overlay && g2.overlay.done === true, '取消选牌后事件未标记完成');

  // 3) 婉拒（回血）
  var g3 = STS.createGame('smith-3');
  g3.newRun();
  g3.player.hp = 40;
  g3.overlay = { type: 'event', data: ev, result: null, done: false };
  g3.chooseEventOption(1);
  assert(g3.player.hp > 40, '婉拒未回血');
  assert(g3.overlay && g3.overlay.done === true, '婉拒后事件未标记完成');
});

console.log('\n[9] 全流程自动模拟（随机 AI）');
function autoRun(seed) {
  const g = STS.createGame('auto-' + seed);
  g.newRun();
  const rng = util.makeRng(util.hashSeed(seed));
  let steps = 0, battles = 0, nodes = 0;
  while (!g.victory && steps++ < 30000) {
    if (!(g.player.hp <= g.player.maxHp && g.player.gold >= 0)) {
      throw new Error('状态异常于步骤 ' + steps);
    }
    if (g.pending) {
      if (g.pending.cb) {
        g.choosePendingCard(g.pending.cards[Math.floor(rng() * g.pending.cards.length)]);
      } else g.closePending();
      continue;
    }
    if (g.overlay) {
      const o = g.overlay;
      if (o.type === 'defeat') return { result: 'defeat', battles: battles, nodes: nodes, act: g.act };
      if (o.type === 'reward') {
        if (o.cards.length && !o.taken) g.takeRewardCard(o.cards[Math.floor(rng() * o.cards.length)]);
        battles++;
        g.closeReward();
      } else if (o.type === 'rest') {
        if (rng() < 0.5) g.restHeal(); else g.restUpgrade();
      } else if (o.type === 'treasure') {
        if (!o.opened) g.openTreasure(); else g.closeTreasure();
      } else if (o.type === 'shop') {
        g.shopBuyCard(Math.floor(rng() * o.data.cards.length));
        g.shopBuyRelic(Math.floor(rng() * o.data.relics.length));
        g.shopRemoveCard();
        if (g.pending) g.choosePendingCard(g.pending.cards[0]);
        g.closeShop();
      } else if (o.type === 'event') {
        const idx = Math.floor(rng() * o.data.options.length);
        g.chooseEventOption(idx);
        if (g.pending) g.choosePendingCard(g.pending.cards[0]);
        g.closeEvent();
      }
      continue;
    }
    if (g.screen === 'map') {
      const candidates = Object.keys(g.map.nodes).filter(id => g.canEnterNode(id));
      assert(candidates.length > 0, '地图无可前进节点（步骤 ' + steps + '）');
      g.enterNode(candidates[Math.floor(rng() * candidates.length)]);
      nodes++;
      continue;
    }
    if (g.screen === 'combat') {
      const c = g.combat;
      if (!c || c.over) { continue; }
      if (c.phase !== 'player') continue;
      let played = true, guard = 0;
      while (played && !c.over && c.phase === 'player' && guard++ < 300) {
        played = false;
        for (let i = 0; i < c.hand.length; i++) {
          if (g.cardPlayable(c.hand[i])) {
            const target = Math.floor(rng() * Math.max(1, c.enemies.filter(e => e.alive).length));
            played = g.playCard(i, target) === true;
            break;
          }
        }
      }
      if (!c.over) g.endPlayerTurn();
      continue;
    }
    break;
  }
  if (g.victory) return { result: 'victory', battles: battles, nodes: nodes, act: g.act };
  return { result: g.screen === 'combat' || (g.overlay && g.overlay.type === 'defeat') ? 'defeat' : 'timeout', battles: battles, nodes: nodes, act: g.act };
}

ok('8 局随机模拟：无异常且能推进剧情', () => {
  let wins = 0, loss = 0;
  for (let i = 0; i < 8; i++) {
    const r = autoRun('seed-' + i);
    if (r.result === 'victory') wins++;
    else if (r.result === 'defeat') loss++;
    else throw new Error('第 ' + i + ' 局未正常结束：' + r.result);
    console.log('       第 ' + i + ' 局：' + r.result + '，到达第 ' + r.act + ' 幕，通过 ' + r.nodes + ' 个节点，完成 ' + r.battles + ' 场战斗');
    assert(r.nodes > 0, '第 ' + i + ' 局未推进任何节点');
    assert(r.battles > 0, '第 ' + i + ' 局未进行任何战斗');
  }
  console.log('       结果：胜利 ' + wins + ' 局，失败 ' + loss + ' 局');
});

console.log('\n测试完成：' + passed + ' 项通过' + (process.exitCode ? '，存在失败' : '，全部成功'));
