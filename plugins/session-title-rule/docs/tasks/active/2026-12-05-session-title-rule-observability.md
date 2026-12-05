# session-title-rule 命名失败可观测与容错

对应 GitHub issue [donghuz1/dsh_plugin#1](https://github.com/donghuz1/dsh_plugin/issues/1)：部分主会话的 `session/title` 落在 `source.kind = fallback`，且失败原因完全不可见（约 9%）。

## 目标

1. 任意 provider 失败都能在落盘记录里看到会话 id、路由、失败类别与原因；
2. 降低自动命名的失败率（输出截断 / 输出不合规 / 传输抖动）。

## 方案

- **尝试记录**：每次 provider 调用写一行 JSONL 到 `<DSH home>/session-title-rule/attempts.jsonl`（成功也写），路径经 `ctx.get('dshHomePath')` 解析，取不到时退回 `$DSH_HOME` / `~/.dsh`。
  必要性：`sessionTitle` 吞掉 provider 异常只写 `ctx.logger.warn`，桌面端宿主 stdout/stderr 是 `/dev/null`，`~/.dsh/logs` 实测为空——单靠日志打不到验收标准。
- **输出预算** 64 → 256 token。issue 的「推理吃光 64 token」假设在 0.2.2-rc.5 上不成立（适配器直接取调用方 `reasoningEffort`，本插件传 `efforts[0] = off`），但啰嗦输出撑爆 64 token 仍会以 `max-tokens` 静默失败。
- **解析容忍**：扫描全部行取第一条可解析结果，剥 Markdown 强调、引号、列表前缀与「主题：」标签；类型仍严格八类。
- **一次重试**：只对传输类失败（`stream-error` / `timeout`）重试，语义失败（KEEP / invalid）不重试；总时限仍 30s，剩余预算不足 5s 时放弃重试。

## 影响文件清单

| 文件 | 改动 |
| --- | --- |
| `index.js` | 尝试记录、`MAX_OUTPUT_TOKENS` 256、失败码 `titleCode`、流内重试 |
| `src/attempt-log.js` | 新增：路径解析、JSONL 追加、1 MB 轮转 |
| `src/rule.js` | `parseModelOutput` 改为逐行解析并容忍装饰符 |
| `test/plugin.test.mjs` | 假 ctx 提供 `dshHomePath`；成功/失败/写盘失败记录用例 |
| `test/rule.test.mjs` | 前言行、加粗、列表前缀、主题标签用例 |
| `test/contract.test.mjs` | 新增 `dshHomePath` 服务契约 |
| `README.md` | 失败记录位置、输出预算与重试语义、修正「KEEP 会写 warn」的错误描述 |

## 验收标准

- 一次会失败的命名在 `attempts.jsonl` 留下非 `ok` 记录，字段含 `sessionId` / `outcome` / `error`；
- 成功命名同样留一行 `outcome: ok`，未命名的活跃会话可通过「缺记录」与「有失败记录」区分；
- 记录写盘失败不影响标题生成，只降级为 `ctx.logger.warn`；
- 插件门禁通过：`build.mjs` + `node --check client.js` + `node --test 'test/*.test.mjs'`。

## 验证

- 插件门禁：`build.mjs` + `node --check client.js` + `node --test 'test/*.test.mjs'` → 76 用例全过（改前 60，新增 16 条：尝试记录 6 条、解析容忍 7 条、契约 1 条、重试策略 2 条）。
- 全仓门禁：4 个插件的 build + check + test 全过（7 / 58 / 31 / 76 用例）。
- `project-self-check --full`：PASS，但 `compile` 报「无法识别项目类型」（本仓库的门禁是各插件的 node --test 循环，脚本不认识）；证据 `tmp/26-12-05/self-check/feature-session-title-rule-observability-667a7ee-dirty.md`。
- 审阅：13 条评论（1.33M token / 3m34s），12 条采纳，1 条不采纳——「`max-tokens` 时用已累积文本兜底」会在截断主题与 fallback 之间引入新的取舍，判定完整行还要再加一层换行约束，收益不抵复杂度；证据 `tmp/26-12-05/review/feature-session-title-rule-observability-667a7ee-dirty.md`。
- 未做：装进运行中的 Desktop 后连续 30 个新会话的端到端统计——需要重启应用并真实使用，留作发布后的验收观察。

## 遗留

- 端到端验收（30 个新会话里 fallback 都能被 `attempts.jsonl` 解释）要等插件重启载入新代码后才有数据。
- 上游问题未动：`sessionTitle` 吞掉 provider 异常、桌面端 warn 不落盘，本插件只能在自己的记录里补上证据。
