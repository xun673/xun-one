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

  // lane 0/1/2 映射到某行的首/中/末列，供三条主路线使用
  function laneCol(rowLen, lane) {
    if (rowLen <= 1) return 0;
    return Math.round(lane * (rowLen - 1) / 2);
  }

  function typeForRow(rng, row) {
    if (row === 0) return 'monster';
    if (row === ROW_COUNT - 1) return 'boss';
    if (row === ROW_COUNT - 2) return 'rest';
    var opts = [
      { v: 'monster', weight: 50 },
      { v: 'event', weight: 30 },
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
      else if (r === 0) count = 3;                 // 起点固定 3 个，对应 3 条主路线
      else count = util.randInt(rng, 3, 4);         // 中间行至少 3 个，保证三条主干各有一个节点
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

    // 路线约束：特殊节点按三条主路线(lane)分散放置，每条主路各遇到
    // 1 个宝箱、1 个精英、1 个道中休息、1 个商店，且同类在不同行不同列；
    // 精英/休息/商店在各自主路上不连续，休息不与 Boss 前火堆相邻。
    planRouteNodes(rng, rows);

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

    // 连接：三条主路线逐行贯通至 Boss；所有分支只连接相邻列(相邻路线)
    for (r = 0; r < ROW_COUNT - 1; r++) {
      var cur = rows[r], nxt = rows[r + 1];
      for (i = 0; i < cur.length; i++) {
        edges[cur[i].id] = edges[cur[i].id] || [];
        // 基础边：连到同列；下一行更短时取最右列，保证列差<=1
        var target = Math.min(i, nxt.length - 1);
        addUnique(edges[cur[i].id], nxt[target].id);
        // 分支仅连到相邻列(i±1，clamp 到边界)，不跨列跳接
        [-1, 1].forEach(function (dir) {
          var t2 = i + dir;
          if (t2 >= 0 && t2 < nxt.length && util.chance(rng, 0.5)) {
            addUnique(edges[cur[i].id], nxt[t2].id);
          }
        });
      }
      // 三条主路线：各 lane 在相邻两行取代表节点并连边，使左/中/右三条主干都贯通到 Boss
      [0, 1, 2].forEach(function (lane) {
        if (cur.length < 3 || nxt.length < 3) return;
        var from = cur[laneCol(cur.length, lane)];
        var to = nxt[laneCol(nxt.length, lane)];
        edges[from.id] = edges[from.id] || [];
        addUnique(edges[from.id], to.id);
      });
      // 保证下一行每个节点都有入口：只从相邻列(±1)的上一行节点连入
      for (var j = 0; j < nxt.length; j++) {
        var toId = nxt[j].id;
        var hasIncoming = cur.some(function (cn) { return edges[cn.id] && edges[cn.id].indexOf(toId) >= 0; });
        if (!hasIncoming) {
          var mappedCol = Math.round(j * (cur.length - 1) / Math.max(1, nxt.length - 1));
          var cands = [mappedCol - 1, mappedCol, mappedCol + 1].filter(function (c) { return c >= 0 && c < cur.length; });
          var src = cur[cands.reduce(function (best, c) {
            return (best < 0 || Math.abs(c - mappedCol) < Math.abs(best - mappedCol)) ? c : best;
          }, -1)];
          if (!src) src = cur.reduce(function (best, cn) {
            var d = Math.abs(cn.x - nxt[j].x);
            return (!best || d < best.d) ? { n: cn, d: d } : best;
          }, null).n;
          edges[src.id] = edges[src.id] || [];
          addUnique(edges[src.id], toId);
        }
      }
    }

    // 连续两个小怪后，第二个小怪的后继中至少一个为休息点/商店/事件（有分支只需一条满足）
    enforceAfterDoubleMonster(rng, act, rows, nodes, edges);

    return {
      rows: rows, nodes: nodes, edges: edges,
      rowCount: ROW_COUNT, width: MAP_WIDTH, height: 60 + ROW_COUNT * ROW_HEIGHT
    };
  };

  function addUnique(arr, id) { if (arr.indexOf(id) < 0) arr.push(id); }

  // 连续两个小怪后，第二个小怪的后继中至少一个为休息点/商店/事件。
  // 有分支(多个后继)时只需其中一条满足。
  // 修复只把 monster 改为 event(无连续性/计数约束)，不减少任何主路上的宝箱/精英/休息/商店：
  //   优先改第二个小怪的 monster 后继；若后继都是主路列的特殊节点，
  //   则退而把第二个小怪本身改成 event。
  function enforceAfterDoubleMonster(rng, act, rows, nodes, edges) {
    var GOOD = { rest: 1, shop: 1, event: 1 };

    function setType(n, type) {
      n.type = type;
      n.icon = NODE_ICONS[type];
      n.name = NODE_NAMES[type];
      n.encounter = (type === 'rest' || type === 'shop' || type === 'treasure' || type === 'event')
        ? null : pickEncounter(rng, act, type);
    }

    function onLane(n) {
      var len = rows[n.row].length;
      return [0, 1, 2].some(function (lane) { return laneCol(len, lane) === n.col; });
    }

    Object.keys(edges).forEach(function (aId) {
      var a = nodes[aId];
      (edges[aId] || []).forEach(function (bId) {
        var b = nodes[bId];
        if (a.type !== 'monster' || b.type !== 'monster') return;
        var succs = (edges[bId] || []).map(function (id) { return nodes[id]; });
        if (succs.some(function (n) { return GOOD[n.type]; })) return;
        // 优先改一个可安全改动的后继：monster，或非主路列的特殊节点
        var safe = succs.filter(function (n) {
          return n.type === 'monster' || (n.type !== 'boss' && !onLane(n));
        });
        if (safe.length) setType(safe[0], 'event');
        else setType(b, 'event');
      });
    });
  }

  // 分散布局：每条主路线(lane 0/1/2)各放置一个宝箱/精英/休息/商店节点，
  // 分布在不同行、不同列；同 lane 同类不重复，不同 lane 天然不同列，
  // 从而"同类节点尽量不同列出现"，且每条主路仍各遇到一个。
  function planRouteNodes(rng, rows) {
    var lo = 3, hi = ROW_COUNT - 3; // 可用行 3..10
    var r, i, n;

    // 清除道中(row 1..10)零散的特殊节点，稍后按 lane 分散重新放置；Boss 前火堆行不动
    for (r = 1; r <= hi; r++) {
      for (i = 0; i < rows[r].length; i++) {
        n = rows[r][i];
        if (n.type === 'treasure' || n.type === 'elite' || n.type === 'shop' || n.type === 'rest') {
          n.type = 'monster';
        }
      }
    }

    // 每个 lane 维护自己的候选行(战斗行/event 行均可覆盖)，四类节点各占不同行
    var laneRows = { 0: [], 1: [], 2: [] };
    for (r = lo; r <= hi; r++) {
      [0, 1, 2].forEach(function (lane) {
        var col = laneCol(rows[r].length, lane);
        var node = rows[r][col];
        if (node && (node.type === 'monster' || node.type === 'event')) laneRows[lane].push(r);
      });
    }
    Object.keys(laneRows).forEach(function (lane) {
      laneRows[lane].sort(function (a, b) { return a - b; });
    });

    function freeAt(lane, row) {
      var col = laneCol(rows[row].length, lane);
      var node = rows[row][col];
      return node && (node.type === 'monster' || node.type === 'event');
    }

    // 在 lane 上选一行放置 type：skipRows 需避开(同类不连续)，extraOk 额外限制
    function pick(lane, skipRows, extraOk) {
      var arr = laneRows[lane];
      for (var k = 0; k < arr.length; k++) {
        var row = arr[k];
        if (skipRows.indexOf(row) >= 0 || !extraOk(row)) continue;
        if (!freeAt(lane, row)) continue;
        return row;
      }
      return -1;
    }

    var placed = { treasure: {}, elite: {}, rest: {}, shop: {} }; // lane -> row
    var okAny = function () { return true; };
    var okRest = function (row) { return row <= ROW_COUNT - 4; }; // 不与 Boss 前火堆(row 11)相邻

    [0, 1, 2].forEach(function (lane) {
      // 精英优先（后面休息点尽量贴着它）
      var eRow = pick(lane, [], okAny);
      if (eRow >= 0) {
        rows[eRow][laneCol(rows[eRow].length, lane)].type = 'elite';
        placed.elite[lane] = eRow;
      }

      // 休息点：优先选精英相邻行（提高"精英前后有休息点"概率），否则任意合法行
      var restRow = -1;
      if (eRow >= 0 && rng() < 0.75) {
        restRow = pick(lane, [eRow], function (row) {
          return okRest(row) && Math.abs(row - eRow) === 1;
        });
      }
      if (restRow < 0) restRow = pick(lane, [eRow], okRest);
      if (restRow >= 0) {
        rows[restRow][laneCol(rows[restRow].length, lane)].type = 'rest';
        placed.rest[lane] = restRow;
      }

      // 宝箱与商店：避开已用行
      var used = [];
      if (eRow >= 0) used.push(eRow);
      if (restRow >= 0) used.push(restRow);
      var tRow = pick(lane, used, okAny);
      if (tRow >= 0) {
        rows[tRow][laneCol(rows[tRow].length, lane)].type = 'treasure';
        placed.treasure[lane] = tRow;
        used.push(tRow);
      }
      var sRow = pick(lane, used, okAny);
      if (sRow >= 0) {
        rows[sRow][laneCol(rows[sRow].length, lane)].type = 'shop';
        placed.shop[lane] = sRow;
      }
    });

    // 兜底：每种类型至少存在一个节点；若被覆盖则补到某条 lane 的空位
    ['elite', 'rest', 'treasure', 'shop', 'event'].forEach(function (type) {
      for (var a = 0; a < rows.length; a++) {
        for (var b = 0; b < rows[a].length; b++) if (rows[a][b].type === type) return;
      }
      for (var lane = 0; lane < 3; lane++) {
        for (var rr = lo; rr <= hi; rr++) {
          var col = laneCol(rows[rr].length, lane);
          if (rows[rr][col] && rows[rr][col].type === 'monster') { rows[rr][col].type = type; return; }
        }
      }
    });
  }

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
