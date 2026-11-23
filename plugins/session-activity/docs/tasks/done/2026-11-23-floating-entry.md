# 任务动态入口改为悬浮窗

## 目标

侧栏「任务动态」行在 DSH 0.2.2 的侧栏滚动容器里，工作区区域一展开就会把面板行顶出可视区，入口找不到。入口改为可拖动的悬浮按钮（心跳线图标 + 待处理角标），列表仍以浮层展开。

## 方案

- 移除 `sidebar.panellist` 行与 `main` 占位：入口不再参与主面板导航，也就不再被侧栏滚动带走。
- 只注册 `shell.overlay` 两个 entry：`session-activity.launcher`（常驻悬浮按钮）与 `session-activity.flyout`（条件渲染的列表浮层）；两者都 portal 到 `document.body`。
- 入口可拖拽：pointerdown/move/up + 4px 阈值区分点击；拖动中只更新内存位置，松手才写 localStorage；越界用 `clampPoint` 夹回视口，窗口 resize 时重算。
- 浮层跟随入口：入口在左半屏就从右侧展开，否则从左侧展开；垂直居中于入口（量自身高度），宽度 328px，高度不超过视口。
- store 的 `anchor` 换成 `ready`：入口挂载后 `setReady()`，`defaultOpen` 的自动展开以「就绪 + 有任务」为条件；新增 `point`/`setPoint` 存拖拽位置。

## 影响文件

| 文件 | 改动 |
| --- | --- |
| `src/model.js` | 删 `anchor`/`setAnchor`/`sameRect`，加 `ready`/`setReady`、`point`/`setPoint`、`clampPoint`/`defaultLauncherPoint` |
| `src/client.js` | 删行 glyph / `main` 占位；加可拖拽悬浮按钮；浮层按入口坐标择边展开 |
| `build.mjs` | 产物标记去掉 `sidebar.panellist`，加位置键 |
| `test/model.test.mjs` | 锚点用例改为 ready 用例；加位置夹取/持久化用例 |
| `test/plugin.test.mjs` | 删侧栏行/主面板占位用例；改为悬浮入口 + 拖拽用例 |
| `test/contract.test.mjs` | 删 panellist/main 契约；改为优先读运行中 `app.asar`，加版本指纹用例 |
| `README.md` | 行为与限制改为可拖拽悬浮入口 |
| `docs/notes/2026-11-05-0005-*.md` | 入口决策就地更新，侧栏行进「替代方案」 |

## 验收

- 入口默认在右缘垂直居中，不随侧栏滚动、折叠、工作区展开移动；角标显示运行中 + 待查看数。
- 拖拽入口可移动到任意位置并持久化；拖完那次 click 不触发开关；越界与窗口缩放都夹回视口。
- 浮层贴在入口旁边（左半屏向右展开），垂直居中；列表三组、跳转、「默认展开」行为不变。
- 点击切换浮层；Esc、关闭按钮、再次点击入口都能关闭，Esc/关闭按钮把焦点还给入口。
- 门禁：`build.mjs`、`--check client.js`、`node --test 'test/*.test.mjs'` 全绿。

## 0.2.2-rc.5 适配

- 契约测试直接读运行中 DSH Desktop 的 `app.asar`（随包源码，版本 0.2.2-rc.5），不再只对照落后的源码检出。
- 逐项核对过：`shell.overlay` 是 root list 且 AppFrame 渲染；`slots.register` / `slots.inject`；`locale.register` / `bind`；`uiSession.sessionStatus` / `adapter.current`；`sessions.list` 与 `SessionSummary.cwd`；`openSession(SessionTarget)`；`window.__ModuleLoader__.load({ id, factory })`。
- 修正：入口焦点环不能写 `--dsh-focus-ring-*`（0.2.2 的主题令牌是 `--dsw-focus-ring-*`），改为依赖框架全局 `:focus-visible`。
- `engines.dsh` 从 `^0.2.1-rc.2` 升到 `^0.2.2-rc.5`：用随包的 semver 7.8.6 实测，旧范围不接受 `0.2.2-rc.5`（prerelease 只匹配同 major.minor.patch 的 comparator），新范围接受 `0.2.2-rc.5` 与 `0.2.2-rc.6`。

## 验证

- `node build.mjs && node --check client.js`：产物重建通过（内联模型 290 行）。
- `node --test 'test/*.test.mjs'`：50 用例全通过（模型 26、装配 12、契约 12）。
- 契约用例读取 0.2.2-rc.5 的 `app.asar` 通过；版本指纹用例确认 `engines.dsh` 与运行版本同段。
- 全仓门禁：三个插件的 build + check + test 全部通过。
- `project-self-check --full`：verdict PASS；typecheck/lint 因仓库未配置而列为未验证，构建与测试用上面的命令覆盖。

## 遗留

- 真实视觉（入口位置、浮层贴边、深色主题、窄窗）需重启应用后现场确认。

## 结项

2026-11-23：用户确认结项；插件版本与 tag 对齐 DSH `0.2.2-rc.5`（`session-activity-v0.2.2-rc.5`，指向 `acb5066`），`develop` 已推送；任务文件移入 `done/`。拖拽手感与视觉待重启应用后现场确认。
