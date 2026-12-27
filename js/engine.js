/* ===== 战斗与冒险核心引擎（无 DOM 依赖） ===== */
(function (root) {
  'use strict';
  var STS = (root.STS = root.STS || {});
  var util = STS.util;
  var Card = STS.Card;
  var CARDS = STS.CARDS, ENEMIES = STS.ENEMIES, RELICS = STS.RELICS, EVENTS = STS.EVENTS;

  var RELIC_TIERS = {
    common: ['vajra', 'anchor', 'bloodVial', 'luckyCoin', 'bronzeCore', 'goldenIdol', 'penNib'],
    uncommon: ['ornamentalFan', 'tungstenRod', 'magicFlower', 'strawberry'],
    rare: ['eternalGear', 'philosophersStone', 'ironHeart']
  };

  var HAND_SIZE = 5;
  var BASE_ENERGY = 3;
  var HAND_LIMIT = 10;

  /* ---------- 难度：普通(0) + 进阶1–5，逐级递增 ----------
     普通难度保持基准，既有数值测试不受影响；
     从第一幕起，进阶档的敌人生命与伤害就逐档明显增强，
     资源收紧、休息/首领回血减少则贯穿全流程。 */
  var DIFFICULTIES = [
    { name: '普通', startGold: 60, restHealPct: 0.25, bossHealPct: 0.55,
      actHp: { 1: 1,    2: 1.12, 3: 1.25 }, actDmg: { 1: 0, 2: 1, 3: 2 } },
    { name: '进阶1', startGold: 52, restHealPct: 0.22, bossHealPct: 0.45,
      actHp: { 1: 1.10, 2: 1.22, 3: 1.38 }, actDmg: { 1: 1, 2: 2, 3: 4 } },
    { name: '进阶2', startGold: 44, restHealPct: 0.20, bossHealPct: 0.38,
      actHp: { 1: 1.20, 2: 1.34, 3: 1.52 }, actDmg: { 1: 2, 2: 3, 3: 6 } },
    { name: '进阶3', startGold: 36, restHealPct: 0.18, bossHealPct: 0.32,
      actHp: { 1: 1.28, 2: 1.42, 3: 1.60 }, actDmg: { 1: 2, 2: 4, 3: 7 } },
    { name: '进阶4', startGold: 28, restHealPct: 0.16, bossHealPct: 0.26,
      actHp: { 1: 1.38, 2: 1.54, 3: 1.75 }, actDmg: { 1: 3, 2: 5, 3: 8 } },
    { name: '进阶5', startGold: 22, restHealPct: 0.14, bossHealPct: 0.20,
      actHp: { 1: 1.50, 2: 1.68, 3: 1.90 }, actDmg: { 1: 4, 2: 7, 3: 10 } }
  ];
  function diffOf(g) { return DIFFICULTIES[g.difficulty] || DIFFICULTIES[0]; }

  /* ---------- 状态效果元信息（用于 UI 显示） ---------- */
  var STATUS_META = {
    strength: { name: '力量', desc: '攻击伤害提升（永久存在于本场战斗）。', kind: 'buff', icon: '💪' },
    dexterity: { name: '敏捷', desc: '获得的格挡提升。', kind: 'buff', icon: '🌀' },
    ritual: { name: '仪式', desc: '每回合提升等量力量。', kind: 'buff', icon: '🕯️' },
    metallicize: { name: '金属化', desc: '每回合结束时获得等量格挡。', kind: 'buff', icon: '⚙️' },
    thorns: { name: '荆棘', desc: '受到攻击时反弹等量伤害。', kind: 'buff', icon: '🌵' },
    regen: { name: '再生', desc: '每回合结束回复等量生命，之后层数 -1。', kind: 'buff', icon: '💚' },
    artifact: { name: '神器', desc: '每层可抵消一次负面状态。', kind: 'buff', icon: '💠' },
    vulnerable: { name: '易伤', desc: '受到的攻击伤害提升 50%。', kind: 'debuff', icon: '💔' },
    weak: { name: '虚弱', desc: '造成的攻击伤害降低 25%。', kind: 'debuff', icon: '🩶' },
    frail: { name: '脆弱', desc: '获得的格挡降低 25%。', kind: 'debuff', icon: '🥀' },
    poison: { name: '中毒', desc: '回合结束时按层数失去生命，之后层数 -1。', kind: 'debuff', icon: '☠️' }
  };

  function createGame(seedStr) {
    var seedNum = util.hashSeed(seedStr);
    var rng = util.makeRng(seedNum);

    var g = {
      seed: seedStr,
      rng: rng,
      act: 1,
      difficulty: 0,
      player: { hp: 80, maxHp: 80, gold: DIFFICULTIES[0].startGold, deck: [], relics: [] },
      combat: null,
      map: null,
      currentRow: -1,
      currentNodeId: null,
      visited: [],
      screen: 'title',
      overlay: null,
      pending: null,
      relicView: null,
      log: [],
      fx: [],
      victory: false,
      floorLabel: ''
    };

    g.logMsg = function (msg) {
      g.log.push(msg);
      if (g.log.length > 40) g.log.shift();
    };

    /* ---------------- 遗物辅助 ---------------- */
    g.hasRelic = function (id) { return g.player.relics.indexOf(id) >= 0; };
    g.relicTier = function (id) {
      for (var t in RELIC_TIERS) if (RELIC_TIERS[t].indexOf(id) >= 0) return t;
      return 'special';
    };
    g.grantRelic = function (id) {
      if (g.hasRelic(id)) return false;
      g.player.relics.push(id);
      var def = RELICS[id];
      if (def.onPickup) def.onPickup(g);
      g.logMsg('获得遗物：' + def.name);
      return true;
    };
    g.grantRandomRelic = function (tier) {
      var pool = (RELIC_TIERS[tier] || RELIC_TIERS.common).filter(function (id) { return !g.hasRelic(id); });
      if (!pool.length) {
        var all = [];
        for (var t in RELIC_TIERS) all = all.concat(RELIC_TIERS[t]);
        pool = all.filter(function (id) { return !g.hasRelic(id); });
      }
      if (!pool.length) return false;
      return g.grantRelic(util.pick(rng, pool));
    };

    /* ---------------- 牌组 ---------------- */
    g.startingDeck = function () {
      var deck = [];
      var i;
      for (i = 0; i < 5; i++) deck.push(new Card('strike'));
      for (i = 0; i < 4; i++) deck.push(new Card('defend'));
      deck.push(new Card('bash'));
      return deck;
    };

    g.newRun = function (level) {
      g.difficulty = Math.max(0, Math.min(DIFFICULTIES.length - 1, parseInt(level, 10) || 0));
      g.act = 1;
      g.player = { hp: 80, maxHp: 80, gold: diffOf(g).startGold, deck: g.startingDeck(), relics: [] };
      g.grantRelic('burningBlood');
      g.log.length = 0;
      g.enterAct(1);
    };

    g.enterAct = function (act) {
      g.act = act;
      g.map = STS.buildMap(act, rng);
      g.currentRow = -1;
      g.currentNodeId = null;
      g.visited = [];
      g.screen = 'map';
      g.overlay = null;
      g.combat = null;
      g.floorLabel = STS.ENCOUNTERS[act].name;
      g.logMsg('进入第 ' + act + ' 幕 · ' + g.floorLabel);
    };

    /* ---------------- 战斗初始化 ---------------- */
    function makeEnemy(id, hpBase) {
      var def = ENEMIES[id];
      var base = hpBase == null ? util.randInt(rng, def.hp[0], def.hp[1]) : hpBase;
      var hp = Math.max(1, Math.round(base * (diffOf(g).actHp[g.act] || 1)));
      var e = {
        uid: 'e' + (++makeEnemy.counter),
        id: id, def: def, name: def.name, art: def.art,
        hp: hp, maxHp: hp, block: 0, status: {}, alive: true, turn: 0, history: [], intent: null
      };
      if (def.passive) {
        if (def.passive.metallicize) e.status.metallicize = def.passive.metallicize;
        if (def.passive.thorns) e.status.thorns = def.passive.thorns;
      }
      return e;
    }
    makeEnemy.counter = 0;

    g.startCombat = function (enemyIds, kind) {
      var mobKind = kind || 'monster';
      // 第一幕前 2 个普通战斗：单怪 26，双怪 20/13（总和 33），再按难度倍率缩放
      var earlyBase = (g.act === 1 && mobKind === 'monster' && enemyIds.length <= 2)
        ? (enemyIds.length === 1 ? [26] : [20, 13])
        : null;
      var c = {
        kind: mobKind,
        enemies: enemyIds.map(function (id, i) {
          return makeEnemy(id, earlyBase ? earlyBase[i] : null);
        }),
        player: { block: 0, status: {}, flags: {} },
        energy: 0, maxEnergy: BASE_ENERGY,
        drawPile: util.shuffle(rng, g.player.deck.map(function (c2) { return c2.copy(); })),
        hand: [], discardPile: [], exhaustPile: [],
        turn: 0, phase: 'player', over: false,
        attackCountThisTurn: 0, totalAttackCount: 0,
        doubleNextDamage: false, playTwiceLeft: 0
      };
      g.combat = c;
      g.screen = 'combat';
      g.overlay = null;

      // 能量上限（遗物）
      c.maxEnergy = BASE_ENERGY;
      g.player.relics.forEach(function (id) {
        var r = RELICS[id];
        if (r && r.energyBonus) c.maxEnergy += r.energyBonus;
      });

      c.enemies.forEach(function (e) { chooseIntent(e); });
      ensureEarlyGroupIntents();

      // 遗物：战斗开始
      g.player.relics.forEach(function (id) {
        var r = RELICS[id];
        if (r && r.onCombatStart) r.onCombatStart(g, apiBase());
      });

      startPlayerTurn();
      return c;
    };

    /* ---------------- 实体访问 ---------------- */
    function statusOf(ref) { return ref === 'player' ? g.combat.player.status : ref.status; }
    function blockOf(ref) { return ref === 'player' ? g.combat.player.block : ref.block; }
    function targetIdOf(ref) { return ref === 'player' ? 'player' : ref.uid; }

    /* ---------------- 伤害核心 ---------------- */
    function computeAttackDamage(attackerRef, targetRef, base, opts) {
      opts = opts || {};
      var mult = opts.strMult || 1;
      var amount = base + (statusOf(attackerRef).strength || 0) * mult;
      // 第 2/3 幕敌人每次攻击额外增伤（与意图显示的加成顺序保持一致）
      if (attackerRef !== 'player') amount += (diffOf(g).actDmg[g.act] || 0);
      if (statusOf(attackerRef).weak > 0) amount = Math.floor(amount * 0.75);
      if (statusOf(targetRef).vulnerable > 0) amount = Math.floor(amount * 1.5);
      if (attackerRef === 'player' && g.combat.doubleNextDamage) {
        amount *= 2;
        g.combat.doubleNextDamage = false;
      }
      return Math.max(0, amount);
    }

    function applyDamageToEntity(ref, amount, isAttack) {
      if (amount <= 0) return 0;
      if (ref === 'player' && isAttack) {
        g.player.relics.forEach(function (id) {
          var r = RELICS[id];
          if (r && r.modifyIncoming) amount = r.modifyIncoming(g, amount);
        });
        if (amount <= 0) amount = 0;
      }
      var blk = blockOf(ref);
      var absorbed = Math.min(blk, amount);
      var remaining = amount - absorbed;
      if (ref === 'player') g.combat.player.block -= absorbed;
      else ref.block -= absorbed;

      if (remaining > 0) {
        if (ref === 'player') g.player.hp -= remaining;
        else ref.hp -= remaining;
        if (absorbed > 0) pushFx('block', targetIdOf(ref), absorbed);
        pushFx('damage', targetIdOf(ref), remaining);
      } else {
        pushFx('block', targetIdOf(ref), absorbed);
      }
      checkDeath(ref);
      return remaining;
    }

    function directHpLoss(ref, amount) {
      if (amount <= 0) return;
      if (ref === 'player') g.player.hp -= amount;
      else ref.hp -= amount;
      pushFx('damage', targetIdOf(ref), amount);
      checkDeath(ref);
    }

    function checkDeath(ref) {
      if (ref === 'player') {
        if (g.player.hp <= 0) {
          g.player.hp = 0;
          endCombat(false);
        }
        return;
      }
      if (ref.hp <= 0 && ref.alive) {
        ref.hp = 0;
        ref.alive = false;
        ref.block = 0;
        g.logMsg(ref.name + ' 被击败了！');
        // 死亡特效：携带立绘与名字，供 UI 在敌人 DOM 移除后仍能播放消散动画
        pushFx('death', targetIdOf(ref), 0, null, { art: ref.art, name: ref.name });
      }
    }

    // source 用于播放弹道（谁打谁）；extra 可附加立绘/名字等展示信息
    function pushFx(kind, targetId, amount, source, extra) {
      var fx = { kind: kind, target: targetId, amount: amount, source: source };
      if (extra) {
        for (var k in extra) {
          if (Object.prototype.hasOwnProperty.call(extra, k)) fx[k] = extra[k];
        }
      }
      g.fx.push(fx);
    }

    function attackResolver(attackerRef, times, targetGetter, baseAmount, opts) {
      var dealt = 0;
      for (var i = 0; i < times; i++) {
        var target = targetGetter();
        if (!target || (target !== 'player' && !target.alive)) {
          // 目标死亡后改打其余敌人中的第一个
          var alive = g.combat.enemies.filter(function (e) { return e.alive; });
          if (!alive.length) break;
          if (target === 'player') break;
          target = alive[0];
        }
        pushFx('cast', targetIdOf(target), 0, targetIdOf(attackerRef));
        var amt = computeAttackDamage(attackerRef, target, baseAmount, opts);
        dealt += applyDamageToEntity(target, amt, true);
        // 荆棘反弹
        if (target !== 'player' && attackerRef === 'player' && statusOf(target).thorns > 0) {
          directHpLoss('player', statusOf(target).thorns);
        }
      }
      return dealt;
    }

    function aliveEnemies() {
      return g.combat.enemies.filter(function (e) { return e.alive; });
    }

    /* ---------------- 状态调整 ---------------- */
    function applyStatus(ref, key, amount) {
      var st = statusOf(ref);
      var meta = STATUS_META[key] || {};
      if (meta.kind === 'debuff' && amount > 0) {
        if (ref === 'player') {
          if (st.artifact > 0) {
            st.artifact -= 1;
            pushFx('block', targetIdOf(ref), 1);
            g.logMsg('神器抵消了 ' + key);
            return;
          }
        }
      }
      st[key] = (st[key] || 0) + amount;
      if (st[key] < 0) st[key] = 0;
    }

    function reduceStatus(ref, key, amount) {
      var st = statusOf(ref);
      st[key] = Math.max(0, (st[key] || 0) - amount);
    }

    function gainBlock(ref, amount) {
      var st = statusOf(ref);
      var v = amount + (st.dexterity || 0);
      if (st.frail > 0) v = Math.floor(v * 0.75);
      if (ref === 'player') g.combat.player.block += v;
      else ref.block += v;
      pushFx('block', targetIdOf(ref), v);
    }

    /* ---------------- 抽牌 / 洗牌 ---------------- */
    function reshuffle() {
      var c = g.combat;
      if (!c.discardPile.length) return false;
      c.drawPile = util.shuffle(rng, c.discardPile);
      c.discardPile = [];
      return true;
    }

    function drawCards(n) {
      var c = g.combat;
      var drawn = 0;
      for (var i = 0; i < n; i++) {
        if (c.hand.length >= HAND_LIMIT) { g.logMsg('手牌已满，无法继续抽牌。'); break; }
        if (!c.drawPile.length && !reshuffle()) break;
        var card = c.drawPile.pop();
        c.hand.push(card);
        drawn++;
        pushFx('draw', 'hand', 0, null, {
          art: card.def.art, name: card.name(), type: card.type(),
          index: c.hand.length - 1, order: drawn - 1
        });
      }
      return drawn;
    }

    /* ---------------- 卡牌上下文 API ---------------- */
    function cardContext(card, target) {
      var c = g.combat;
      return {
        card: card,
        target: target,
        enemyForUI: true,
        handAlive: function () { return c.hand.slice(); },
        deckCount: function (pred) {
          return g.player.deck.filter(function (cc) { return pred(cc.id); }).length;
        },
        attack: function (target, amount, times, opts) {
          return attackResolver('player', times || 1, function () { return target; }, amount, opts);
        },
        attackAll: function (amount, times, opts) {
          var total = 0;
          for (var t = 0; t < (times || 1); t++) {
            var list = aliveEnemies();
            for (var i = 0; i < list.length; i++) {
              var target = list[i];
              if (!target.alive) continue;
              pushFx('cast', targetIdOf(target), 0, 'player');
              var amt = computeAttackDamage('player', target, amount, opts);
              total += applyDamageToEntity(target, amt, true);
              if (statusOf(target).thorns > 0) directHpLoss('player', statusOf(target).thorns);
            }
          }
          if (opts && opts.returnDamage) return total;
        },
        attackRandom: function (amount, times) {
          var list = aliveEnemies();
          return attackResolver('player', times || 1, function () {
            var l = aliveEnemies();
            return l.length ? util.pick(rng, l) : null;
          }, amount);
        },
        block: function (amount) { gainBlock('player', amount); },
        getBlock: function () { return c.player.block; },
        status: function (target, key, amount) {
          var ref = (target === 'player' || target === 'self') ? 'player' : target;
          applyStatus(ref, key, amount);
        },
        statusAll: function (key, amount) {
          aliveEnemies().forEach(function (e) { applyStatus(e, key, amount); });
        },
        reduceStatus: function (target, key, amount) {
          var ref = (target === 'player') ? 'player' : target;
          reduceStatus(ref, key, amount);
        },
        getStatus: function (target, key) {
          var ref = (target === 'player') ? 'player' : target;
          return statusOf(ref)[key] || 0;
        },
        draw: function (n) { drawCards(n); },
        energy: function (n) { c.energy += n; },
        loseHp: function (n) { directHpLoss('player', n); },
        heal: function (n) { healPlayer(n); },
        healPlayer: function (n) { healPlayer(n); },
        addToDiscard: function (id, upgraded) { c.discardPile.push(new Card(id, upgraded)); },
        addToHand: function (id, upgraded) {
          if (c.hand.length < HAND_LIMIT) c.hand.push(new Card(id, upgraded));
        },
        exhaustRandomHand: function (n) {
          for (var i = 0; i < n; i++) {
            var pool = c.hand.filter(function (cc) { return cc !== card; });
            if (!pool.length) break;
            var target = util.pick(rng, pool);
            removeCardFromHand(target, 'exhaust');
          }
        },
        exhaustHandWhere: function (pred) {
          var list = c.hand.filter(function (cc) { return cc !== card && pred(cc); });
          list.forEach(function (cc) { removeCardFromHand(cc, 'exhaust'); });
          return list.length;
        },
        setFlag: function (k, v) { c.player.flags[k] = v; },
        addPlayTwice: function (n) { c.playTwiceLeft += n; },
        doubleStatus: function (key) {
          var st = c.player.status;
          st[key] = (st[key] || 0) * 2;
        }
      };
    }

    function removeCardFromHand(card, dest) {
      var c = g.combat;
      var idx = c.hand.indexOf(card);
      if (idx < 0) return;
      c.hand.splice(idx, 1);
      if (dest === 'exhaust') {
        c.exhaustPile.push(card);
        pushFx('exhaust', 'exhaust', 0, null, {
          art: card.def.art, name: card.name(), type: card.type()
        });
        onExhaust();
      } else if (dest === 'discard') {
        c.discardPile.push(card);
      }
    }

    function onExhaust() {
      if (g.combat.player.flags.darkEmbrace) drawCards(1);
    }

    function healPlayer(n) {
      if (n <= 0) return;
      var before = g.player.hp;
      g.player.hp = Math.min(g.player.maxHp, g.player.hp + n);
      if (g.player.hp > before) pushFx('heal', 'player', g.player.hp - before);
    }

    /* ---------------- 玩家行动 ---------------- */
    g.cardPlayable = function (card) {
      var c = g.combat;
      if (!c || c.over || c.phase !== 'player') return false;
      var cost = card.cost();
      if (cost === 'X') return true;
      if (cost > c.energy) return false;
      if (card.def.canPlay && !card.def.canPlay(cardContext(card, null))) return false;
      return true;
    };

    g.playCard = function (handIndex, targetIndex) {
      var c = g.combat;
      if (!c || c.over || c.phase !== 'player') return false;
      var card = c.hand[handIndex];
      if (!card || !g.cardPlayable(card)) return false;

      var needsTarget = card.target() === 'enemy';
      var target = null;
      if (needsTarget) {
        var list = aliveEnemies();
        target = list[targetIndex] || list[0];
        if (!target) return false;
      }

      // 扣除费用
      if (card.cost() === 'X') {
        card.spent = c.energy;
        c.energy = 0;
      } else {
        c.energy -= card.cost();
      }

      removeCardFromHand(card, 'pending'); // 先移出手牌再结算，避免自引用
      g.logMsg('你打出了 ' + card.name());

      // 遗物：打出时
      g.player.relics.forEach(function (id) {
        var r = RELICS[id];
        if (r && r.onCardPlay) r.onCardPlay(g, card);
      });

      var ctx = cardContext(card, target);
      if (card.def.play) card.def.play(ctx);

      // 连击准备：攻击牌重打
      if (card.type() === 'attack' && c.playTwiceLeft > 0) {
        c.playTwiceLeft -= 1;
        if (!c.over) card.def.play(cardContext(card, target));
      }

      if (!c.over) {
        if (card.def.exhaust && !(card.upgraded && card.def.upExhaust === false)) {
          c.exhaustPile.push(card);
          pushFx('exhaust', 'exhaust', 0, null, {
            art: card.def.art, name: card.name(), type: card.type()
          });
          onExhaust();
        } else {
          c.discardPile.push(card);
        }
      }
      return true;
    };

    g.endPlayerTurn = function () {
      var c = g.combat;
      if (!c || c.over || c.phase !== 'player') return false;
      c.phase = 'enemy';
      // 手牌进入弃牌堆
      c.hand.forEach(function (card) { c.discardPile.push(card); });
      c.hand = [];

      // 回合末：中毒 / 金属化 / 负面状态递减
      tickEndOfTurn('player', function () {
        enemyPhase(startPlayerTurn);
      });
      return true;
    };

    function tickEndOfTurn(ref, done) {
      var st = statusOf(ref);
      if (st.poison > 0) {
        directHpLoss(ref, st.poison);
        st.poison -= 1;
      }
      if (st.metallicize > 0) gainBlock(ref, st.metallicize);
      if (st.regen > 0) {
        if (ref === 'player') healPlayer(st.regen);
        else { ref.hp = Math.min(ref.maxHp, ref.hp + st.regen); }
        st.regen -= 1;
      }
      ['vulnerable', 'weak', 'frail'].forEach(function (k) {
        if (st[k] > 0) st[k] -= 1;
      });
      if (typeof done === 'function') done();
    }

    function enemyPhase(done) {
      var c = g.combat;
      if (!c || c.over) return;
      var list = c.enemies.filter(function (e) { return e.alive; });
      var i = 0;
      (function next() {
        if (c.over) return;
        if (i >= list.length) {
          aliveEnemies().forEach(function (e) { chooseIntent(e); });
          ensureEarlyGroupIntents();
          checkCombatEnd();
          if (!c.over && done) done();
          return;
        }
        var e = list[i++];
        actEnemy(e, next);
      })();
    }

    function actEnemy(e, next) {
      var move = e.intentMove;
      if (!move) { next(); return; }
      e.block = 0; // 敌人回合开始清格挡
      if (e.status.ritual > 0) e.status.strength = (e.status.strength || 0) + e.status.ritual;

      if (move.damage) {
        attackResolver(e, move.times || 1, function () { return 'player'; }, move.damage);
      }
      if (move.block) gainBlock(e, move.block);
      if (move.strength) e.status.strength = (e.status.strength || 0) + move.strength;
      if (move.statusSelf) applyStatus(e, move.statusSelf.key, move.statusSelf.amount);
      if (move.statuses) {
        move.statuses.forEach(function (s) {
          var ref = s.to === 'player' ? 'player' : e;
          applyStatus(ref, s.key, s.amount);
        });
      }
      g.logMsg(e.name + ' 使用了「' + move.name + '」');
      e.history.push(e.intentId);
      e.turn += 1;

      if (g.combat.over) return;
      tickEndOfTurn(e, next);
    }

    function setIntent(e, moveId) {
      var move = e.def.moves[moveId];
      if (!move) return e.intent;
      e.intentId = moveId;
      e.intentMove = move;
      e.intent = {
        moveId: moveId,
        name: move.name,
        intent: move.intent,
        damage: move.damage,
        times: move.times || 1,
        block: move.block
      };
      return e.intent;
    }

    function chooseIntent(e) {
      return setIntent(e, e.def.ai(e, g, rng));
    }

    // 第一幕普通群怪：一个敌人只上诅咒(纯 debuff)，另一个只攻击(纯 attack)，两者不兼任
    function ensureEarlyGroupIntents() {
      var c = g.combat;
      if (!c || c.over || g.act !== 1 || c.kind !== 'monster') return;
      var alive = c.enemies.filter(function (e) { return e.alive; });
      if (alive.length < 2) return;

      function moveIds(e, type) {
        return Object.keys(e.def.moves).filter(function (id) {
          var m = e.def.moves[id];
          if (m.intent !== type) return false;
          if (type === 'debuff' && m.damage) return false;
          if (type === 'attack' && (m.statuses || m.statusSelf)) return false;
          return true;
        });
      }
      function isPure(e, type) {
        var m = e.intentMove;
        if (!m || m.intent !== type) return false;
        if (type === 'debuff' && m.damage) return false;
        if (type === 'attack' && (m.statuses || m.statusSelf)) return false;
        return true;
      }

      // 先固定一个敌人只上诅咒
      var curser = null, curses = [];
      for (var i = 0; i < alive.length; i++) {
        var cs = moveIds(alive[i], 'debuff');
        if (cs.length) { curser = alive[i]; curses = cs; break; }
      }
      if (curser && !isPure(curser, 'debuff')) {
        setIntent(curser, curses[curser.turn % curses.length]);
      }

      // 其余敌人中固定一个只攻击；上诅咒者绝不参与攻击
      if (curser) {
        for (var j = 0; j < alive.length; j++) {
          if (alive[j] === curser) continue;
          var as = moveIds(alive[j], 'attack');
          if (as.length) {
            if (!isPure(alive[j], 'attack')) setIntent(alive[j], as[alive[j].turn % as.length]);
            break;
          }
        }
      }
    }

    // 敌人意图显示的实际伤害（含力量/虚弱/玩家易伤）
    g.intentDamage = function (e) {
      if (!e.intent || !e.intent.damage) return 0;
      var amount = e.intent.damage + (e.status.strength || 0) + (diffOf(g).actDmg[g.act] || 0);
      if (e.status.weak > 0) amount = Math.floor(amount * 0.75);
      if (g.combat && g.combat.player.status.vulnerable > 0) amount = Math.floor(amount * 1.5);
      g.player.relics.forEach(function (id) {
        var rDef = RELICS[id];
        if (rDef && rDef.modifyIncoming) amount = rDef.modifyIncoming(g, amount);
      });
      return Math.max(0, amount);
    };

    function startPlayerTurn() {
      var c = g.combat;
      if (!c || c.over) return;
      if (!c.player.flags.barricade) c.player.block = 0;
      c.turn += 1;
      c.phase = 'player';
      c.attackCountThisTurn = 0;
      c.playTwiceLeft = 0;
      c.energy = c.maxEnergy;
      var extra = 0;
      g.player.relics.forEach(function (id) {
        var r = RELICS[id];
        if (r && r.handBonus) extra += r.handBonus;
      });
      drawCards(HAND_SIZE + extra);
    }

    function checkCombatEnd() {
      var c = g.combat;
      if (!c || c.over) return;
      if (g.player.hp <= 0) endCombat(false);
      else if (aliveEnemies().length === 0) endCombat(true);
    }

    function endCombat(won) {
      var c = g.combat;
      if (!c || c.over) return;
      c.over = true;
      c.phase = 'ended';
      if (!won) {
        g.screen = 'combat';
        g.overlay = { type: 'defeat' };
        g.logMsg('你倒下了……');
        return;
      }
      g.logMsg('战斗胜利！');

      // 遗物：胜利触发
      g.player.relics.forEach(function (id) {
        var r = RELICS[id];
        if (r && r.onVictory) r.onVictory(g, apiBase());
      });

      var goldBonus = 0;
      g.player.relics.forEach(function (id) {
        var r = RELICS[id];
        if (r && r.goldBonus) goldBonus += r.goldBonus;
      });
      var base = c.kind === 'boss' ? util.randInt(rng, 95, 130)
        : c.kind === 'elite' ? util.randInt(rng, 45, 65)
          : util.randInt(rng, 12, 22);
      var gold = Math.round(base * (1 + goldBonus));
      g.player.gold += gold;

      var cards = g.rollCardReward(c.kind);
      var relic = null;
      if (c.kind === 'elite' || c.kind === 'boss') {
        var tier = c.kind === 'boss' ? 'rare' : 'uncommon';
        var pool = (RELIC_TIERS[tier] || []).filter(function (id) { return !g.hasRelic(id); });
        if (pool.length) relic = util.pick(rng, pool);
      }
      g.overlay = { type: 'reward', gold: gold, cards: cards, relic: relic, taken: false, isBoss: c.kind === 'boss' };
    }

    g.rollCardReward = function (kind) {
      var weights = kind === 'boss' || kind === 'elite'
        ? [{ v: 'common', weight: 40 }, { v: 'uncommon', weight: 45 }, { v: 'rare', weight: 15 }]
        : [{ v: 'common', weight: 70 }, { v: 'uncommon', weight: 28 }, { v: 'rare', weight: 2 }];
      var out = [];
      var tries = 0;
      while (out.length < 3 && tries < 60) {
        tries++;
        var rarity = util.weighted(rng, weights).v;
        var pool = STS.pool.byRarity(rarity);
        if (!pool.length) continue;
        var id = util.pick(rng, pool);
        if (out.indexOf(id) >= 0) continue;
        out.push(id);
      }
      return out;
    };

    g.takeRewardCard = function (id) {
      g.player.deck.push(new Card(id));
      g.logMsg('卡牌加入牌组：' + CARDS[id].name);
      if (g.overlay) g.overlay.taken = true;
    };

    g.closeReward = function () {
      var wasBoss = g.overlay && g.overlay.isBoss;
      g.overlay = null;
      if (wasBoss) {
        if (g.act >= 3) {
          g.victory = true;
          g.screen = 'victory';
          STS.markDifficultyCleared(g.difficulty);
        } else {
          // 首领战后不再回满，仅按最大生命比例回复
          var heal = Math.floor(g.player.maxHp * diffOf(g).bossHealPct);
          var before = g.player.hp;
          g.player.hp = Math.min(g.player.maxHp, g.player.hp + heal);
          g.logMsg('击败首领：回复了 ' + (g.player.hp - before) + ' 点生命');
          g.enterAct(g.act + 1);
        }
      } else {
        g.combat = null;
        g.screen = 'map';
      }
    };

    /* ---------------- 冒险 API（遗物 / 事件使用） ---------------- */
    function apiBase() {
      return {
        healFor: function (n, src) { healPlayer(n); if (src) g.logMsg(src + '：回复 ' + n + ' 点生命'); },
        healInAdventure: function (n) {
          var before = g.player.hp;
          g.player.hp = Math.min(g.player.maxHp, g.player.hp + n);
          g.logMsg('回复了 ' + (g.player.hp - before) + ' 点生命');
        },
        gainBlock: function (n) { gainBlock('player', n); },
        gainGold: function (n) { g.player.gold += n; g.logMsg('获得 ' + n + ' 金币'); },
        gainStatus: function (ref, key, amount) { applyStatus(ref, key, amount); },
        loseHp: function (n) { directHpLoss('player', n); },
        grantRandomRelic: function (tier) { g.grantRandomRelic(tier); },
        chance: function (p) { return rng() < p; },
        openUpgradeChoice: function () {
          var upgradable = g.player.deck.filter(function (c) { return !c.upgraded; });
          if (!upgradable.length) return;
          g.pending = { type: 'chooseCard', title: '选择一张牌进行升级', cards: upgradable, cb: upgradeCard };
        }
      };
    }

    function upgradeCard(card) {
      card.upgraded = true;
      g.logMsg('升级了卡牌：' + card.name());
    }

    g.upgradeCard = upgradeCard;

    g.removeCardFromDeck = function (card) {
      var idx = g.player.deck.indexOf(card);
      if (idx >= 0) {
        g.player.deck.splice(idx, 1);
        g.logMsg('移除了卡牌：' + card.name());
      }
    };

    /* ---------------- 节点推进 ---------------- */
    g.canEnterNode = function (nodeId) {
      if (g.currentNodeId === null) return g.map.rows[0].some(function (n) { return n.id === nodeId; });
      return g.map.edges[g.currentNodeId] && g.map.edges[g.currentNodeId].indexOf(nodeId) >= 0;
    };

    g.enterNode = function (nodeId) {
      if (!g.canEnterNode(nodeId)) return false;
      var node = g.map.nodes[nodeId];
      g.currentNodeId = nodeId;
      g.currentRow = node.row;
      g.visited.push(nodeId);
      node.visited = true;
      if (node.type === 'monster' || node.type === 'elite' || node.type === 'boss') {
        var kind = node.type;
        var group = node.encounter;
        g.startCombat(group, kind === 'monster' ? 'monster' : kind);
      } else if (node.type === 'rest') {
        g.overlay = { type: 'rest' };
      } else if (node.type === 'treasure') {
        g.overlay = { type: 'treasure', relic: null, gold: 0, opened: false };
      } else if (node.type === 'shop') {
        g.overlay = { type: 'shop', data: buildShop() };
      } else if (node.type === 'event') {
        g.overlay = { type: 'event', data: pickEvent() };
      }
      return true;
    };

    function pickEvent() {
      return util.pick(rng, EVENTS);
    }

    /* ---------------- 休息点 ---------------- */
    // 单一计算源：UI 的「休息 · 回复 N 点生命」与实际结算共用
    g.restHealAmount = function () {
      var bonus = 0;
      g.player.relics.forEach(function (id) {
        var r = RELICS[id];
        if (r && r.restBonus) bonus += r.restBonus;
      });
      return Math.floor(g.player.maxHp * diffOf(g).restHealPct * (1 + bonus));
    };

    g.restHeal = function () {
      var amount = g.restHealAmount();
      var before = g.player.hp;
      g.player.hp = Math.min(g.player.maxHp, g.player.hp + amount);
      g.logMsg('休息：回复了 ' + (g.player.hp - before) + ' 点生命');
      g.overlay = null;
      g.screen = 'map';
    };

    g.restUpgrade = function () {
      g.overlay = null;
      var upgradable = g.player.deck.filter(function (c) { return !c.upgraded; });
      if (!upgradable.length) { g.screen = 'map'; return; }
      g.pending = {
        type: 'chooseCard', title: '选择一张牌进行升级', cards: upgradable,
        cb: function (card) { upgradeCard(card); g.screen = 'map'; }
      };
    };

    /* ---------------- 宝箱 ---------------- */
    g.openTreasure = function () {
      var o = g.overlay;
      if (!o || o.opened) return;
      o.opened = true;
      if (util.chance(rng, 0.12)) {
        o.gold = util.randInt(rng, 150, 260);
        g.player.gold += o.gold;
        g.logMsg('宝箱中装满了金币！获得 ' + o.gold + ' 金币');
      } else {
        var tier = util.chance(rng, 0.22) ? 'rare' : (util.chance(rng, 0.45) ? 'uncommon' : 'common');
        var before = g.player.relics.length;
        var ok = g.grantRandomRelic(tier);
        if (ok) o.relic = g.player.relics[g.player.relics.length - 1];
        else { o.gold = 60; g.player.gold += 60; }
      }
    };

    g.closeTreasure = function () { g.overlay = null; g.screen = 'map'; };

    /* ---------------- 商店 ---------------- */
    function buildShop() {
      var cards = [];
      var tries = 0;
      while (cards.length < 5 && tries < 80) {
        tries++;
        var rarity = util.weighted(rng, [{ v: 'common', weight: 60 }, { v: 'uncommon', weight: 33 }, { v: 'rare', weight: 7 }]).v;
        var pool = STS.pool.byRarity(rarity);
        if (!pool.length) continue;
        var id = util.pick(rng, pool);
        if (cards.some(function (c) { return c.id === id; })) continue;
        cards.push({ id: id, price: rarity === 'rare' ? util.randInt(rng, 135, 180) : rarity === 'uncommon' ? util.randInt(rng, 75, 120) : util.randInt(rng, 45, 70), sold: false });
      }
      var relics = [];
      var rpool = RELIC_TIERS.common.concat(RELIC_TIERS.uncommon).filter(function (id) { return !g.hasRelic(id); });
      util.shuffle(rng, rpool).slice(0, 3).forEach(function (id) {
        relics.push({ id: id, price: util.randInt(rng, 140, 240), sold: false });
      });
      return { cards: cards, relics: relics, removePrice: 75, removeUsed: false, removeSlot: null };
    }

    g.shopBuyCard = function (index) {
      var shop = g.overlay && g.overlay.data;
      if (!shop) return false;
      var item = shop.cards[index];
      if (!item || item.sold || g.player.gold < item.price) return false;
      g.player.gold -= item.price;
      item.sold = true;
      g.player.deck.push(new Card(item.id));
      g.logMsg('购买了卡牌：' + CARDS[item.id].name);
      return true;
    };

    g.shopBuyRelic = function (index) {
      var shop = g.overlay && g.overlay.data;
      if (!shop) return false;
      var item = shop.relics[index];
      if (!item || item.sold || g.player.gold < item.price) return false;
      g.player.gold -= item.price;
      item.sold = true;
      g.grantRelic(item.id);
      return true;
    };

    g.shopRemoveCard = function () {
      var shop = g.overlay && g.overlay.data;
      if (!shop || shop.removeUsed || g.player.gold < shop.removePrice) return false;
      var payable = g.player.deck.length > 1;
      if (!payable) return false;
      var cb = function (card) {
        g.player.gold -= shop.removePrice;
        shop.removeUsed = true;
        g.removeCardFromDeck(card);
      };
      g.pending = { type: 'chooseCard', title: '选择一张牌从牌组中移除', cards: g.player.deck.slice(), cb: cb, keepOverlay: true };
      return true;
    };

    g.closeShop = function () { g.overlay = null; g.pending = null; g.screen = 'map'; };

    /* ---------------- 事件 ---------------- */
    g.chooseEventOption = function (index) {
      var o = g.overlay;
      if (!o || o.type !== 'event') return;
      var opt = o.data.options[index];
      if (!opt) return;
      if (opt.enabled && !opt.enabled(g)) return;
      o.result = null;
      opt.apply(g, apiBase());
      o.result = index;
      if (!g.pending) o.done = true;
    };

    g.closeEvent = function () { g.overlay = null; g.pending = null; g.screen = 'map'; };

    /* ---------------- 视图辅助 ---------------- */
    g.viewDeck = function () {
      g.pending = { type: 'viewDeck', title: '你的牌组（' + g.player.deck.length + ' 张）', cards: g.player.deck.slice(), cb: null };
    };

    // 事件面板若已做出选择，选牌框关闭后应允许继续
    function markEventDone() {
      if (g.overlay && g.overlay.type === 'event' &&
        g.overlay.result !== undefined && g.overlay.result !== null) {
        g.overlay.done = true;
      }
    }

    g.closePending = function () {
      g.pending = null;
      markEventDone();
    };

    g.choosePendingCard = function (card) {
      var p = g.pending;
      if (!p) return;
      g.pending = null;
      if (!p.cb) return;
      p.cb(card);
      if (p.keepOverlay) return;
      if (g.overlay && g.overlay.type === 'event') markEventDone();
      else if (!g.overlay) g.screen = 'map';
    };

    return g;
  }

  /* ---------------- 存档（localStorage） ---------------- */
  var SAVE_KEY = 'ashen-spire-save-v1';
  var SAVE_FIELDS = ['seed', 'act', 'difficulty', 'player', 'combat', 'map', 'currentRow',
    'currentNodeId', 'visited', 'screen', 'overlay', 'pending', 'relicView',
    'log', 'victory', 'floorLabel'];

  function cardToPlain(card) {
    return { __c: true, id: card.id, u: card.upgraded, uid: card.uid,
      db: card.dmgBonus, bb: card.blkBonus, cd: card.costDelta, sp: card.spent };
  }
  function plainToCard(p) {
    var c = new Card(p.id, p.u);
    c.uid = p.uid;
    c.dmgBonus = p.db || 0;
    c.blkBonus = p.bb || 0;
    c.costDelta = p.cd || 0;
    c.spent = p.sp || 0;
    return c;
  }

  function ser(v) {
    if (v === null || typeof v !== 'object') return v;
    if (v instanceof Card) return cardToPlain(v);
    if (Array.isArray(v)) return v.map(ser);
    // 敌人：剥离 def（按 id 重新链接），其余字段原样序列化
    if (v.def && typeof v.uid === 'string' && v.status && v.hp !== undefined && v.maxHp !== undefined && v.art) {
      return { __e: true, id: v.id, uid: v.uid, name: v.name, art: v.art,
        hp: v.hp, maxHp: v.maxHp, block: v.block || 0, status: ser(v.status),
        alive: v.alive !== false, turn: v.turn || 0, history: ser(v.history || []),
        intent: ser(v.intent) };
    }
    var out = {};
    for (var k in v) {
      if (!Object.prototype.hasOwnProperty.call(v, k)) continue;
      if (typeof v[k] === 'function') continue;
      out[k] = ser(v[k]);
    }
    return out;
  }

  function deser(v) {
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(deser);
    if (v.__c) return plainToCard(v);
    if (v.__e) {
      var e = { id: v.id, uid: v.uid, name: v.name, art: v.art,
        hp: v.hp, maxHp: v.maxHp, block: v.block || 0, status: deser(v.status) || {},
        alive: v.alive !== false, turn: v.turn || 0, history: deser(v.history) || [],
        intent: deser(v.intent) || null };
      e.def = ENEMIES[e.id];
      return e;
    }
    var out = {};
    for (var k in v) {
      if (!Object.prototype.hasOwnProperty.call(v, k)) continue;
      out[k] = deser(v[k]);
    }
    return out;
  }

  function maxUid(g) {
    var m = 0;
    function scan(list) {
      (list || []).forEach(function (c) { if (c && c.uid && c.uid > m) m = c.uid; });
    }
    scan(g.player && g.player.deck);
    if (g.combat) {
      scan(g.combat.hand); scan(g.combat.drawPile);
      scan(g.combat.discardPile); scan(g.combat.exhaustPile);
    }
    if (g.pending && g.pending.cards) scan(g.pending.cards);
    return m;
  }

  STS.hasSave = function () {
    try { return !!localStorage.getItem(SAVE_KEY); } catch (e) { return false; }
  };
  STS.saveGame = function (g) {
    try {
      var data = {};
      SAVE_FIELDS.forEach(function (k) { data[k] = ser(g[k]); });
      localStorage.setItem(SAVE_KEY, JSON.stringify(data));
      return true;
    } catch (e) { return false; }
  };
  STS.clearSave = function () {
    try { localStorage.removeItem(SAVE_KEY); } catch (e) {}
  };
  STS.loadGame = function () {
    try {
      var raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      var data = JSON.parse(raw);
      var g = createGame(data.seed);
      SAVE_FIELDS.forEach(function (k) {
        if (data[k] !== undefined) g[k] = deser(data[k]);
      });
      if (g.combat && g.combat.enemies) {
        g.combat.enemies.forEach(function (e) { if (!e.def) e.def = ENEMIES[e.id]; });
      }
      STS.bumpUid(maxUid(g));
      return g;
    } catch (e) { return null; }
  };

  // 难度解锁独立保存：清档 / 放弃本局不会清掉已解锁的进阶
  var UNLOCK_KEY = 'ashen-spire-unlocks-v1';
  STS.getUnlockedDifficulty = function () {
    try {
      var v = parseInt(localStorage.getItem(UNLOCK_KEY) || '0', 10);
      if (isNaN(v) || v < 0) return 0;
      return Math.min(DIFFICULTIES.length - 1, v);
    } catch (e) { return 0; }
  };
  STS.setUnlockedDifficulty = function (n) {
    try {
      localStorage.setItem(UNLOCK_KEY, String(Math.max(0, Math.min(DIFFICULTIES.length - 1, n))));
    } catch (e) {}
  };
  STS.markDifficultyCleared = function (level) {
    var cur = STS.getUnlockedDifficulty();
    if (level + 1 > cur) STS.setUnlockedDifficulty(level + 1);
  };

  STS.createGame = createGame;
  STS.STATUS_META = STATUS_META;
  STS.RELIC_TIERS = RELIC_TIERS;
  STS.DIFFICULTIES = DIFFICULTIES;
  STS.DIFFICULTY = DIFFICULTIES[0];

  if (typeof module !== 'undefined' && module.exports) module.exports = STS;
})(typeof window !== 'undefined' ? window : globalThis);
