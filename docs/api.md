# 接口与数据约定（v1，第 3 次报告冻结）

本文件记录主路径上最关键一步「存档 / 读档」的接口约定。经约定后实现按此文件落地，改动须经复核。

## 核心接口：存档与读档

### 请求

- 调用方式：浏览器内函数调用，全局对象 `STS`（`window.STS`）。
- 存：`STS.saveGame(g)`，`g` 为 `STS.createGame(seed)` 经 `newRun(level)` 后的游戏对象；无显式参数对象，存储位置固定为浏览器 `localStorage`，键 `ashen-spire-save-v1`。
- 读：`STS.loadGame()`，无参数，从同一键恢复。
- 前置：运行环境需提供 `localStorage`（浏览器满足；Node 测试用等价对象桩注入）。

### 成功

- `STS.saveGame(g)`：写入成功返回布尔 `true`。
- `STS.loadGame()`：解析成功返回游戏对象 `g`，其主路径关键字段示例：

```json
{
  "seed": "demo-2026",
  "act": 1,
  "difficulty": 0,
  "player": { "hp": 80, "maxHp": 80, "gold": 60, "deck": ["__c..."], "relics": [] },
  "screen": "map",
  "currentNodeId": null,
  "victory": false
}
```

说明：卡牌序列化为带 `__c` 标记的对象，敌人带 `__e` 标记，读档时按 `id` 重挂 `data.js` 的定义；字段白名单 `SAVE_FIELDS` 保存在 `js/engine.js`。

### 失败

- `STS.loadGame()` 找不到存档（键不存在）或 JSON 解析失败：返回 `null`。页面层 `continueRun()` 收到 `null` 会清档并停在标题页，用户看到的提示为标题页不进入游戏（无独立报错文本）。
- `STS.saveGame(g)` 写入失败（存储不可用 / 超配额 / 隐私模式禁用）：返回 `false`。页面层「保存并退出」据此在设置层显示提示「保存失败，请检查浏览器存储权限」，不切换到标题页、不丢当前现场。
- 违规数据（非主路径允许的节点跳转）：`g.enterNode(nodeId)` 传入当前不可达节点返回 `false`，页面不响应、状态不变。
- 难度参数越界：`setUnlockedDifficulty(n)` 把 `n` 夹紧到 `0..难度档数-1`（当前 5），`getUnlockedDifficulty()` 越界读也夹到合法区间。

## 数据停放

- 主存档：`localStorage['ashen-spire-save-v1']`，同一浏览器本机续局；结束一局或放弃本局时清除。
- 难度解锁：`localStorage['ashen-spire-unlocks-v1']`，独立于存档，清档不清除。
- 静态定义（卡牌/敌人/遗物/事件）：`js/data.js`，随源码交付，程序重启后始终在。
- 示例数据无真实姓名、学号、手机号；无口令、无密钥、无后端数据库。
