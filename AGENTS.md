# 项目规则（harness，对人与助手同时生效）

> 规则初稿由助手生成，本人按本项目踩过的坑做了修改（见每条"来源"）。规则须由检查脚本把关，不能只靠自觉遵守。

## R1 允许改动的目录/模块
允许改：`js/`（引擎、地图、UI、入口）、`css/`、`docs/`、`test/`、`tools/`、`index.html`、`README.md`、`CONTEXT.md`。
- 把关：无专门脚本按目录白名单拦截（如实说明：目前靠提交前人工核对改动范围；`scripts/check-boundary.js` 只检查关键常量与测试文件，不检查目录白名单）。本条属"自觉遵守"。

## R2 禁止改动的地方（来自踩过的坑）
1. 第一幕颚虫 `chomp.damage` 必须恒为 11。
   - 把关：`scripts/check-boundary.js` 正则校验 `data.js`；来源＝第 5 次冒烟红灯（改成 12 导致意图断言与格挡断言失败）。
2. 存档键 `ashen-spire-save-v1`、`SAVE_FIELDS` 白名单不得改名或删项。
   - 把关：`scripts/check-boundary.js` 校验键字符串存在；来源＝第 3 次接口约定冻结。
3. 不得删除测试、放松断言、吞异常。
   - 把关：`scripts/check-boundary.js` 检查三套测试文件存在；断言内容是否放松靠人工核对（自觉遵守）。

## R3 密钥与依赖禁令
- 禁止在源码、文档、调用记录中写入密钥、令牌、口令、仓库/网盘/录屏链接；调用记录只写参数摘要。
- 禁止新增第三方依赖（本项目零依赖；工具只用 Node 内置 `fs/path/vm/child_process`）。
- 把关：`scripts/check-boundary.js` 扫描上述文件中的令牌/链接模式；不接来源不明的远程服务。

## R4 一次改动怎样算通过
- 一条命令 `node scripts/gate.js` 全绿：边界检查 + `test/render.js` + `test/smoke.js` + `test/contract.js`。
- 把关：`scripts/gate.js` 串联四步，任一步非 0 即整体非 0 退出并打印原因；同一脚本挂到提交前钩子 `scripts/pre-commit`（安装方法见 README）。

## 钩子
- `scripts/pre-commit` 调用 `scripts/gate.js`；违反规则时 gate 非 0 退出，钩子随之拒绝提交并打印原因。
