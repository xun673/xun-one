/* 质量门禁：一条命令串联边界检查 + 三套测试，任一失败则整体非 0 退出 */
'use strict';
const path = require('path');
const { spawnSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const steps = [
  ['边界检查', 'scripts/check-boundary.js'],
  ['界面渲染', 'test/render.js'],
  ['冒烟测试', 'test/smoke.js'],
  ['契约测试', 'test/contract.js']
];
let failed = 0;
steps.forEach(([name, rel]) => {
  const r = spawnSync(process.execPath, [path.join(ROOT, rel)], { cwd: ROOT, encoding: 'utf8' });
  const out = (r.stdout || '') + (r.stderr || '');
  if (r.status !== 0) {
    failed++;
    console.log('[FAIL] ' + name + '（退出码 ' + r.status + '）');
    out.split('\n').filter(l => /BLOCK|FAIL|违反|未通过|缺失|错误/.test(l))
      .slice(0, 6).forEach(l => console.log('       ' + l.trim()));
  } else {
    console.log('[OK] ' + name);
  }
});
if (failed) {
  console.log('质量门禁：未通过（' + failed + ' 项）');
  process.exit(1);
}
console.log('质量门禁：全部通过');
