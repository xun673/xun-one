# 工具边界约定（v1）

本组登记的本地工具只有一个：`map_probe`（地图探针），封装已有的 `buildMap` 能力，仅供本仓库离线使用，不接入任何远程服务。

## 允许的操作

1. `probe_map`：`act` 为 1–3 的整数，`seed` 为字符串；生成地图并返回行数、节点数、各类型数量。
2. `check_reachability`：`act` 为 1–3 的整数，`seed` 为字符串；校验起点可达 Boss，返回布尔与路径节点数。

## 拒绝的操作

1. 任何文件/环境读取（如 `read_file`、读取 `.env`、访问项目外路径）：一律拒绝，提示「越权：本工具不提供文件读取」。
2. 参数越界：`act` 不在 1–3、或 `seed` 缺失/非字符串：拒绝，提示「参数越界：act 须为 1–3 的整数且 seed 为字符串」。
3. 未知操作名：拒绝，提示「未登记的操作」。

调用形式：`node tools/map_probe.js @请求文件.json`（把 JSON 写入文件，由工具读取，避开 shell 对引号的解析；也支持 stdin 与直接参数）。每次调用（含被拒绝者）追加一条记录到 `test/tool_calls.jsonl`，字段：`time`、`tool`、`params`、`result`、`reason`。
