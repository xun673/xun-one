/* ===== UI 渲染与交互 ===== */
(function (root) {
  'use strict';
  var STS = (root.STS = root.STS || {});

  var UI = {};
  var game = null;
  var appEl = null;
  var dragState = null;
  var suppressClick = false;
  var selectedDifficulty = 0;
  var lastPlayedRect = null;
  var titleNotice = '';

  var STATUS_META = STS.STATUS_META;
  var RELICS = STS.RELICS;

  UI.init = function (el, g) {
    appEl = el;
    game = g;
    appEl.addEventListener('click', onClick);
    appEl.addEventListener('mousedown', onMouseDown);
    // 浏览器要求用户手势后才能启动音频，首次点击/按键时解锁
    appEl.addEventListener('mousedown', unlockAudio);
    appEl.addEventListener('click', unlockAudio);
    document.addEventListener('keydown', unlockAudio);
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('keydown', onKeyDown);
    // 鼠标移出页面 / 窗口失焦时松手会丢失 mouseup，兜底让卡牌归位
    document.addEventListener('mouseleave', onDragCancel);
    if (typeof root.addEventListener === 'function') root.addEventListener('blur', onDragCancel);
  };

  UI.setGame = function (g) { game = g; };
  UI.setNotice = function (msg) { titleNotice = String(msg || ''); };
  UI.selectedIndex = -1;

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  /* ---------------- 通用片段 ---------------- */
  function statusChips(status) {
    var out = '';
    Object.keys(status).forEach(function (k) {
      var v = status[k];
      if (!v) return;
      var meta = STATUS_META[k];
      if (!meta) return;
      out += '<span class="status-chip ' + meta.kind + '" title="' + esc(meta.name + '：' + meta.desc) + '">' +
        meta.icon + ' ' + meta.name + ' ' + v + '</span>';
    });
    return out;
  }

  function cardHtml(card, opts) {
    opts = opts || {};
    var typeName = card.type() === 'attack' ? '攻击' : card.type() === 'skill' ? '技能' : '能力';
    var cls = ['card', card.type()];
    if (card.upgraded) cls.push('card-upgraded');
    if (opts.small) cls.push('card-small');
    if (opts.selected) cls.push('selected');
    if (opts.unplayable) cls.push('unplayable');
    var attrs = '';
    if (opts.act) attrs += ' data-act="' + opts.act + '"';
    if (opts.index !== undefined) attrs += ' data-index="' + opts.index + '"';
    if (opts.uid !== undefined) attrs += ' data-uid="' + opts.uid + '"';
    var styleStr = '';
    if (opts.marginLeft) styleStr += 'margin-left:' + opts.marginLeft + 'px;';
    if (opts.style) styleStr += opts.style;
    if (styleStr) attrs += ' style="' + styleStr + '"';
    return '<div class="' + cls.join(' ') + '"' + attrs + '>' +
      '<div class="card-cost">' + card.cost() + '</div>' +
      '<div class="card-art">' + card.def.art + '</div>' +
      '<div class="card-name">' + esc(card.name()) + '</div>' +
      '<div class="card-type">' + typeName + (card.def.exhaust ? ' · 消耗' : '') + '</div>' +
      '<div class="card-text">' + card.text() + '</div>' +
      (opts.price !== undefined ? '<div class="card-type rarity-rare">' + opts.price + ' 金币</div>' : '') +
      '</div>';
  }

  function intentHtml(e) {
    if (!e.intent) return '<div class="intent">—</div>';
    var it = e.intent;
    var dmg = game.intentDamage(e);
    var icon = '❓', txt = '';
    if (it.intent === 'attack' || it.intent === 'attack_debuff') {
      icon = '⚔️';
      txt = dmg + (it.times > 1 ? ' × ' + it.times : '');
      if (it.intent === 'attack_debuff') txt += ' ☠';
    } else if (it.intent === 'defend') {
      icon = '🛡️'; txt = it.block ? String(it.block) : '';
    } else if (it.intent === 'buff') { icon = '⬆️'; txt = '强化'; }
    else if (it.intent === 'debuff') { icon = '☠️'; txt = '诅咒'; }
    return '<div class="intent" title="' + esc(it.name) + '">' + icon + ' <b>' + txt + '</b></div>';
  }

  // 血条：ghost(浅色残影，慢) + fill(红色，快)，render 后由 animateBars 触发过渡
  function hpBar(id, hp, maxHp, cls, label) {
    var pct = Math.max(0, Math.round(hp / maxHp * 100));
    return '<div class="hpbar ' + (cls || '') + '" data-bar="' + id + '">' +
      '<div class="ghost" data-pct="' + pct + '"></div>' +
      '<div class="fill" data-pct="' + pct + '"></div>' +
      '<div class="txt">' + (label || (hp + ' / ' + maxHp)) + '</div></div>';
  }

  var lastPct = {};
  function animateBars() {
    var bars = document.querySelectorAll('.hpbar[data-bar]');
    for (var i = 0; i < bars.length; i++) {
      var bar = bars[i];
      var id = bar.getAttribute('data-bar');
      var layers = bar.querySelectorAll('[data-pct]');
      if (!layers.length) continue;
      var pct = parseFloat(layers[0].getAttribute('data-pct'));
      var prev = lastPct[id];
      for (var j = 0; j < layers.length; j++) {
        if (prev === undefined) {
          layers[j].style.width = pct + '%';
        } else {
          layers[j].style.width = prev + '%';
          void bar.offsetWidth;          // 强制回流，让宽度变化产生过渡动画
          layers[j].style.width = pct + '%';
        }
      }
      lastPct[id] = pct;
    }
  }

  function restHealAmount() {
    return game.restHealAmount();
  }

  /* ---------------- 特效锚点快照 ---------------- */
  // 致命一击后敌人 alive=false，重绘时其 DOM 会被移除；特效延迟播放时已找不到目标。
  // 因此在每次重绘前记录各实体模型中心的屏幕坐标，供特效回退使用。
  var anchorCache = {};
  function snapshotAnchors() {
    if (!appEl || !appEl.querySelectorAll) return;
    var nodes = appEl.querySelectorAll('.enemy, #player');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var id = el.id;
      if (!id) continue;
      var a = fxAnchor(el, id);
      if (a && a.getBoundingClientRect) anchorCache[id] = centerOf(a);
    }
  }

  /* ---------------- 主渲染 ---------------- */
  UI.render = function () {
    if (!appEl) return;
    snapshotAnchors();
    if (!game || game.screen === 'title') {
      appEl.innerHTML = renderTitle();
      return;
    }
    if (game.screen === 'victory') {
      appEl.innerHTML = renderEnd(true);
      return;
    }
    var html = renderTopbar() +
      (game.screen === 'combat' ? renderCombat() : renderMap()) +
      renderOverlay() + renderPending() + renderRelicView();
    appEl.innerHTML = html;
    animateBars();
    processFX();
    if (game.screen !== 'combat') autoScrollMap();
    saveIfPlaying();
  };

  // 自动存档：仅在游戏进行中（地图/战斗）保存；本局结束（通关或阵亡）则清除存档
  function saveIfPlaying() {
    if (!game) return;
    var over = game.victory === true ||
      (game.screen === 'combat' && game.combat && game.combat.over);
    if (over) STS.clearSave();
    else if (game.screen === 'map' || game.screen === 'combat') STS.saveGame(game);
  }

  function renderTitle() {
    var hasSave = STS.hasSave();
    var unlocked = STS.getUnlockedDifficulty ? STS.getUnlockedDifficulty() : 0;
    if (selectedDifficulty > unlocked) selectedDifficulty = unlocked;
    var diffBtns = '';
    for (var i = 0; i <= 5; i++) {
      var label = i === 0 ? '普通' : '进阶' + i;
      var locked = i > unlocked;
      diffBtns += '<button data-act="pickdiff" data-index="' + i + '"' +
        (locked ? ' disabled' : '') + ' class="' + (selectedDifficulty === i ? 'primary' : '') + '">' +
        (locked ? '🔒 ' : '') + label + '</button>';
    }
    return '<div class="screen center-col">' +
      '<h1 class="logo">深渊尖塔</h1>' +
      '<div class="subtitle">A S H E N &nbsp; S P I R E</div>' +
      '<div class="muted" style="max-width:540px;text-align:center;line-height:1.8">' +
      '构筑你的牌组，攀爬三层高塔，在每一场回合制卡牌战斗中做出抉择。<br>' +
      '每一次倒下都是新的开始。' +
      '</div>' +
      '<div class="muted" style="margin-top:14px">选择难度 · 通关当前难度解锁下一档</div>' +
      '<div class="row" style="margin-top:8px;justify-content:center;flex-wrap:wrap">' + diffBtns + '</div>' +
      (titleNotice ? '<div class="muted" style="color:#c0392b;margin-top:10px">' + esc(titleNotice) + '</div>' : '') +
      (hasSave ? '<button class="primary" data-act="continue" style="margin-top:18px">继续游戏</button>' : '') +
      '<div class="row" style="margin-top:22px">' +
      '<input class="seed-input" id="seed-input" placeholder="输入种子（可留空）" />' +
      '<button class="primary" data-act="start" style="margin-left:10px">开始爬塔</button>' +
      '</div>' +
      '<div class="muted" style="margin-top:18px">操作：点击或拖拽卡牌出牌 · 数字键 1-9 快速出牌 · 空格结束回合</div>' +
      '</div>';
  }

  function renderEnd(won) {
    return '<div class="screen center-col">' +
      '<h1 class="logo" style="font-size:52px">' + (won ? '登 顶 ！' : '倒 下 了') + '</h1>' +
      '<div class="subtitle">' + (won ? '深渊主宰已被击败' : '第 ' + game.act + ' 幕 · ' + game.floorLabel) + '</div>' +
      '<div class="panel" style="min-width:320px;text-align:center;line-height:2">' +
      '<div>种子：<b>' + esc(game.seed) + '</b></div>' +
      '<div>牌组：<b>' + game.player.deck.length + '</b> 张</div>' +
      '<div>金币：<b>' + game.player.gold + '</b></div>' +
      '<div>遗物：<b>' + game.player.relics.length + '</b> 件</div>' +
      '</div>' +
      '<button class="gold" data-act="restart">再来一局</button>' +
      '</div>';
  }

  function renderTopbar() {
    var p = game.player;
    var relics = p.relics.map(function (id) {
      var r = RELICS[id];
      return '<span class="relic-chip" data-act="relic" data-id="' + esc(id) + '" title="' + esc(r.name + '：' + r.desc) + '">' + r.art + '</span>';
    }).join('');
    var actName = STS.ENCOUNTERS[game.act] ? STS.ENCOUNTERS[game.act].name : '';
    var rowInfo = game.currentRow >= 0 ? ' · 第 ' + (game.currentRow + 1) + ' 层' : '';
    return '<div id="topbar">' +
      '<div class="stat"><span class="icon">❤️</span>' +
      hpBar('topbar', p.hp, p.maxHp) + '</div>' +
      '<div class="stat"><span class="icon">🪙</span><b>' + p.gold + '</b></div>' +
      '<div class="relic-strip">' + relics + '</div>' +
      '<div class="spacer"></div>' +
      '<div class="stat"><span class="tag">第 ' + game.act + ' 幕 · ' + actName + rowInfo +
        ' · ' + (game.difficulty ? '进阶' + game.difficulty : '普通') + '</span></div>' +
      '<button data-act="viewdeck">牌组 ' + p.deck.length + '</button>' +
      '<button data-act="audio" title="音效开关">' + (STS.Audio && !STS.Audio.enabled() ? '🔇' : '🔊') + '</button>' +
      '<button data-act="settings" title="保存或放弃本局"' +
        (game.overlay || game.pending || game.relicView ? ' disabled' : '') + '>⚙ 设置</button>' +
      '</div>';
  }

  /* ---------------- 手牌宽度自适应 ---------------- */
  // 可用宽度 = 视口宽 - 左侧能量区 150 - 右侧按钮区 150 - 边距 42
  // 全屏后按实际视口计算；Node 测试环境无 window.innerWidth 时回退到原设计宽度 1280
  var CARD_W = 138, CARD_GAP = 8, MIN_VISIBLE = 38;
  var HAND_SIDE = 150, HAND_MARGIN = 42;
  function handAvail() {
    var w = (typeof window !== 'undefined' && window.innerWidth) ||
      (appEl && appEl.clientWidth) || 1280;
    return Math.max(320, w - HAND_SIDE * 2 - HAND_MARGIN);
  }
  function handOverlap(count) {
    if (count <= 1) return 0;
    var avail = handAvail();
    var need = count * CARD_W + (count - 1) * CARD_GAP;
    if (need <= avail) return 0;
    var overlap = Math.ceil((need - avail) / (count - 1));
    return Math.min(overlap, CARD_W - MIN_VISIBLE);
  }

  /* ---------------- 角色立绘：伊蕾娜 ----------------
     主立绘为 assets/elaina_cutout.png（参考图抠图：人物 + 扫帚，透明背景）；
     此 SVG 仅在图片加载失败时兜底（如离线且资源缺失）。 */
  var HERO_SVG =
    '<svg viewBox="0 0 200 240" xmlns="http://www.w3.org/2000/svg">' +
    '<ellipse cx="100" cy="224" rx="72" ry="14" fill="rgba(168,110,224,.20)"/>' +
    '<path d="M44 234 L58 132 Q100 114 142 132 L156 234 Z" fill="#1b1526" stroke="#3c3350" stroke-width="2"/>' +
    '<path d="M68 130 Q100 152 132 130 L126 178 Q100 192 74 178 Z" fill="#241c33" stroke="#3c3350" stroke-width="2"/>' +
    '<circle cx="100" cy="152" r="6" fill="#a86ee0" stroke="#e6d3ff" stroke-width="1.5"/>' +
    '<rect x="92" y="110" width="16" height="26" fill="#efcdb2"/>' +
    '<ellipse cx="100" cy="96" rx="30" ry="33" fill="#f6dcc4"/>' +
    '<path d="M62 96 Q60 40 100 38 Q140 40 138 96 L136 152 Q128 118 100 116 Q72 118 64 152 Z" fill="#c9cad8"/>' +
    '<path d="M70 86 Q72 52 100 50 Q128 52 130 86 Q120 64 100 64 Q80 64 70 86 Z" fill="#e3e4ee"/>' +
    '<ellipse cx="88" cy="98" rx="5" ry="6.5" fill="#8b5cf6"/>' +
    '<ellipse cx="112" cy="98" rx="5" ry="6.5" fill="#8b5cf6"/>' +
    '<circle cx="89.6" cy="95.6" r="1.7" fill="#ffffff"/>' +
    '<circle cx="113.6" cy="95.6" r="1.7" fill="#ffffff"/>' +
    '<path d="M95 113 Q100 117 105 113" stroke="#c98d8d" stroke-width="1.6" fill="none" stroke-linecap="round"/>' +
    '<ellipse cx="100" cy="54" rx="66" ry="16" fill="#191325" stroke="#3c3350" stroke-width="2"/>' +
    '<path d="M62 52 Q74 -4 118 8 Q108 32 96 52 Z" fill="#221a33" stroke="#3c3350" stroke-width="2"/>' +
    '<path d="M96 52 Q108 32 118 8 Q126 2 132 6 L138 24 Q120 36 100 52 Z" fill="#2a2140" stroke="#3c3350" stroke-width="1.5"/>' +
    '<circle cx="100" cy="46" r="7" fill="#a86ee0" stroke="#f0dcff" stroke-width="2"/>' +
    '<path d="M100 39 L100 53 M93 46 L107 46" stroke="#f0dcff" stroke-width="1.6"/>' +
    '</svg>';
  STS.HERO_SVG = HERO_SVG; // 立绘图片加载失败时的兜底

  function heroPortraitHtml() {
    return '<div class="hero-portrait">' +
      '<img class="hero-img" src="assets/elaina_cutout.png" alt="伊蕾娜"' +
      ' onerror="this.outerHTML=STS.HERO_SVG">' +
      '<div class="hero-name">伊蕾娜</div></div>';
  }
  STS.HERO_SVG = HERO_SVG; // 图片加载失败时的兜底立绘

  /* ---------------- 战斗界面 ---------------- */
  function renderCombat() {
    var c = game.combat;
    var alive = c.enemies.filter(function (e) { return e.alive; });
    var enemies = alive.map(function (e, idx) {
      return '<div class="enemy targetable" id="' + e.uid + '" data-act="enemy" data-index="' + idx + '">' +
        '<div class="enemy-top">' + intentHtml(e) + '</div>' +
        '<div class="sprite">' + e.art + '</div>' +
        hpBar(e.uid, e.hp, e.maxHp, 'enemy-hp', e.hp + ' / ' + e.maxHp) +
        '<div class="enemy-name">' + esc(e.name) + '</div>' +
        '<div class="status-row">' + statusChips(e.status) + '</div>' +
        '</div>';
    }).join('');

    var pb = c.player;
    var p = game.player;

    // 扇形手牌：旋转 + 边缘下沉；重叠量沿用 handOverlap，保证不越界
    var n = c.hand.length;
    var overlap = Math.max(handOverlap(n), n > 1 ? 22 : 0);
    var spread = Math.min(5, 44 / Math.max(n - 1, 1));
    var hand = c.hand.map(function (card, i) {
      var off = i - (n - 1) / 2;
      var angle = (off * spread).toFixed(2);
      var dip = Math.round(off * off * 4);
      return cardHtml(card, {
        index: i, act: 'card',
        selected: UI.selectedIndex === i,
        unplayable: !game.cardPlayable(card),
        marginLeft: i > 0 ? -overlap : 0,
        style: 'transform:rotate(' + angle + 'deg) translateY(' + dip + 'px);'
      });
    }).join('');

    return '<div id="combat">' +
      '<div class="battlefield">' +
      '<div class="hero-side" id="player">' +
      heroPortraitHtml() +
      '<div class="hero-block">🛡 格挡 <b>' + pb.block + '</b></div>' +
      hpBar('player', p.hp, p.maxHp, 'hero-hp') +
      '<div class="status-row hero-status">' + statusChips(pb.status) + '</div>' +
      '</div>' +
      '<div class="enemies-row">' + (enemies || '<div class="muted battle-empty">场上已无敌人</div>') + '</div>' +
      '</div>' +
      '<div class="hand-area">' +
      '<div class="hand">' + hand + '</div>' +
      '<div class="pile-info left">🂠 抽牌堆 <b>' + c.drawPile.length + '</b></div>' +
      '<div class="pile-info right">弃牌 <b>' + c.discardPile.length + '</b> · 消耗 <b>' + c.exhaustPile.length + '</b></div>' +
      '</div>' +
      '<div class="energy-orb' + (c.energy === 0 ? ' empty' : '') + '">' +
      '<b>' + c.energy + '/' + c.maxEnergy + '</b><span>能量</span></div>' +
      '<button class="primary end-turn-btn" data-act="endturn" ' +
      (c.phase === 'player' ? '' : 'disabled') + '>结束回合<span class="turn-no">第 ' + c.turn + ' 回合</span></button>' +
      '</div>';
  }

  /* ---------------- 地图界面 ---------------- */
  function renderMap() {
    var m = game.map;
    if (!m) return '<div class="screen"></div>';
    var height = m.height;
    var edgeSvg = '<svg class="map-edges" width="100%" height="' + height + '" preserveAspectRatio="none">';
    Object.keys(m.edges).forEach(function (fromId) {
      var a = m.nodes[fromId];
      m.edges[fromId].forEach(function (toId) {
        var b = m.nodes[toId];
        if (!b) return;
        var lit = (a.id === game.currentNodeId);
        edgeSvg += '<line x1="' + a.xPct + '%" y1="' + a.y + '" x2="' + b.xPct + '%" y2="' + b.y +
          '" stroke="' + (lit ? '#d9b45c' : '#3a3149') + '" stroke-width="' + (lit ? 2.5 : 1.5) + '"' +
          (lit ? '' : ' stroke-dasharray="4 4"') + '/>';
      });
    });
    edgeSvg += '</svg>';

    var nodeHtml = '';
    Object.keys(m.nodes).forEach(function (id) {
      var n = m.nodes[id];
      var available = game.canEnterNode(id);
      var cls = ['map-node'];
      if (available) cls.push('available');
      if (n.visited) cls.push('visited');
      if (id === game.currentNodeId) cls.push('current');
      var attr = available ? ' data-act="node" data-id="' + id + '"' : '';
      nodeHtml += '<div class="' + cls.join(' ') + '" style="left:' + n.xPct + '%;top:' + n.y + 'px"' + attr +
        ' title="' + esc(n.name) + '">' + n.icon + '</div>';
    });

    var sideHtml = '<div class="map-side">' +
      '<h2 class="title" style="font-size:20px">塔层路线</h2>' +
      '<div class="muted">点击发光的节点前进，路线不可逆。</div><div class="divider"></div>' +
      '<div class="muted" style="line-height:1.9">' +
      '<div>⚔️ 普通战斗 · 金币与卡牌</div>' +
      '<div>💀 精英 · 高风险，掉落遗物</div>' +
      '<div>👑 首领 · 通往下一幕</div>' +
      '<div>🔥 休息点 · 回血或升级卡牌</div>' +
      '<div>🎁 宝箱 · 遗物或大量金币</div>' +
      '<div>🏪 商店 · 消费金币强化牌组</div>' +
      '<div>❓ 事件 · 未知的选择</div>' +
      '</div><div class="divider"></div>' +
      '<div class="muted">当前位置：' + (game.currentRow >= 0 ? '第 ' + (game.currentRow + 1) + ' 层' : '尚未出发') + '</div>' +
      '</div>';

    return '<div id="mapview"><div class="map-scroll" id="map-scroll">' +
      '<div class="map-canvas" style="height:' + (height + 40) + 'px">' + edgeSvg + nodeHtml + '</div>' +
      '</div>' + sideHtml + '</div>';
  }

  function autoScrollMap() {
    var el = document.getElementById('map-scroll');
    if (!el) return;
    var y = 60 + Math.max(0, game.currentRow) * 96 - 300;
    el.scrollTop = Math.max(0, y);
  }

  /* ---------------- 覆盖层 ---------------- */
  function renderOverlay() {
    var o = game.overlay;
    if (!o) return '';
    if (o.type === 'reward') return renderReward(o);
    if (o.type === 'defeat') {
      return '<div class="overlay"><div class="panel modal">' +
        '<h2 class="title" style="color:#c0392b">你倒下了</h2>' +
        '<div class="muted">第 ' + game.act + ' 幕 · ' + esc(game.floorLabel) + '</div>' +
        '<div class="divider"></div>' +
        '<button class="gold" data-act="restart">重新开始</button>' +
        '</div></div>';
    }
    if (o.type === 'rest') {
      return '<div class="overlay"><div class="panel modal">' +
        '<h2 class="title">🔥 营火休整</h2>' +
        '<div class="muted">在火堆旁选择一种休息方式。</div><div class="divider"></div>' +
        '<div class="row" style="justify-content:center">' +
        '<button class="primary" data-act="restheal">休息 · 回复 ' + restHealAmount() + ' 点生命</button>' +
        '<button class="gold" data-act="restupgrade">锻造 · 升级一张牌</button>' +
        '</div></div></div>';
    }
    if (o.type === 'treasure') {
      var body;
      if (!o.opened) body = '<button class="gold" data-act="opentreasure">打开宝箱</button>';
      else if (o.relic) {
        var tr = RELICS[o.relic];
        body = '<div style="font-size:46px">' + tr.art + '</div><div><b>' + tr.name + '</b></div>' +
          '<div class="muted">' + esc(tr.desc) + '</div>';
      } else {
        body = '<div style="font-size:46px">🪙</div><div>获得 <b class="rarity-rare">' + o.gold + '</b> 金币</div>';
      }
      return '<div class="overlay"><div class="panel modal">' +
        '<h2 class="title">🎁 宝箱</h2>' + body +
        (o.opened ? '<div class="divider"></div><button class="gold" data-act="closetreasure">继续</button>' : '') +
        '</div></div>';
    }
    if (o.type === 'settings') {
      return '<div class="overlay"><div class="panel modal">' +
        '<h2 class="title">⚙ 设置</h2>' +
        '<div class="muted">当前：第 ' + game.act + ' 幕 · ' + esc(game.floorLabel) + '</div>' +
        (o.error ? '<div class="muted" style="color:#c0392b">' + esc(o.error) + '</div>' : '') +
        '<div class="divider"></div>' +
        '<button class="primary" data-act="saveexit">保存并返回主页面</button>' +
        '<button class="gold" data-act="abandon">放弃本局（清除存档）</button>' +
        '<div class="divider"></div>' +
        '<button data-act="closesettings">返回游戏</button>' +
        '</div></div>';
    }
    if (o.type === 'shop') return renderShop(o);
    if (o.type === 'event') return renderEvent(o);
    return '';
  }

  function renderReward(o) {
    var cardList = o.taken ? '<div class="muted">你已选择了卡牌</div>' :
      o.cards.map(function (id) {
        return cardHtml(new STS.Card(id), { act: 'rewardcard', index: id, small: true });
      }).join('');
    var relicHtml = '';
    if (o.relic && !o.relicTaken) {
      var r = RELICS[o.relic];
      relicHtml = '<div class="divider"></div>' +
        '<div class="panel" style="display:inline-flex;gap:14px;cursor:pointer" data-act="rewardrelic">' +
        '<div style="font-size:34px">' + r.art + '</div>' +
        '<div style="text-align:left"><b>' + r.name + '</b><div class="muted">' + esc(r.desc) + '</div></div>' +
        '</div>';
    }
    return '<div class="overlay"><div class="panel modal">' +
      '<h2 class="title">战斗胜利</h2>' +
      '<div>获得金币 <b class="rarity-rare">' + o.gold + '</b></div>' +
      '<div class="divider"></div>' +
      '<div class="card-grid">' + cardList + '</div>' +
      relicHtml +
      '<div class="divider"></div>' +
      '<button class="gold" data-act="closereward">继续</button>' +
      '</div></div>';
  }

  function renderShop(o) {
    var d = o.data;
    var cards = d.cards.map(function (item, i) {
      if (item.sold) return '<div class="card card-small" style="opacity:.3"><div class="card-art">✔️</div>' +
        '<div class="card-name">已售出</div></div>';
      var c = new STS.Card(item.id);
      var afford = game.player.gold >= item.price;
      return cardHtml(c, { small: true, act: 'shopcard', index: i, price: item.price, unplayable: !afford });
    }).join('');
    var relics = d.relics.map(function (item, i) {
      var r = RELICS[item.id];
      if (item.sold) return '<div class="panel muted" style="width:210px">已售出</div>';
      var afford = game.player.gold >= item.price;
      return '<div class="panel" data-act="shoprelic" data-index="' + i + '" style="width:210px;cursor:pointer;' +
        (afford ? '' : 'opacity:.45') + '">' +
        '<div style="font-size:28px">' + r.art + '</div><b>' + r.name + '</b>' +
        '<div class="muted" style="font-size:11px">' + esc(r.desc) + '</div>' +
        '<div class="rarity-rare">' + item.price + ' 金币</div></div>';
    }).join('');
    var canRemove = !d.removeUsed && game.player.gold >= d.removePrice;
    return '<div class="overlay"><div class="panel modal">' +
      '<h2 class="title">🏪 商店 · 持有 ' + game.player.gold + ' 金币</h2>' +
      '<div class="muted">卡牌</div><div class="card-grid">' + cards + '</div>' +
      '<div class="divider"></div><div class="muted">遗物</div>' +
      '<div class="row" style="justify-content:center">' + (relics || '<div class="muted">已售罄</div>') + '</div>' +
      '<div class="divider"></div>' +
      '<div class="row" style="justify-content:center">' +
      '<button data-act="shopremove" ' + (canRemove ? '' : 'disabled') + '>移除一张牌（' + d.removePrice + ' 金币）</button>' +
      '<button class="gold" data-act="closeshop">离开商店</button>' +
      '</div></div></div>';
  }

  function renderEvent(o) {
    var ev = o.data;
    var chosen = o.result !== null && o.result !== undefined;
    var body;
    if (!chosen) {
      body = ev.options.map(function (opt, i) {
        var enabled = !opt.enabled || opt.enabled(game);
        return '<button class="primary" data-act="eventoption" data-index="' + i + '"' + (enabled ? '' : ' disabled') +
          ' style="min-width:280px">' + esc(opt.label) + '</button>';
      }).join('');
    } else {
      body = '<div class="muted">你做出了选择。</div>';
    }
    return '<div class="overlay"><div class="panel modal">' +
      '<div style="font-size:44px">' + ev.art + '</div>' +
      '<h2 class="title">' + esc(ev.name) + '</h2>' +
      '<div class="muted" style="max-width:520px;line-height:1.8">' + esc(ev.text) + '</div>' +
      '<div class="divider"></div>' +
      '<div class="choice-col" style="align-items:center">' + body + '</div>' +
      (chosen ? '<div class="divider"></div><button class="gold" data-act="closeevent">继续</button>' : '') +
      '</div></div>';
  }

  /* ---------------- 待选择卡牌弹窗 ---------------- */
  function renderPending() {
    var p = game.pending;
    if (!p) return '';
    var list = p.cards.map(function (card) {
      if (p.cb) return cardHtml(card, { small: true, act: 'pick', uid: card.uid });
      return cardHtml(card, { small: true });
    }).join('');
    return '<div class="overlay"><div class="panel modal">' +
      '<h2 class="title">' + esc(p.title) + '</h2>' +
      '<div class="card-grid">' + list + '</div>' +
      '<div class="divider"></div>' +
      '<button class="gold" data-act="closepending">' + (p.cb ? '取消' : '关闭') + '</button>' +
      '</div></div>';
  }

  function findCardByUid(uid) {
    if (!game.player) return null;
    var out = null;
    game.player.deck.forEach(function (c) { if (String(c.uid) === String(uid)) out = c; });
    return out;
  }

  /* ---------------- 遗物详情弹窗 ---------------- */
  function renderRelicView() {
    var id = game.relicView;
    if (!id) return '';
    var r = RELICS[id];
    if (!r) return '';
    var tierMap = { starter: '初始', common: '普通', uncommon: '罕见', rare: '稀有', special: '特殊' };
    var tierName = tierMap[r.rarity] || r.rarity || '特殊';
    var tierCls = r.rarity === 'rare' ? 'rarity-rare' : (r.rarity === 'uncommon' ? 'rarity-uncommon' : 'rarity-common');
    return '<div class="overlay"><div class="panel modal relic-modal">' +
      '<div class="relic-art">' + r.art + '</div>' +
      '<h2 class="title">' + esc(r.name) + '</h2>' +
      '<div class="relic-tier ' + tierCls + '">' + tierName + '遗物</div>' +
      '<div class="divider"></div>' +
      '<div class="relic-desc">' + esc(r.desc) + '</div>' +
      '<div class="divider"></div>' +
      '<button class="gold" data-act="closerelic">关闭</button>' +
      '</div></div>';
  }

  /* ---------------- 特效 ---------------- */
  function raf(fn) {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(fn);
    else setTimeout(fn, 16);
  }

  function addTempEl(cls, left, top, life) {
    var el = document.createElement('div');
    el.className = cls;
    el.style.left = left + 'px';
    el.style.top = top + 'px';
    document.body.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, life);
    return el;
  }

  function centerOf(el) {
    var r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top, w: r.width, h: r.height };
  }

  // 特效锚点：取角色"模型"本身（敌人立绘 / 玩家立绘），而非整张卡片的中心
  function fxAnchor(el, id) {
    if (id === 'player') {
      var hero = document.querySelector('.hero-img') || document.querySelector('.hero-portrait svg');
      if (hero) return hero;
      return el;
    }
    if (el && el.querySelector) {
      var sp = el.querySelector('.sprite');
      if (sp) return sp;
    }
    return el;
  }

  function screenShake(strong) {
    if (!appEl) return;
    appEl.classList.remove('shake-screen', 'shake-screen-hard');
    void appEl.offsetWidth;
    appEl.classList.add(strong ? 'shake-screen-hard' : 'shake-screen');
    setTimeout(function () { appEl.classList.remove('shake-screen', 'shake-screen-hard'); }, strong ? 380 : 300);
  }

  function hurtVignette() {
    var v = document.getElementById('fx-layer');
    if (!v) return;
    v.classList.remove('hurt');
    void v.offsetWidth;
    v.classList.add('hurt');
  }

  // 取实体模型中心：DOM 还在则用实时坐标；已被移除（如刚被击杀）则用渲染前快照
  function anchorPos(id) {
    var el = document.getElementById(id);
    if (el) {
      var a = fxAnchor(el, id);
      if (a && a.getBoundingClientRect) return centerOf(a);
    }
    return anchorCache[id] || null;
  }

  function unlockAudio() {
    if (STS.Audio && STS.Audio.unlock) STS.Audio.unlock();
  }

  function sfx(kind, side) {
    if (STS.Audio && STS.Audio.play) STS.Audio.play(kind, side);
  }

  // 弹道：从攻击方模型中心飞向被攻击方模型中心
  function playCast(f) {
    sfx('attack', (f.source || 'player') === 'player');
    var a = anchorPos(f.source || 'player');
    var b = anchorPos(f.target);
    if (!a || !b) return;
    var orb = addTempEl('cast-orb', a.x, a.y, 300);
    raf(function () {
      orb.style.transform = 'translate(' + (b.x - a.x) + 'px,' + (b.y - a.y) + 'px) scale(.55)';
      orb.style.opacity = '.85';
    });
  }

  // 死亡消散：敌人 DOM 已移除时，用快照坐标在原地播放立绘溶解 + 光环 + 碎片
  function playDeath(f) {
    var c = anchorPos(f.target);
    if (!c) return;
    var el = document.createElement('div');
    el.className = 'enemy-death';
    el.style.left = c.x + 'px';
    el.style.top = c.y + 'px';
    var shards = '';
    for (var i = 0; i < 6; i++) {
      var ang = i * Math.PI / 3;
      shards += '<i class="death-shard" style="--dx:' + Math.round(Math.cos(ang) * 76) +
        'px;--dy:' + Math.round(Math.sin(ang) * 62) + 'px"></i>';
    }
    el.innerHTML = '<div class="death-ring"></div>' + shards +
      '<div class="death-sprite">' + (f.art || '💀') + '</div>' +
      '<div class="death-label">' + esc(f.name || '敌人') + ' 被击败</div>';
    document.body.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 1000);
  }

  // 命中反馈：飘字 + 冲击环 + 受击闪红 + 抖动（+ 玩家受击时的屏幕红晕）
  function playImpact(f) {
    if (f.kind === 'damage') sfx('hurt', f.target === 'player');
    var el = document.getElementById(f.target);
    var anchor = el ? fxAnchor(el, f.target) : null;
    var c = anchor && anchor.getBoundingClientRect ? centerOf(anchor) : anchorPos(f.target);
    if (!c) return;
    var cls = 'float-num';
    if (f.kind === 'damage') cls += f.amount >= 15 ? ' crit' : ' dmg';
    else if (f.kind === 'block') cls += ' block-num';
    else cls += ' heal-num';

    var num = document.createElement('div');
    num.className = cls;
    num.textContent = (f.kind === 'damage' ? '-' : f.kind === 'heal' ? '+' : '⛨') + f.amount;
    num.style.left = c.x + 'px';
    num.style.top = (c.top + 8) + 'px';
    document.body.appendChild(num);
    setTimeout(function () { if (num.parentNode) num.parentNode.removeChild(num); }, 1000);

    if (f.kind === 'damage') {
      addTempEl('impact-ring', c.x, c.y, 460);
      addTempEl('spark', c.x, c.y, 400);
      // 模型本体红光闪烁 / 抖动（敌人已阵亡时 DOM 不存在，由死亡特效接管）
      if (anchor && anchor.classList) {
        anchor.classList.remove('hit-flash');
        void anchor.offsetWidth;
        anchor.classList.add('hit-flash');
        setTimeout(function () { anchor.classList.remove('hit-flash'); }, 320);
        anchor.classList.add('shake-hard');
        setTimeout(function () { anchor.classList.remove('shake-hard'); }, 360);
      }
      if (f.target === 'player') {
        hurtVignette();
        screenShake(f.amount >= 12);
      } else {
        screenShake(false);
      }
    } else if (f.kind === 'block') {
      addTempEl('impact-ring shield', c.x, c.y, 420);
    }
  }

  function processFX() {
    if (!game) return;
    var items = game.fx;
    if (!items.length) return;
    game.fx = [];
    items.forEach(function (f) {
      if (f.kind === 'cast') {
        playCast(f);
        return;
      }
      if (f.kind === 'death') {
        // 命中飘字(150ms)之后才消散，形成"受击 → 阵亡"的节奏
        setTimeout(function () { playDeath(f); }, 340);
        return;
      }
      if (f.kind === 'draw') { playDraw(f); return; }
      if (f.kind === 'exhaust') { playExhaust(f); return; }
      // 命中特效略延迟，与弹道到达时间对齐
      setTimeout(function () { playImpact(f); }, f.kind === 'damage' || f.kind === 'block' ? 150 : 0);
    });
  }

  // 牌堆位置：真实 DOM 优先，Node 测试环境回退到视口角落
  function pileCenter(sel, side) {
    var el = document.querySelector(sel);
    if (el && el.getBoundingClientRect) return centerOf(el);
    var w = (typeof window !== 'undefined' && window.innerWidth) || 1280;
    var h = (typeof window !== 'undefined' && window.innerHeight) || 800;
    return { x: side === 'left' ? 60 : w - 60, y: h - 40 };
  }

  // 抽牌：从抽牌堆逐个飞向手牌，由虚到实、由小到大
  function playDraw(f) {
    var cardEl = document.querySelector('.hand .card[data-index="' + f.index + '"]');
    if (!cardEl || !cardEl.cloneNode) return;
    var from = pileCenter('.pile-info.left', 'left');
    var to = centerOf(cardEl);
    var delay = (f.order || 0) * 90;
    if (cardEl.style) cardEl.style.opacity = '0';
    var ghost = cardEl.cloneNode(true);
    if (ghost.removeAttribute) {
      ghost.removeAttribute('id');
      ghost.removeAttribute('data-act');
      ghost.removeAttribute('data-index');
    }
    ghost.className = 'card draw-ghost';
    ghost.style.position = 'fixed';
    ghost.style.left = from.x + 'px';
    ghost.style.top = from.y + 'px';
    ghost.style.margin = '-97px 0 0 -69px';
    ghost.style.transform = 'scale(.3)';
    ghost.style.opacity = '0';
    ghost.style.transitionDelay = delay + 'ms';
    document.body.appendChild(ghost);
    raf(function () {
      ghost.style.transform = 'translate(' + (to.x - from.x) + 'px,' + (to.y - from.y) + 'px) scale(1)';
      ghost.style.opacity = '1';
    });
    setTimeout(function () {
      if (ghost.parentNode) ghost.parentNode.removeChild(ghost);
      if (cardEl.style) cardEl.style.opacity = '';
    }, delay + 460);
  }

  function burnEmbers() {
    var out = '';
    for (var i = 0; i < 9; i++) {
      var ang = (Math.PI * 2 * i) / 9 + Math.random() * 0.4;
      var dist = 38 + Math.random() * 54;
      out += '<i class="burn-ember" style="--dx:' + Math.round(Math.cos(ang) * dist) +
        'px;--dy:' + Math.round(Math.sin(ang) * dist - 28) + 'px;--d:' +
        Math.round(Math.random() * 160) + 'ms"></i>';
    }
    return out;
  }

  // 消耗牌：在打出位置燃烧、卷曲并散成火星
  function playExhaust(f) {
    var r = lastPlayedRect;
    var at = r
      ? { x: r.left + r.width / 2, y: r.top + r.height / 2 }
      : pileCenter('.pile-info.right', 'right');
    var el = document.createElement('div');
    el.className = 'card-burn';
    el.style.left = at.x + 'px';
    el.style.top = at.y + 'px';
    el.innerHTML = '<div class="burn-card">' + (f.art || '🃏') + '</div>' + burnEmbers();
    document.body.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 900);
  }

  // 出牌残影：克隆真实卡牌，从打出位置飞回右下角弃牌堆
  function flyCardToDiscard(cardEl, fromRect) {
    if (!fromRect) return;
    var to = pileCenter('.pile-info.right', 'right');
    var x = fromRect.left + fromRect.width / 2;
    var y = fromRect.top + fromRect.height / 2;
    var ghost = cardEl && cardEl.cloneNode ? cardEl.cloneNode(true) : document.createElement('div');
    if (ghost.removeAttribute) {
      ghost.removeAttribute('id');
      ghost.removeAttribute('data-act');
      ghost.removeAttribute('data-index');
    }
    ghost.className = 'card discard-card';
    ghost.style.position = 'fixed';
    ghost.style.left = x + 'px';
    ghost.style.top = y + 'px';
    ghost.style.margin = '-97px 0 0 -69px';
    ghost.style.transform = '';
    ghost.style.opacity = '';
    var dx = to.x - x;
    var dy = to.y - y;
    document.body.appendChild(ghost);
    // 用 Web Animations 直接传坐标，避免 CSS 变量在关键帧里解析失败导致卡牌停在原地
    if (ghost.animate) {
      ghost.animate([
        { transform: 'translate(0px, 0px) scale(1)', opacity: 1 },
        { transform: 'translate(' + (dx * .85) + 'px,' + (dy * .85) + 'px) scale(.5)', opacity: 1, offset: .8 },
        { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(.25) rotate(8deg)', opacity: 0 }
      ], { duration: 700, easing: 'cubic-bezier(.35,.05,.7,.5)', fill: 'forwards' });
    } else {
      ghost.style.transition = 'transform .54s ease-in, opacity .54s ease-in';
      raf(function () {
        ghost.style.transform = 'translate(' + dx + 'px,' + dy + 'px) scale(.2)';
        ghost.style.opacity = '0';
      });
    }
    setTimeout(function () { if (ghost.parentNode) ghost.parentNode.removeChild(ghost); }, 720);
    setTimeout(function () {
      var pile = document.querySelector('.pile-info.right');
      if (!pile || !pile.classList) return;
      pile.classList.remove('pile-pulse');
      void pile.offsetWidth;
      pile.classList.add('pile-pulse');
      setTimeout(function () { pile.classList.remove('pile-pulse'); }, 480);
    }, 600);
  }

  /* ---------------- 交互 ---------------- */
  function rerender() { UI.render(); }

  function onClick(ev) {
    // 拖拽结束后浏览器仍会补发一次 click，忽略它，避免刚归位的卡牌又被选中/打出
    if (suppressClick) {
      suppressClick = false;
      if (ev.preventDefault) ev.preventDefault();
      return;
    }
    var target = ev.target.closest ? ev.target.closest('[data-act]') : null;
    if (!target) return;
    var act = target.getAttribute('data-act');
    var idx = target.getAttribute('data-index');
    dispatch(act, idx, target);
  }

  function dispatch(act, idx, el) {
    switch (act) {
      case 'pickdiff': {
        var n = parseInt(idx, 10) || 0;
        if (n <= (STS.getUnlockedDifficulty ? STS.getUnlockedDifficulty() : 0)) {
          selectedDifficulty = n;
          rerender();
        }
        break;
      }
      case 'start': {
        var input = document.getElementById('seed-input');
        var seed = (input && input.value.trim()) || String(Date.now());
        STS.startRun(seed, selectedDifficulty);
        break;
      }
      case 'continue':
        STS.continueRun();
        break;
      case 'restart':
        STS.startRun(String(Date.now()), game.difficulty || 0);
        break;
      case 'node':
        if (game.enterNode(el.getAttribute('data-id'))) { UI.selectedIndex = -1; rerender(); }
        break;
      case 'card':
        tryPlay(parseInt(idx, 10), null);
        break;
      case 'enemy': {
        if (UI.selectedIndex >= 0) {
          tryPlay(UI.selectedIndex, parseInt(idx, 10));
        }
        break;
      }
      case 'audio':
        if (STS.Audio && STS.Audio.toggle) STS.Audio.toggle();
        rerender();
        break;
      case 'settings':
        if (!game.overlay && !game.pending && !game.relicView) {
          game.overlay = { type: 'settings' };
          rerender();
        }
        break;
      case 'closesettings':
        if (game.overlay && game.overlay.type === 'settings') {
          game.overlay = null;
          rerender();
        }
        break;
      case 'saveexit': {
        game.overlay = null;
        if (!STS.saveGame(game)) {
          game.overlay = { type: 'settings', error: '保存失败，请检查浏览器存储权限' };
          rerender();
          break;
        }
        game.screen = 'title';
        rerender();
        break;
      }
      case 'abandon':
        STS.abandonRun();
        break;
      case 'endturn':
        if (game.combat && !game.combat.over) {
          UI.selectedIndex = -1;
          game.endPlayerTurn();
          rerender();
        }
        break;
      case 'rewardcard':
        if (game.overlay && !game.overlay.taken) {
          game.takeRewardCard(el.getAttribute('data-index'));
          rerender();
        }
        break;
      case 'rewardrelic':
        if (game.overlay && game.overlay.relic && !game.overlay.relicTaken) {
          game.grantRelic(game.overlay.relic);
          game.overlay.relicTaken = true;
          rerender();
        }
        break;
      case 'closereward':
        game.closeReward();
        rerender();
        break;
      case 'restheal':
        game.restHeal();
        rerender();
        break;
      case 'restupgrade':
        game.restUpgrade();
        rerender();
        break;
      case 'opentreasure':
        game.openTreasure();
        rerender();
        break;
      case 'closetreasure':
        game.closeTreasure();
        rerender();
        break;
      case 'shopcard':
        if (game.shopBuyCard(parseInt(idx, 10))) rerender();
        break;
      case 'shoprelic':
        if (game.shopBuyRelic(parseInt(idx, 10))) rerender();
        break;
      case 'shopremove':
        if (game.shopRemoveCard()) rerender();
        break;
      case 'closeshop':
        game.closeShop();
        rerender();
        break;
      case 'eventoption':
        game.chooseEventOption(parseInt(idx, 10));
        rerender();
        break;
      case 'closeevent':
        game.closeEvent();
        rerender();
        break;
      case 'viewdeck':
        game.viewDeck();
        rerender();
        break;
      case 'relic':
        game.relicView = el.getAttribute('data-id');
        rerender();
        break;
      case 'closerelic':
        game.relicView = null;
        rerender();
        break;
      case 'pick': {
        var card = findCardByUid(el.getAttribute('data-uid'));
        if (card) game.choosePendingCard(card);
        rerender();
        break;
      }
      case 'closepending':
        game.closePending();
        rerender();
        break;
    }
  }

  function tryPlay(handIndex, targetIndex) {
    if (!game.combat || game.combat.over || game.combat.phase !== 'player') return;
    var card = game.combat.hand[handIndex];
    if (!card) return;
    if (!game.cardPlayable(card)) return;
    // 需要指定目标的牌：先选中，再点敌人
    if (card.target() === 'enemy' && (targetIndex === null || targetIndex === undefined)) {
      UI.selectedIndex = handIndex;
      rerender();
      return;
    }
    UI.selectedIndex = -1;
    // 记录出牌前的位置：消耗牌在此处烧毁，其余牌回弃牌堆
    var cardEl = document.querySelector('.card[data-index="' + handIndex + '"]');
    var fromRect = cardEl ? cardEl.getBoundingClientRect() : null;
    lastPlayedRect = fromRect;
    var exhausts = card.def.exhaust && !(card.upgraded && card.def.upExhaust === false);
    if (game.playCard(handIndex, targetIndex || 0)) {
      rerender();
      if (!exhausts) flyCardToDiscard(cardEl, fromRect);
    }
  }

  /* ---------------- 拖拽出牌 ---------------- */
  function onMouseDown(ev) {
    if (!game || !game.combat) return;
    var cardEl = ev.target.closest ? ev.target.closest('.card[data-act="card"]') : null;
    if (!cardEl) return;
    var index = parseInt(cardEl.getAttribute('data-index'), 10);
    var card = game.combat.hand[index];
    if (!card || !game.cardPlayable(card)) return;
    dragState = { index: index, el: cardEl, moved: false, ghost: null };
    cardEl.classList.add('dragging');
  }

  function onMouseMove(ev) {
    if (!dragState) return;
    dragState.moved = true;
    if (!dragState.ghost) {
      var ghost = dragState.el.cloneNode(true);
      ghost.id = 'drag-ghost';
      ghost.classList.remove('dragging');
      ghost.style.position = 'fixed';
      // 保留 -50% 居中偏移：让卡牌中心跟随鼠标，而不是左上角
      ghost.style.transform = 'translate(-50%, -50%) scale(1.02)';
      ghost.style.transformOrigin = 'center center';
      ghost.style.marginLeft = '0';
      ghost.style.zIndex = '999';
      document.body.appendChild(ghost);
      dragState.ghost = ghost;
    }
    dragState.ghost.style.left = ev.clientX + 'px';
    dragState.ghost.style.top = ev.clientY + 'px';
    highlight(ev.clientX, ev.clientY);
  }

  function removeDragGhost(ghost) {
    if (ghost && ghost.parentNode) ghost.parentNode.removeChild(ghost);
  }

  // 拖拽后浏览器补发的 click 只需忽略一次；若该 click 未派发（如在窗口外松手），自动复位标志
  function suppressNextClick() {
    suppressClick = true;
    setTimeout(function () { suppressClick = false; }, 80);
  }

  // 拖拽取消 / 未出牌：让残影从鼠标位置平滑飞回手牌中原来的位置
  function returnCardHome(d) {
    var ghost = d.ghost;
    if (!ghost || !ghost.parentNode) {
      if (d.el && d.el.classList) d.el.classList.remove('dragging');
      return;
    }
    var home = null;
    if (d.el && d.el.getBoundingClientRect) {
      var r = d.el.getBoundingClientRect();
      home = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    if (!home) {
      removeDragGhost(ghost);
      if (d.el && d.el.classList) d.el.classList.remove('dragging');
      return;
    }
    ghost.classList.add('returning');
    raf(function () {
      ghost.style.left = home.x + 'px';
      ghost.style.top = home.y + 'px';
      ghost.style.transform = 'translate(-50%, -50%) scale(1)';
      ghost.style.opacity = '0';
    });
    setTimeout(function () {
      removeDragGhost(ghost);
      if (d.el && d.el.classList) d.el.classList.remove('dragging');
    }, 260);
  }

  function onMouseUp(ev) {
    if (!dragState) return;
    var d = dragState;
    dragState = null;
    clearHighlight();
    if (!d.moved) { // 视为点击，交给正常的 click 流程
      removeDragGhost(d.ghost);
      if (d.el && d.el.classList) d.el.classList.remove('dragging');
      return;
    }
    suppressNextClick(); // 抑制拖拽后补发的 click
    var handEl = document.querySelector('.hand-area');
    if (!handEl) { returnCardHome(d); return; }
    var rect = handEl.getBoundingClientRect();
    if (ev.clientY > rect.top + 30) { returnCardHome(d); return; } // 未拖出到战场，归位
    var targetIndex = 0;
    var enemyEl = document.elementFromPoint(ev.clientX, ev.clientY);
    if (enemyEl && enemyEl.closest) {
      var eEl = enemyEl.closest('.enemy');
      if (eEl && eEl.getAttribute('data-index') !== null) targetIndex = parseInt(eEl.getAttribute('data-index'), 10) || 0;
    }
    UI.selectedIndex = -1;
    if (game.combat && !game.combat.over && game.combat.phase === 'player') {
      var played = game.playCard(d.index, targetIndex);
      if (played) {
        // 出牌成功：残影直接消失，界面随即重绘
        removeDragGhost(d.ghost);
        if (d.el && d.el.classList) d.el.classList.remove('dragging');
        rerender();
        return;
      }
    }
    // 出牌失败（能量不足等）也回到原位
    returnCardHome(d);
  }

  // 拖拽过程中鼠标离开页面或窗口失焦：强制归位，避免残影与半透明卡牌残留
  function onDragCancel() {
    if (!dragState) return;
    var d = dragState;
    dragState = null;
    clearHighlight();
    suppressNextClick();
    returnCardHome(d);
  }

  function highlight(x, y) {
    clearHighlight();
    var el = document.elementFromPoint(x, y);
    if (!el || !el.closest) return;
    var eEl = el.closest('.enemy');
    if (eEl) eEl.classList.add('target-hover');
  }

  function clearHighlight() {
    var list = document.querySelectorAll('.enemy.target-hover');
    for (var i = 0; i < list.length; i++) list[i].classList.remove('target-hover');
  }

  /* ---------------- 键盘 ---------------- */
  function onKeyDown(ev) {
    if (!game || game.screen === 'title') return;
    if (ev.key === 'Escape') {
      if (game.pending) { game.closePending(); rerender(); }
      else if (game.overlay && game.overlay.type === 'settings') {
        game.overlay = null;
        rerender();
      }
      return;
    }
    if (game.screen === 'combat' && game.combat && !game.combat.over && game.combat.phase === 'player') {
      if (ev.code === 'Space' || ev.key === 'Enter') {
        ev.preventDefault();
        UI.selectedIndex = -1;
        game.endPlayerTurn();
        rerender();
        return;
      }
      if (/^[1-9]$/.test(ev.key)) {
        var i = parseInt(ev.key, 10) - 1;
        if (i < game.combat.hand.length) tryPlay(i, null);
      }
    }
  }

  STS.UI = UI;

})(typeof window !== 'undefined' ? window : globalThis);
