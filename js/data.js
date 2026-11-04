/* ===== 数据层：卡牌 / 敌人 / 遗物 / 事件 ===== */
(function (root) {
  'use strict';
  var STS = (root.STS = root.STS || {});
  var util = STS.util;

  /* ---------------- 卡牌实例 ---------------- */
  var uidCounter = 1;

  function Card(defId, upgraded) {
    if (!CARDS[defId]) throw new Error('未知卡牌: ' + defId);
    this.def = CARDS[defId];
    this.id = defId;
    this.upgraded = !!upgraded;
    this.uid = uidCounter++;
    this.dmgBonus = 0;
    this.blkBonus = 0;
    this.costDelta = 0;
    this.spent = 0;           // X 费卡实际消耗的能量
  }

  // 读取（优先升级值）
  Card.prototype.v = function (key) {
    var upKey = 'up' + key.charAt(0).toUpperCase() + key.slice(1);
    if (this.upgraded && this.def[upKey] !== undefined) return this.def[upKey];
    return this.def[key];
  };
  Card.prototype.name = function () {
    return this.def.name + (this.upgraded ? '+' : '');
  };
  Card.prototype.cost = function () {
    var c = this.v('cost');
    if (c === 'X') return 'X';
    return Math.max(0, c + this.costDelta);
  };
  Card.prototype.dmg = function () { return (this.v('damage') || 0) + this.dmgBonus; };
  Card.prototype.blk = function () { return (this.v('block') || 0) + this.blkBonus; };
  Card.prototype.type = function () { return this.def.type; };
  Card.prototype.target = function () { return this.def.target || 'none'; };
  Card.prototype.text = function () { return this.def.text(this); };
  Card.prototype.copy = function () {
    var c = new Card(this.id, this.upgraded);
    return c;
  };
  Card.prototype.canUpgrade = function () { return !this.upgraded && this.def.text !== undefined; };

  /* ---------------- 卡牌定义 ---------------- */
  var CARDS = {
    /* --- 初始牌 --- */
    strike: {
      name: '魔弹术', cost: 1, type: 'attack', target: 'enemy', rarity: 'basic', art: '✨',
      damage: 6, upDamage: 9,
      text: function (c) { return '造成 <b>' + c.dmg() + '</b> 点伤害。'; },
      play: function (x) { x.attack(x.target, x.card.dmg(), 1); }
    },
    defend: {
      name: '守护结界', cost: 1, type: 'skill', target: 'none', rarity: 'basic', art: '🛡️',
      block: 5, upBlock: 8,
      text: function (c) { return '获得 <b>' + c.blk() + '</b> 点格挡。'; },
      play: function (x) { x.block(x.card.blk()); }
    },
    bash: {
      name: '破魔冲击', cost: 2, type: 'attack', target: 'enemy', rarity: 'basic', art: '💥',
      damage: 9, upDamage: 12, vuln: 2, upVuln: 3,
      text: function (c) { return '造成 <b>' + c.dmg() + '</b> 点伤害。给予 <b>' + c.v('vuln') + '</b> 层易伤。'; },
      play: function (x) {
        x.attack(x.target, x.card.dmg(), 1);
        x.status(x.target, 'vulnerable', x.card.v('vuln'));
      }
    },

    /* --- 普通 --- */
    cleave: {
      name: '扫帚横扫', cost: 1, type: 'attack', target: 'all', rarity: 'common', art: '🧹',
      damage: 8, upDamage: 11,
      text: function (c) { return '对<b>所有</b>敌人造成 <b>' + c.dmg() + '</b> 点伤害。'; },
      play: function (x) { x.attackAll(x.card.dmg(), 1); }
    },
    ironWave: {
      name: '风之刃', cost: 1, type: 'attack', target: 'enemy', rarity: 'common', art: '🌬️',
      damage: 5, upDamage: 7, block: 5, upBlock: 7,
      text: function (c) { return '获得 <b>' + c.blk() + '</b> 点格挡。造成 <b>' + c.dmg() + '</b> 点伤害。'; },
      play: function (x) { x.block(x.card.blk()); x.attack(x.target, x.card.dmg(), 1); }
    },
    pommelStrike: {
      name: '咒击', cost: 1, type: 'attack', target: 'enemy', rarity: 'common', art: '💫',
      damage: 9, upDamage: 10, draw: 1, upDraw: 2,
      text: function (c) { return '造成 <b>' + c.dmg() + '</b> 点伤害。抽 <b>' + c.v('draw') + '</b> 张牌。'; },
      play: function (x) { x.attack(x.target, x.card.dmg(), 1); x.draw(x.card.v('draw')); }
    },
    shrugItOff: {
      name: '旅人从容', cost: 1, type: 'skill', target: 'none', rarity: 'common', art: '🎒',
      block: 8, upBlock: 11, draw: 1,
      text: function (c) { return '获得 <b>' + c.blk() + '</b> 点格挡。抽 <b>1</b> 张牌。'; },
      play: function (x) { x.block(x.card.blk()); x.draw(1); }
    },
    anger: {
      name: '魔弹连射', cost: 0, type: 'attack', target: 'enemy', rarity: 'common', art: '✨',
      damage: 6, upDamage: 8, selfDiscard: true,
      text: function (c) { return '造成 <b>' + c.dmg() + '</b> 点伤害。将一张魔弹连射放入弃牌堆。'; },
      play: function (x) {
        x.attack(x.target, x.card.dmg(), 1);
        x.addToDiscard('anger', x.card.upgraded);
      }
    },
    clash: {
      name: '乘风冲撞', cost: 1, type: 'attack', target: 'enemy', rarity: 'common', art: '🧹',
      damage: 14, upDamage: 18,
      text: function (c) { return '造成 <b>' + c.dmg() + '</b> 点伤害。<i>仅当你手中全是攻击牌时可用。</i>'; },
      canPlay: function (x) { return x.handAlive().every(function (c) { return c.type() === 'attack'; }); },
      play: function (x) { x.attack(x.target, x.card.dmg(), 1); }
    },
    bodySlam: {
      name: '护盾反震', cost: 1, upCost: 0, type: 'attack', target: 'enemy', rarity: 'common', art: '🛡️',
      text: function () { return '造成等同于你当前<b>格挡</b>值的伤害。'; },
      play: function (x) { x.attack(x.target, x.getBlock(), 1); }
    },
    flex: {
      name: '魔力增幅', cost: 0, type: 'skill', target: 'none', rarity: 'common', art: '💪',
      strength: 2, upStrength: 3,
      text: function (c) { return '获得 <b>' + c.v('strength') + '</b> 点力量。'; },
      play: function (x) { x.status('player', 'strength', x.card.v('strength')); }
    },
    trueGrit: {
      name: '断舍离', cost: 1, type: 'skill', target: 'none', rarity: 'common', art: '🎒',
      block: 7, upBlock: 11, exhaustRandom: 1,
      text: function (c) { return '获得 <b>' + c.blk() + '</b> 点格挡。随机消耗 <b>1</b> 张手牌。'; },
      play: function (x) { x.block(x.card.blk()); if (!x.card.upgraded) x.exhaustRandomHand(1); }
    },
    thunderclap: {
      name: '雷鸣咒', cost: 1, type: 'attack', target: 'all', rarity: 'common', art: '⚡',
      damage: 4, upDamage: 7, vuln: 1, upVuln: 2,
      text: function (c) { return '对<b>所有</b>敌人造成 <b>' + c.dmg() + '</b> 点伤害并给予 <b>' + c.v('vuln') + '</b> 层易伤。'; },
      play: function (x) { x.attackAll(x.card.dmg(), 1); x.statusAll('vulnerable', x.card.v('vuln')); }
    },
    twinStrike: {
      name: '双重魔弹', cost: 1, type: 'attack', target: 'enemy', rarity: 'common', art: '✨',
      damage: 5, upDamage: 7, times: 2,
      text: function (c) { return '造成 <b>' + c.dmg() + '</b> 点伤害 <b>2</b> 次。'; },
      play: function (x) { x.attack(x.target, x.card.dmg(), x.card.v('times')); }
    },
    swordBoomerang: {
      name: '回旋魔刃', cost: 1, type: 'attack', target: 'random', rarity: 'common', art: '🌀',
      damage: 3, upDamage: 4, times: 3,
      text: function (c) { return '对<b>随机</b>敌人造成 <b>' + c.dmg() + '</b> 点伤害 <b>3</b> 次。'; },
      play: function (x) { x.attackRandom(x.card.dmg(), x.card.v('times')); }
    },
    bloodletting: {
      name: '魔力透支', cost: 0, type: 'skill', target: 'none', rarity: 'common', art: '💜',
      loseHp: 3, energy: 2, upEnergy: 3,
      text: function (c) { return '失去 <b>3</b> 点生命。获得 <b>' + c.v('energy') + '</b> 点能量。'; },
      play: function (x) { x.loseHp(3); x.energy(x.card.v('energy')); }
    },
    dropkick: {
      name: '扫帚飞踢', cost: 1, type: 'attack', target: 'enemy', rarity: 'uncommon', art: '🧹',
      damage: 5, upDamage: 8,
      text: function (c) { return '造成 <b>' + c.dmg() + '</b> 点伤害。若目标处于易伤，获得 <b>1</b> 点能量并抽 <b>1</b> 张牌。'; },
      play: function (x) {
        x.attack(x.target, x.card.dmg(), 1);
        if (x.getStatus(x.target, 'vulnerable') > 0) { x.energy(1); x.draw(1); }
      }
    },
    heavyBlade: {
      name: '重压魔弹', cost: 2, type: 'attack', target: 'enemy', rarity: 'uncommon', art: '🪄',
      damage: 14, strMult: 3, upStrMult: 5,
      text: function (c) { return '造成 <b>' + c.dmg() + '</b> 点伤害。你的<b>力量</b>效果在此牌上生效 <b>' + c.v('strMult') + '</b> 次。'; },
      play: function (x) { x.attack(x.target, x.card.dmg(), 1, { strMult: x.card.v('strMult') }); }
    },
    perfectedStrike: {
      name: '完美魔弹', cost: 2, type: 'attack', target: 'enemy', rarity: 'uncommon', art: '💫',
      damage: 6, perCard: 2, upPerCard: 3, key: '打击',
      text: function (c) {
        return '造成 <b>' + c.dmg() + '</b> 点伤害。牌组中每有一张名称含「魔弹」的牌，额外造成 <b>' + c.v('perCard') + '</b> 点伤害。';
      },
      play: function (x) {
        var n = x.deckCount(function (id) { return id === 'strike' || id === 'twinStrike' || id === 'perfectedStrike'; });
        x.attack(x.target, x.card.dmg() + x.card.v('perCard') * n, 1);
      }
    },
    whirlwind: {
      name: '旋风咒', cost: 'X', type: 'attack', target: 'all', rarity: 'uncommon', art: '🌪️',
      damage: 5, upDamage: 8, xcost: true,
      text: function (c) { return '消耗所有能量。每消耗 1 点能量，对<b>所有</b>敌人造成 <b>' + c.dmg() + '</b> 点伤害。'; },
      play: function (x) {
        for (var i = 0; i < x.card.spent; i++) x.attackAll(x.card.dmg(), 1);
      }
    },

    /* --- 罕见 --- */
    inflame: {
      name: '魔力燃烧', cost: 1, type: 'power', target: 'none', rarity: 'uncommon', art: '🔥',
      strength: 2, upStrength: 3,
      text: function (c) { return '获得 <b>' + c.v('strength') + '</b> 点力量。'; },
      play: function (x) { x.status('player', 'strength', x.card.v('strength')); }
    },
    metallicize: {
      name: '常驻结界', cost: 1, type: 'power', target: 'none', rarity: 'uncommon', art: '🔮',
      metallicize: 3, upMetallicize: 4,
      text: function (c) { return '每回合结束时获得 <b>' + c.v('metallicize') + '</b> 点格挡。'; },
      play: function (x) { x.status('player', 'metallicize', x.card.v('metallicize')); }
    },
    disarm: {
      name: '封魔术', cost: 1, type: 'skill', target: 'enemy', rarity: 'uncommon', art: '🚫',
      weaken: 2, upWeaken: 3, exhaust: true,
      text: function (c) { return '使目标失去 <b>' + c.v('weaken') + '</b> 点力量。<i>消耗。</i>'; },
      play: function (x) { x.reduceStatus(x.target, 'strength', x.card.v('weaken')); }
    },
    uppercut: {
      name: '升空魔弹', cost: 2, type: 'attack', target: 'enemy', rarity: 'uncommon', art: '🪄',
      damage: 13, upDamage: 15, weak: 1, vuln: 1, upWeak: 2, upVuln: 2,
      text: function (c) { return '造成 <b>' + c.dmg() + '</b> 点伤害。给予 <b>' + c.v('weak') + '</b> 层虚弱与易伤。'; },
      play: function (x) {
        x.attack(x.target, x.card.dmg(), 1);
        x.status(x.target, 'weak', x.card.v('weak'));
        x.status(x.target, 'vulnerable', x.card.v('vuln'));
      }
    },
    rampage: {
      name: '旅途历练', cost: 1, type: 'attack', target: 'enemy', rarity: 'uncommon', art: '📖',
      damage: 8, gain: 5, upDamage: 8, upGain: 8,
      text: function (c) { return '造成 <b>' + c.dmg() + '</b> 点伤害。本场战斗中此牌每被打出一次，伤害提升 <b>' + c.v('gain') + '</b>。'; },
      play: function (x) {
        x.attack(x.target, x.card.dmg(), 1);
        x.card.dmgBonus += x.card.v('gain');
      }
    },
    seeingRed: {
      name: '魔力涌动', cost: 1, upCost: 0, type: 'skill', target: 'none', rarity: 'uncommon', art: '👁️',
      energy: 2, exhaust: true,
      text: function () { return '获得 <b>2</b> 点能量。<i>消耗。</i>'; },
      play: function (x) { x.energy(2); }
    },
    shockwave: {
      name: '魔力震波', cost: 2, type: 'skill', target: 'all', rarity: 'uncommon', art: '🌐',
      weak: 3, vuln: 3, upWeak: 5, upVuln: 5, exhaust: true,
      text: function (c) { return '给予<b>所有</b>敌人 <b>' + c.v('weak') + '</b> 层虚弱与易伤。<i>消耗。</i>'; },
      play: function (x) {
        x.statusAll('weak', x.card.v('weak'));
        x.statusAll('vulnerable', x.card.v('vuln'));
      }
    },
    secondWind: {
      name: '行囊整理', cost: 1, type: 'skill', target: 'none', rarity: 'uncommon', art: '🍃',
      perCard: 5, upPerCard: 7,
      text: function (c) { return '消耗手中所有非攻击牌，每消耗一张获得 <b>' + c.v('perCard') + '</b> 点格挡。'; },
      play: function (x) {
        var n = x.exhaustHandWhere(function (c) { return c.type() !== 'attack'; });
        x.block(n * x.card.v('perCard'));
      }
    },
    entrench: {
      name: '结界加固', cost: 2, upCost: 1, type: 'skill', target: 'none', rarity: 'uncommon', art: '🛡️',
      text: function () { return '使你的<b>格挡</b>翻倍。'; },
      play: function (x) { x.block(x.getBlock()); }
    },
    reaper: {
      name: '生命汲取', cost: 2, type: 'attack', target: 'all', rarity: 'rare', art: '🌾',
      damage: 4, upDamage: 5, exhaust: true,
      text: function (c) { return '对<b>所有</b>敌人造成 <b>' + c.dmg() + '</b> 点伤害。回复等同于造成伤害的生命值。<i>消耗。</i>'; },
      play: function (x) {
        var dealt = x.attackAll(x.card.dmg(), 1, { returnDamage: true });
        if (dealt > 0) x.heal(dealt);
      }
    },
    impervious: {
      name: '绝对屏障', cost: 2, type: 'skill', target: 'none', rarity: 'rare', art: '🏰',
      block: 30, upBlock: 40, exhaust: true,
      text: function (c) { return '获得 <b>' + c.blk() + '</b> 点格挡。<i>消耗。</i>'; },
      play: function (x) { x.block(x.card.blk()); }
    },
    offering: {
      name: '魔力献祭', cost: 0, type: 'skill', target: 'none', rarity: 'rare', art: '🕯️',
      loseHp: 6, energy: 2, draw: 3, upDraw: 5, exhaust: true,
      text: function (c) { return '失去 <b>6</b> 点生命。获得 <b>2</b> 点能量。抽 <b>' + c.v('draw') + '</b> 张牌。<i>消耗。</i>'; },
      play: function (x) { x.loseHp(6); x.energy(2); x.draw(x.card.v('draw')); }
    },
    bludgeon: {
      name: '陨星一击', cost: 3, type: 'attack', target: 'enemy', rarity: 'rare', art: '☄️',
      damage: 32, upDamage: 42,
      text: function (c) { return '造成 <b>' + c.dmg() + '</b> 点伤害。'; },
      play: function (x) { x.attack(x.target, x.card.dmg(), 1); }
    },
    doubleTap: {
      name: '法术连锁', cost: 1, type: 'skill', target: 'none', rarity: 'rare', art: '🃏',
      doubleCount: 1, upDoubleCount: 2,
      text: function (c) { return '本回合内接下来的 <b>' + c.v('doubleCount') + '</b> 张攻击牌将被打出两次。'; },
      play: function (x) { x.addPlayTwice(x.card.v('doubleCount')); }
    },
    limitBreak: {
      name: '魔力超频', cost: 1, type: 'skill', target: 'none', rarity: 'rare', art: '♾️',
      exhaust: true, upExhaust: false,
      text: function (c) { return '使你的<b>力量</b>翻倍。' + (c.upgraded ? '' : '<i>消耗。</i>'); },
      play: function (x) { x.doubleStatus('strength'); }
    },
    darkEmbrace: {
      name: '深渊低语', cost: 2, upCost: 1, type: 'power', target: 'none', rarity: 'uncommon', art: '🌑',
      text: function () { return '每当一张牌被<b>消耗</b>时，抽 <b>1</b> 张牌。'; },
      play: function (x) { x.setFlag('darkEmbrace', true); }
    },
    barricade: {
      name: '不灭结界', cost: 3, upCost: 2, type: 'power', target: 'none', rarity: 'rare', art: '🧱',
      text: function () { return '你的<b>格挡</b>不再在回合开始时消失。'; },
      play: function (x) { x.setFlag('barricade', true); }
    }
  };

  /* ---------------- 敌人定义 ---------------- */
  // move: {name, intent, damage, times, block, statuses:[{to:'player'|'self', key, amount}], act?}
  var ENEMIES = {
    /* --- 第一幕 --- */
    jawWorm: {
      name: '颚虫', art: '🐛', hp: [11, 15],
      moves: {
        chomp: { name: '啃咬', intent: 'attack', damage: 11 },
        thrash: { name: '鞭击', intent: 'attack', damage: 7, block: 5 },
        bellow: { name: '咆哮', intent: 'buff', strength: 3, block: 6 }
      },
      ai: function (e, api, rng) {
        if (e.turn === 0) return 'chomp';
        var h = e.history;
        var lastTwo = h.slice(-2).join(',');
        if (lastTwo === 'chomp,chomp') return (rng() < 0.5 ? 'thrash' : 'bellow');
        var r = rng();
        if (r < 0.45) return 'chomp';
        if (r < 0.75) return 'thrash';
        return 'bellow';
      }
    },
    acidSlime: {
      name: '酸液史莱姆', art: '🟢', hp: [12, 15],
      moves: {
        corrosive: { name: '腐蚀喷吐', intent: 'attack_debuff', damage: 7, statuses: [{ to: 'player', key: 'frail', amount: 1 }] },
        tackle: { name: '猛扑', intent: 'attack', damage: 10 },
        lick: { name: '舔舐', intent: 'debuff', statuses: [{ to: 'player', key: 'weak', amount: 1 }] }
      },
      ai: function (e, api, rng) {
        var order = ['corrosive', 'tackle', 'lick'];
        return order[e.turn % 3];
      }
    },
    cultist: {
      name: '邪教徒', art: '🧿', hp: [12, 15],
      moves: {
        ritual: { name: '仪式', intent: 'buff', statusSelf: { key: 'ritual', amount: 3 } },
        strikeDark: { name: '黑暗突刺', intent: 'attack', damage: 6 }
      },
      ai: function (e, api, rng) { return e.turn === 0 ? 'ritual' : 'strikeDark'; }
    },
    spikyFungi: {
      name: '孢囊兽', art: '🍄', hp: [14, 18],
      moves: {
        bite: { name: '啃食', intent: 'attack', damage: 6, times: 2 },
        grow: { name: '增殖', intent: 'buff', strength: 3, block: 4 }
      },
      ai: function (e, api, rng) {
        if (e.turn === 0) return 'bite';
        return rng() < 0.6 ? 'bite' : 'grow';
      }
    },
    gremlinNob: {
      name: '地精头目', art: '👺', hp: [28, 32], elite: true,
      passive: { onPlayerSkill: { to: 'self', key: 'strength', amount: 2 } },
      moves: {
        skullBash: { name: '碎颅猛击', intent: 'attack', damage: 6, statuses: [{ to: 'player', key: 'vulnerable', amount: 2 }] },
        rush: { name: '冲锋', intent: 'attack', damage: 14 }
      },
      ai: function (e, api, rng) { return rng() < 0.65 ? 'skullBash' : 'rush'; }
    },
    sentryWarden: {
      name: '哨卫长', art: '🗿', hp: [30, 34], elite: true,
      passive: { metallicize: 5 },
      moves: {
        beam: { name: '光束', intent: 'attack', damage: 9 },
        bolt: { name: '护盾轰击', intent: 'attack', damage: 6, block: 12 }
      },
      ai: function (e, api, rng) { return (e.turn % 2 === 0) ? 'beam' : 'bolt'; }
    },
    warden: {
      name: '腐化守门人', art: '🐲', hp: [68, 68], boss: true,
      moves: {
        chargeDef: { name: '充能', intent: 'defend', block: 30, strength: 1 },
        slam: { name: '重压', intent: 'attack', damage: 12 },
        sweep: { name: '横扫之尾', intent: 'attack', damage: 8, times: 3 },
        enrage: { name: '暴怒', intent: 'buff', strength: 3 }
      },
      pattern: ['chargeDef', 'slam', 'sweep', 'enrage'],
      ai: function (e, api, rng) { return e.def.pattern[e.turn % e.def.pattern.length]; }
    },

    /* --- 第二幕 --- */
    ashenGhost: {
      name: '灰烬幽魂', art: '👻', hp: [22, 28],
      moves: {
        drain: { name: '汲取', intent: 'attack', damage: 9 },
        wail: { name: '哀嚎', intent: 'debuff', statuses: [{ to: 'player', key: 'weak', amount: 2 }, { to: 'player', key: 'frail', amount: 1 }] },
        phase: { name: '相位', intent: 'attack', damage: 5, block: 8 }
      },
      ai: function (e, api, rng) {
        var p = ['drain', 'phase', 'wail'];
        return p[e.turn % 3];
      }
    },
    centurion: {
      name: '机械百夫长', art: '🤖', hp: [26, 32],
      passive: { thorns: 3 },
      moves: {
        slashFrash: { name: '裂解斩', intent: 'attack', damage: 12 },
        guard: { name: '防御姿态', intent: 'defend', block: 12 }
      },
      ai: function (e, api, rng) { return rng() < 0.65 ? 'slashFrash' : 'guard'; }
    },
    sandViper: {
      name: '沙蝰', art: '🐍', hp: [30, 36],
      moves: {
        venomBite: { name: '毒牙', intent: 'attack_debuff', damage: 8, statuses: [{ to: 'player', key: 'poison', amount: 2 }] },
        coil: { name: '缠绞', intent: 'attack', damage: 6, times: 2 }
      },
      ai: function (e, api, rng) { return rng() < 0.5 ? 'venomBite' : 'coil'; }
    },
    taskmaster: {
      name: '监工', art: '😈', hp: [42, 48], elite: true,
      passive: { metallicize: 5 },
      moves: {
        scourge: { name: '鞭笞', intent: 'attack', damage: 14 },
        cries: { name: '残酷号令', intent: 'debuff', statuses: [{ to: 'player', key: 'weak', amount: 2 }, { to: 'player', key: 'vulnerable', amount: 2 }] },
        strengthen: { name: '激励', intent: 'buff', strength: 3 }
      },
      ai: function (e, api, rng) {
        if (e.turn === 0) return 'strengthen';
        return rng() < 0.6 ? 'scourge' : 'cries';
      }
    },
    titan: {
      name: '岩石泰坦', art: '🪨', hp: [46, 52], elite: true,
      moves: {
        slamDown: { name: '崩落', intent: 'attack', damage: 18 },
        harden: { name: '硬化', intent: 'defend', block: 15, strength: 2 }
      },
      ai: function (e, api, rng) { return (e.turn % 3 === 2) ? 'harden' : 'slamDown'; }
    },
    echo: {
      name: '虚空回响', art: '👁️', hp: [96, 96], boss: true,
      moves: {
        hex: { name: '十六进制诅咒', intent: 'debuff', statuses: [{ to: 'player', key: 'frail', amount: 3 }, { to: 'player', key: 'weak', amount: 3 }] },
        doubleDrain: { name: '双重汲取', intent: 'attack', damage: 10, times: 2 },
        consumeAll: { name: '吞噬', intent: 'attack', damage: 25 },
        veil: { name: '虚无帷幕', intent: 'defend', block: 25, strength: 2 }
      },
      pattern: ['hex', 'doubleDrain', 'veil', 'consumeAll'],
      ai: function (e, api, rng) { return e.def.pattern[e.turn % e.def.pattern.length]; }
    },

    /* --- 第三幕 --- */
    darkling: {
      name: '暗影潜伏者', art: '🦇', hp: [36, 44],
      moves: {
        rend: { name: '撕裂', intent: 'attack', damage: 7, times: 3 },
        curse: { name: '诅咒', intent: 'debuff', statuses: [{ to: 'player', key: 'weak', amount: 2 }] }
      },
      ai: function (e, api, rng) { return rng() < 0.75 ? 'rend' : 'curse'; }
    },
    necroKnight: {
      name: '亡魂骑士', art: '💀', hp: [40, 46],
      moves: {
        graveCleave: { name: '墓穴斩', intent: 'attack', damage: 16 },
        boneWall: { name: '骨墙', intent: 'defend', block: 12, strength: 2 }
      },
      ai: function (e, api, rng) { return (e.turn % 3 === 1) ? 'boneWall' : 'graveCleave'; }
    },
    abyssSpawn: {
      name: '深渊幼体', art: '🕷️', hp: [34, 40],
      moves: {
        spitToxin: { name: '毒液喷吐', intent: 'attack_debuff', damage: 8, statuses: [{ to: 'player', key: 'poison', amount: 3 }] },
        swarm: { name: '群袭', intent: 'attack', damage: 5, times: 3 }
      },
      ai: function (e, api, rng) { return rng() < 0.55 ? 'spitToxin' : 'swarm'; }
    },
    doubleHound: {
      name: '双头猎犬', art: '🐕', hp: [52, 58], elite: true,
      moves: {
        doubleBite: { name: '双头撕咬', intent: 'attack', damage: 8, times: 2 },
        howl: { name: '狂吠', intent: 'buff', strength: 4, block: 10 }
      },
      ai: function (e, api, rng) { return (e.turn % 3 === 0) ? 'howl' : 'doubleBite'; }
    },
    warlock: {
      name: '深渊术士', art: '🧙', hp: [48, 54], elite: true,
      moves: {
        boltDark: { name: '暗影箭', intent: 'attack_debuff', damage: 11, statuses: [{ to: 'player', key: 'frail', amount: 2 }] },
        darkRitual: { name: '黑暗仪式', intent: 'buff', statusSelf: { key: 'ritual', amount: 3 } },
        barrier: { name: '能量屏障', intent: 'defend', block: 20 }
      },
      ai: function (e, api, rng) {
        if (e.turn === 0) return 'darkRitual';
        var r = rng();
        if (r < 0.5) return 'boltDark';
        if (r < 0.8) return 'barrier';
        return 'boltDark';
      }
    },
    abyssalLord: {
      name: '深渊主宰', art: '👹', hp: [160, 160], boss: true, final: true,
      moves: {
        apocalypse: { name: '末日降临', intent: 'attack', damage: 18 },
        despair: { name: '绝望', intent: 'debuff', statuses: [{ to: 'player', key: 'vulnerable', amount: 3 }, { to: 'player', key: 'frail', amount: 3 }] },
        ascension: { name: '升华', intent: 'buff', strength: 4, block: 15 },
        slaughter: { name: '屠戮', intent: 'attack', damage: 9, times: 3 }
      },
      pattern: ['apocalypse', 'despair', 'ascension', 'slaughter'],
      ai: function (e, api, rng) {
        // 血量低于一半时进入狂暴循环
        if (e.hp < e.maxHp / 2) {
          return (e.turn % 2 === 0) ? 'slaughter' : 'apocalypse';
        }
        return e.def.pattern[e.turn % e.def.pattern.length];
      }
    }
  };

  /* 各幕遭遇配置：普通 / 精英 / Boss */
  var ENCOUNTERS = {
    1: {
      monster: [['jawWorm'], ['acidSlime'], ['cultist'], ['spikyFungi'], ['jawWorm', 'acidSlime'], ['acidSlime', 'spikyFungi']],
      elite: [['gremlinNob'], ['sentryWarden'], ['cultist', 'cultist']],
      boss: [['warden']],
      name: '腐化回廊'
    },
    2: {
      monster: [['ashenGhost'], ['centurion'], ['sandViper'], ['ashenGhost', 'centurion'], ['sandViper', 'ashenGhost'], ['centurion', 'cultist']],
      elite: [['taskmaster'], ['titan'], ['centurion', 'centurion']],
      boss: [['echo']],
      name: '灰烬荒原'
    },
    3: {
      monster: [['darkling'], ['necroKnight'], ['abyssSpawn'], ['darkling', 'abyssSpawn'], ['necroKnight', 'darkling']],
      elite: [['doubleHound'], ['warlock'], ['necroKnight', 'necroKnight']],
      boss: [['abyssalLord']],
      name: '深渊王座'
    }
  };

  /* ---------------- 遗物 ---------------- */
  var RELICS = {
    burningBlood: {
      name: '燃烧之血', art: '🔥', rarity: 'starter',
      desc: '战斗胜利后回复 6 点生命。',
      onVictory: function (g, api) { api.healFor(6, '燃烧之血'); }
    },
    vajra: {
      name: '金刚杵', art: '🗿',
      desc: '战斗开始时获得 1 点力量。',
      onCombatStart: function (g, api) { api.gainStatus('player', 'strength', 1); }
    },
    anchor: {
      name: '沉锚', art: '⚓',
      desc: '战斗开始时获得 10 点格挡。',
      onCombatStart: function (g, api) { api.gainBlock(10); }
    },
    bloodVial: {
      name: '血瓶', art: '🧪',
      desc: '战斗开始时回复 2 点生命。',
      onCombatStart: function (g, api) { api.healFor(2, '血瓶'); }
    },
    luckyCoin: {
      name: '幸运硬币', art: '🪙',
      desc: '战斗胜利时额外获得 12 金币。',
      onVictory: function (g, api) { g.player.gold += 12; }
    },
    bronzeCore: {
      name: '青铜核心', art: '💠',
      desc: '战斗开始时获得 3 层神器（每层可抵消一次负面状态）。',
      onCombatStart: function (g, api) { api.gainStatus('player', 'artifact', 3); }
    },
    strawberry: {
      name: '鲜红草莓', art: '🍓', rarity: 'shop',
      desc: '拾取时最大生命 +8 并回复等量生命。',
      onPickup: function (g) { g.player.maxHp += 8; g.player.hp += 8; }
    },
    ornamentalFan: {
      name: '玉骨折扇', art: '🪭',
      desc: '每回合打出第 3 张攻击牌时，获得 4 点格挡。',
      onCardPlay: function (g, card) {
        if (card.type() !== 'attack') return;
        g.combat.attackCountThisTurn += 1;
        if (g.combat.attackCountThisTurn % 3 === 0) {
          g.combat.player.block += 4;
          g.logMsg('玉骨折扇：获得 4 点格挡');
        }
      }
    },
    penNib: {
      name: '洇墨笔尖', art: '🖊️',
      desc: '每打出第 10 张攻击牌时，其伤害翻倍。',
      onCardPlay: function (g, card) {
        if (card.type() !== 'attack') return;
        g.combat.totalAttackCount += 1;
        if (g.combat.totalAttackCount % 10 === 0) {
          g.combat.doubleNextDamage = true;
          g.logMsg('洇墨笔尖：下一张攻击牌伤害翻倍！');
        }
      }
    },
    tungstenRod: {
      name: '钨钢棒', art: '🔩',
      desc: '受到的攻击伤害减少 1 点。',
      modifyIncoming: function (g, amount) { return Math.max(0, amount - 1); }
    },
    magicFlower: {
      name: '魔花', art: '🌸',
      desc: '休息时恢复的生命提高 50%。',
      restBonus: 0.5
    },
    eternalGear: {
      name: '永恒齿轮', art: '⚙️', rarity: 'boss',
      desc: '每回合额外获得 1 点能量。',
      energyBonus: 1
    },
    philosophersStone: {
      name: '贤者之石', art: '🔮', rarity: 'boss',
      desc: '每回合额外获得 1 点能量；所有敌人获得 1 点力量。',
      energyBonus: 1,
      onCombatStart: function (g, api) {
        g.combat.enemies.forEach(function (e) { if (e.alive) e.status.strength = (e.status.strength || 0) + 1; });
      }
    },
    ironHeart: {
      name: '钢铁之心', art: '🫀', rarity: 'boss',
      desc: '拾取时最大生命 +15 并回复等量生命。每场战斗开始时额外抽 1 张牌。',
      onPickup: function (g) { g.player.maxHp += 15; g.player.hp += 15; },
      handBonus: 1
    },
    goldenIdol: {
      name: '黄金神像', art: '🏺',
      desc: '获得的金币增加 25%。',
      goldBonus: 0.25
    }
  };

  /* ---------------- 事件 ---------------- */
  var EVENTS = [
    {
      id: 'ancientStele', name: '古老石碑', art: '🗿',
      text: '一座布满裂纹的石碑横在走廊中央，暗红色的符文缓缓搏动，像是某种心跳。',
      options: [
        {
          label: '献祭鲜血（失去 8 点生命）',
          enabled: function (g) { return g.player.hp > 8; },
          apply: function (g, api) {
            api.loseHp(8);
            api.grantRandomRelic('uncommon');
          }
        },
        { label: '绕道而行（获得 60 金币）', apply: function (g, api) { api.gainGold(60); } }
      ]
    },
    {
      id: 'wanderingSmith', name: '流浪铁匠', art: '🛠️',
      text: '一名披着斗篷的铁匠在篝火旁敲打着什么。「嘿，朋友，想让你的宝贝再锋利些吗？」',
      options: [
        {
          label: '支付 55 金币升级一张牌',
          enabled: function (g) { return g.player.gold >= 55; },
          apply: function (g, api) {
            g.player.gold -= 55;
            api.openUpgradeChoice();
          }
        },
        { label: '婉拒（回复 15 点生命）', apply: function (g, api) { api.healInAdventure(15); } }
      ]
    },
    {
      id: 'bloodSpring', name: '血泉', art: '⛲',
      text: '泉水中翻涌着温热的暗红液体，空气中弥漫着铁锈般的腥甜气息。',
      options: [
        {
          label: '痛饮（失去 12 点生命，获得随机遗物）',
          enabled: function (g) { return g.player.hp > 12; },
          apply: function (g, api) { api.loseHp(12); api.grantRandomRelic('rare'); }
        },
        { label: '沐浴（最大生命 +6 并回复 20 点生命）', apply: function (g, api) { g.player.maxHp += 6; api.healInAdventure(20); } }
      ]
    },
    {
      id: 'mysteriousChest', name: '神秘宝箱', art: '🧰',
      text: '箱子上没有任何锁孔，只有一道深深刻在木盖上的爪痕。',
      options: [
        {
          label: '强行撬开',
          apply: function (g, api) {
            if (api.chance(0.35)) {
              api.loseHp(14);
              g.logMsg('箱中机关喷出毒刺！你失去了 14 点生命。');
            } else {
              api.gainGold(110);
            }
          }
        },
        { label: '置之不理', apply: function (g, api) { } }
      ]
    }
  ];

  STS.CARDS = CARDS;
  STS.ENEMIES = ENEMIES;
  STS.ENCOUNTERS = ENCOUNTERS;
  STS.RELICS = RELICS;
  STS.EVENTS = EVENTS;
  STS.Card = Card;

  // 读取存档后调用：把全局 uid 计数抬到已用最大值之上，避免新生成卡牌与读档卡牌 uid 冲突
  STS.bumpUid = function (n) {
    if (typeof n === 'number' && n >= uidCounter) uidCounter = n + 1;
  };

  /* 卡池工具 */
  STS.pool = {
    byRarity: function (rarity) {
      return Object.keys(CARDS).filter(function (id) { return CARDS[id].rarity === rarity; });
    },
    drawable: function () {
      return Object.keys(CARDS).filter(function (id) { return CARDS[id].rarity !== 'basic'; });
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = STS;
})(typeof window !== 'undefined' ? window : globalThis);
