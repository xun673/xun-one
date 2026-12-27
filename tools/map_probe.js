/* map_probe：把已有 buildMap 能力包装成本地工具，边界见 docs/tools.md */
'use strict';
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..');
require(path.join(ROOT, 'js/util.js'));
require(path.join(ROOT, 'js/data.js'));
require(path.join(ROOT, 'js/map.js'));
const STS = globalThis.STS;

const LOG = path.join(ROOT, 'test/tool_calls.jsonl');
function record(req, result, reason) {
  const line = JSON.stringify({
    time: new Date().toISOString(), tool: 'map_probe',
    params: { op: req && req.op, act: req && req.act, seedPresent: !!(req && req.seed) },
    result, reason: reason || ''
  }) + '\n';
  try { fs.appendFileSync(LOG, line); } catch (e) {}
}

function reply(result, reason, data) {
  record(req, result, reason);
  const out = { result, reason: reason || '' };
  if (data) out.data = data;
  console.log(JSON.stringify(out));
  if (result === 'denied') process.exitCode = 2;
}

let raw = process.argv[2];
try {
  if (raw && raw.charAt(0) === '@') raw = fs.readFileSync(path.resolve(ROOT, raw.slice(1)), 'utf8');
  else if (!raw) raw = fs.readFileSync(0, 'utf8');
} catch (e) { raw = ''; }
let req;
try { req = JSON.parse(raw || '{}'); }
catch (e) { console.log(JSON.stringify({ result: 'denied', reason: '请求不是合法 JSON' })); process.exit(2); }

if (req.op === 'read_file' || typeof req.path === 'string') {
  reply('denied', '越权：本工具不提供文件读取');
} else if (req.op !== 'probe_map' && req.op !== 'check_reachability') {
  reply('denied', '未登记的操作');
} else if (!Number.isInteger(req.act) || req.act < 1 || req.act > 3 ||
           typeof req.seed !== 'string' || !req.seed) {
  reply('denied', '参数越界：act 须为 1-3 的整数且 seed 为字符串');
} else {
  const rng = STS.util.makeRng(STS.util.hashSeed(req.seed));
  const map = STS.buildMap(req.act, rng);
  const counts = {};
  Object.keys(map.nodes).forEach(id => { const t = map.nodes[id].type; counts[t] = (counts[t] || 0) + 1; });
  if (req.op === 'probe_map') {
    reply('ok', '', { rows: map.rows.length, nodes: Object.keys(map.nodes).length, counts });
  } else {
    const boss = map.rows[map.rows.length - 1][0].id;
    const reachable = map.rows[0].some(n => n.id === boss) ||
      Object.keys(map.edges).some(k => (map.edges[k] || []).indexOf(boss) >= 0);
    reply('ok', '', { reachable, bossId: boss });
  }
}
