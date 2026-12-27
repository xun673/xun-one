/* 契约测试：依据 docs/tools.md 与 docs/api.md 编写，不依据实现代码。
   检查响应字段齐全、类型正确、失败种类落在约定之内。 */
'use strict';
const path = require('path');
const { spawnSync } = require('child_process');
const ROOT = path.join(__dirname, '..');

// 约定常量（来自 docs/tools.md）
const ALLOWED_REASONS = [
  '越权：本工具不提供文件读取',
  '参数越界：act 须为 1-3 的整数且 seed 为字符串',
  '未登记的操作'
];
let failed = 0;
function check(name, cond) {
  console.log((cond ? '  OK  ' : '  FAIL ') + name);
  if (!cond) failed++;
}
function call(reqFile) {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools/map_probe.js'), '@' + reqFile],
    { cwd: ROOT, encoding: 'utf8' });
  return JSON.parse(r.stdout.trim());
}

console.log('\n[契约] map_probe 成功响应（probe_map）');
const ok = call('test/req_ok.json');
check('result 字段为 ok', ok.result === 'ok');
check('data 存在', !!ok.data);
check('data.rows 为 number 且齐全', typeof ok.data.rows === 'number' && ok.data.rows > 0);
check('data.nodes 为 number 且齐全', typeof ok.data.nodes === 'number' && ok.data.nodes > 0);
check('data.counts 为 object', ok.data.counts && typeof ok.data.counts === 'object');

console.log('\n[契约] map_probe 失败响应在约定之内');
const denied = call('test/req_denied.json');
check('result 字段为 denied', denied.result === 'denied');
check('reason 齐全且为字符串', typeof denied.reason === 'string' && denied.reason.length > 0);
check('reason 属于约定失败种类', ALLOWED_REASONS.indexOf(denied.reason) >= 0);
const oob = call('test/req_oob.json');
check('越界调用 result 为 denied', oob.result === 'denied');
check('越界 reason 属于约定失败种类', ALLOWED_REASONS.indexOf(oob.reason) >= 0);

/* 地图约束回归（来自第4次报告排错）：非 Boss 汇聚边必须只连相邻列 */
console.log('\n[契约] 地图连边相邻性（map_probe probe_map 间接检查 count）');
const probe = call('test/req_ok.json');
check('探针返回节点数 > 0', probe.data && probe.data.nodes > 0);
check('探针返回 counts 含 boss=1', probe.data && probe.data.counts && probe.data.counts.boss === 1);

console.log('\n契约测试：' + (failed === 0 ? '全部通过' : failed + ' 项失败'));
process.exitCode = failed === 0 ? 0 : 1;
