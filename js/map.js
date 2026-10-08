/* ===== 地图生成 ===== */
(function (root) {
  'use strict';
  var STS = (root.STS = root.STS || {});
  var util = STS.util;

  var NODE_ICONS = {
    monster: '⚔️', elite: '💀', boss: '👑', rest: '🔥', treasure: '🎁', shop: '🏪', event: '❓'
  };
  var NODE_NAMES = {
    monster: '普通战斗', elite: '精英', boss: '首领', rest: '休息点', treasure: '宝箱', shop: '商店', event: '未知事件'
  };

  var ROW_COUNT = 13;
  var ROW_HEIGHT = 96;
  var MAP_WIDTH = 900;

  function typeForRow(rng, row) {
    if (row === 0) return 'monster';
    if (row === ROW_COUNT - 1) return 'boss';
    if (row === ROW_COUNT - 2) return 'rest';
    var opts = [
      { v: 'monster', weight: 50 },
      { v: 'event', weight: 16 },
      { v: 'shop', weight: row >= 3 ? 8 : 0 },
      { v: 'elite', weight: row >= 3 ? 15 : 0 },
      { v: 'rest', weight: row >= 4 ? 10 : 0 },
      { v: 'treasure', weight: row >= 5 ? 6 : 0 }
    ].filter(function (o) { return o.weight > 0; });
    return util.weighted(rng, opts).v;
  }

  STS.buildMap = function (act, rng) {
    var rows = [], nodes = {}, edges = {}, idc = 0;
    var r, i;

    for (r = 0; r < ROW_COUNT; r++) {
      var count;
      if (r === ROW_COUNT - 1) count = 1;
      else if (r === 0) count = util.randInt(rng, 2, 3);
      else count = util.randInt(rng, 2, 4);
      var rowNodes = [];
      for (i = 0; i < count; i++) {
        var id = 'n' + (idc++);
        var node = {
          id: id, row: r, col: i, type: typeForRow(rng, r), x: 0, y: 0,
          visited: false, icon: '', encounter: null
        };
        nodes[id] = node;
        rowNodes.push(node);
      }
      rows.push(rowNodes);
    }

    // 保证每种特殊节点至少出现一次
    ensureType(rng, rows, 'shop', function (row) { return row >= 3 && row < ROW_COUNT - 2; });
    ensureType(rng, rows, 'treasure', function (row) { return row >= 4 && row < ROW_COUNT - 2; });
    ensureType(rng, rows, 'event', function (row) { return row >= 1 && row < ROW_COUNT - 2; });
    ensureType(rng, rows, 'elite', function (row) { return row >= 3 && row < ROW_COUNT - 1; });

    // 计算坐标
    for (r = 0; r < ROW_COUNT; r++) {
      var list = rows[r];
      var span = MAP_WIDTH - 160;
      for (i = 0; i < list.length; i++) {
        var n = list[i];
        var t = list.length === 1 ? 0.5 : i / (list.length - 1);
        n.x = 80 + Math.round(span * t);
        // 百分比坐标：保证容器变窄时节点仍在可见范围内
        n.xPct = Math.round(n.x / MAP_WIDTH * 10000) / 100;
        n.y = 60 + r * ROW_HEIGHT;
        n.icon = NODE_ICONS[n.type];
        n.name = NODE_NAMES[n.type];
        n.encounter = pickEncounter(rng, act, n.type);
        if (n.type === 'rest' || n.type === 'shop' || n.type === 'treasure' || n.type === 'event') n.encounter = null;
      }
    }

    // 连接
    for (r = 0; r < ROW_COUNT - 1; r++) {
      var cur = rows[r], nxt = rows[r + 1];
      for (i = 0; i < cur.length; i++) {
        edges[cur[i].id] = edges[cur[i].id] || [];
        var target = Math.round(i * (nxt.length - 1) / Math.max(1, cur.length - 1));
        addUnique(edges[cur[i].id], nxt[target].id);
        // 偶尔额外开一条岔路
        if (util.chance(rng, 0.3)) {
          var dir = util.chance(rng, 0.5) ? 1 : -1;
          var t2 = target + dir;
          if (t2 >= 0 && t2 < nxt.length) addUnique(edges[cur[i].id], nxt[t2].id);
        }
      }
      // 保证下一层每个节点都有入口
      for (var j = 0; j < nxt.length; j++) {
        var toId = nxt[j].id;
        var hasIncoming = cur.some(function (cn) { return edges[cn.id] && edges[cn.id].indexOf(toId) >= 0; });
        if (!hasIncoming) {
          var nearest = cur.reduce(function (best, cn) {
            var d = Math.abs(cn.x - nxt[j].x);
            return (!best || d < best.d) ? { n: cn, d: d } : best;
          }, null);
          edges[nearest.n.id] = edges[nearest.n.id] || [];
          addUnique(edges[nearest.n.id], toId);
        }
      }
    }

    return {
      rows: rows, nodes: nodes, edges: edges,
      rowCount: ROW_COUNT, width: MAP_WIDTH, height: 60 + ROW_COUNT * ROW_HEIGHT
    };
  };

  function addUnique(arr, id) { if (arr.indexOf(id) < 0) arr.push(id); }

  function ensureType(rng, rows, type, rowFilter) {
    var found = false, r, i;
    for (r = 0; r < rows.length; r++) {
      for (i = 0; i < rows[r].length; i++) if (rows[r][i].type === type) found = true;
      if (found) break;
    }
    if (found) return;
    var candidates = [];
    for (r = 0; r < rows.length; r++) {
      if (!rowFilter(r)) continue;
      for (i = 0; i < rows[r].length; i++) {
        if (rows[r][i].type === 'monster') candidates.push(rows[r][i]);
      }
    }
    if (!candidates.length) return;
    var node = util.pick(rng, candidates);
    node.type = type;
  }

  function pickEncounter(rng, act, type) {
    var set = STS.ENCOUNTERS[act];
    if (!set) return [];
    if (type === 'boss') return set.boss[0];
    if (type === 'elite') return util.pick(rng, set.elite);
    return util.pick(rng, set.monster);
  }

  STS.NODE_NAMES = NODE_NAMES;

  if (typeof module !== 'undefined' && module.exports) module.exports = STS;
})(typeof window !== 'undefined' ? window : globalThis);
