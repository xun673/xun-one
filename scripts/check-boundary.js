/* 边界检查：校验 R2/R3 规则，违反即非 0 退出并打印原因 */
'use strict';
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..');
let bad = 0;
function fail(msg) { console.log('  BLOCK ' + msg); bad++; }

function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }

// R2.1 颚虫 chomp.damage 恒为 11
const data = read('js/data.js');
if (!/chomp:\s*\{\s*name:\s*'啃咬',\s*intent:\s*'attack',\s*damage:\s*11\s*\}/.test(data)) {
  fail('R2.1 颚虫 chomp.damage 必须为 11（不得改动基准数值）');
}
// R2.2 存档键与白名单存在
const eng = read('js/engine.js');
if (eng.indexOf('ashen-spire-save-v1') < 0) fail('R2.2 存档键 ashen-spire-save-v1 缺失或被改名');
if (eng.indexOf('SAVE_FIELDS') < 0) fail('R2.2 SAVE_FIELDS 白名单缺失');
// R2.3 三套测试文件存在（防删除）
['test/render.js', 'test/smoke.js', 'test/contract.js'].forEach(f => {
  if (!fs.existsSync(path.join(ROOT, f))) fail('R2.3 测试文件缺失：' + f);
});
// R3 令牌/口令/外链扫描（只扫源码与约定文档，不扫报告正文）
const scan = ['js/engine.js', 'js/main.js', 'js/map.js', 'js/ui.js', 'js/data.js',
  'js/util.js', 'js/audio.js', 'index.html', 'css/style.css', 'tools/map_probe.js',
  'docs/api.md', 'docs/tools.md', 'CONTEXT.md', 'README.md', 'AGENTS.md'];
const patterns = [
  [/sk-[A-Za-z0-9]{12,}/, '疑似 API 令牌'],
  [/ghp_[A-Za-z0-9]{12,}/, '疑似 GitHub 令牌'],
  [/https?:\/\/(github\.com|pan\.baidu\.com|drive\.google\.com)/i, '仓库/网盘外链'],
  [/password\s*[:=]\s*['"][^'"]+['"]/i, '硬编码口令']
];
scan.forEach(f => {
  const p = path.join(ROOT, f);
  if (!fs.existsSync(p)) return;
  const txt = fs.readFileSync(p, 'utf8');
  patterns.forEach(([re, label]) => { if (re.test(txt)) fail('R3 ' + f + ' 含' + label); });
});
// R3 无第三方依赖：package.json 不应声明 dependencies（本项目零依赖）
const pj = path.join(ROOT, 'package.json');
if (fs.existsSync(pj)) {
  const j = JSON.parse(fs.readFileSync(pj, 'utf8'));
  if (j.dependencies && Object.keys(j.dependencies).length) fail('R3 出现第三方依赖，违反零依赖禁令');
}
if (bad) {
  console.log('边界检查：未通过（' + bad + ' 项违反）');
  process.exit(1);
}
console.log('边界检查：通过（R2 常量/测试齐全，R3 无敏感信息与第三方依赖）');
