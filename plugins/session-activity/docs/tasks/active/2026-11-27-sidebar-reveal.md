# 跳转后在左侧会话列表里定位

## 目标

点「任务动态」浮层里的会话后，主视图切到该会话，左侧会话列表却停在原位置；工作区列表一长就得自己翻。跳转后侧栏也要滚到对应会话行。

## 方案

- 点条目仍在 `openSession(id)` 后立即跳转，成功后调用 `revealSidebarRow(id)`。
- 行定位只用两个上游钩子：侧栏滚动容器 `data-sidebar-scrollport` 与行 `data-row-key="session:<id>"`（`Rows.tsx` 的 `SessionNodeItem`）。
- 行可能因所在组刚展开而晚几帧挂载：按 rAF 重试，上限 500ms（120 帧兜底）；只在需要时 `scrollIntoView({ block: 'nearest' })`。
- 连点多个条目只认最后一次跳转（`revealRun` 序号）；插件卸载/热重载时作废在途链。
- 行始终不挂载（窄窗抽屉收起、用户手动折叠所在组、行超出该组默认展示条数）就放弃，不替用户展开组或抽屉。
- `uiWorkspace.openSession` 抛错时不启动定位链。

## 影响文件

| 文件 | 改动 |
| --- | --- |
| `src/client.js` | 加 `sidebarSessionRow` / `revealSidebarRow`；`openSession` 成功后触发；卸载时作废 |
| `build.mjs` | 产物标记加 `getAttribute('data-row-key')`、`[data-sidebar-scrollport]`、`scrollIntoView` |
| `test/plugin.test.mjs` | 假 DOM 加侧栏滚动容器与 rAF/时钟桩；6 条定位用例 |
| `test/contract.test.mjs` | 新增 `Rows.tsx` / `SidebarRoot.tsx` 契约；有 app.asar 时必须能读到这两份源码 |
| `README.md` | 行为与限制各加一条 |

## 验收

- 条目跳转后，若侧栏里能看到该会话行，列表滚到它（最小滚动）。
- 行晚挂载（组刚展开）也能追上；连点只滚最后一次。
- 侧栏未挂载或行不显示时不滚其它区域的行，也不抛错。
- 门禁全绿。

## 验证

- `node build.mjs && node --check client.js && node --test 'test/*.test.mjs'`：58 用例全过。
- 全仓门禁：4 个插件的 build + check + test 全过（7 / 58 / 31 / 61 用例）。
- 门禁  `tmp/26-11-27/self-check/develop-1ce31b5-dirty.md`
- 审阅  `tmp/26-11-27/review/develop-1ce31b5-dirty.md`（17:23 版；其后按审阅意见加了卸载作废、侧栏容器限定与失败路径用例）

## 遗留

- 真实滚动行为需重启应用后现场确认：客户端模块在进程内缓存，重建 `client.js` 后必须重启。
- 侧栏收起成 rail 或目标行被折叠组挡住时定位不到；要做到任何状态都能定位，需要上游提供定位 API。
