# @local/dsh-session-activity

在窗口右缘放一个「任务动态」悬浮入口（心跳线图标 + 待处理角标），点开向左展开浮层，列出需要回去看的会话：

| 分组 | 判据 |
| --- | --- |
| 运行中 | `uiSession.sessionStatus` 里 `running === true` 的根会话 |
| 待查看 | `completionUnread === true` 的会话：运行结束、主视图还没打开过 |
| 今日 | 今天有更新（`updatedAt` 落在本地日历今天）、且不在上两组的根会话 |

三组互斥，同一会话只出现一次；「今日」是回看区，不计入入口角标与默认展开判定。

点任意一条调用 `uiWorkspace.openSession(id)` 跳到对应会话；打开后 `completionUnread` 自动清除。纯客户端插件：不改 Host 行为、不写会话日志、不加模型上下文。

## 安装

要求 DSH `^0.4.0-alpha.1`（见 `package.json` 的 `engines.dsh`，已按该版本运行时校验）。插件注入 5 个客户端服务，版本过旧会缺服务而不加载。

从 GitHub 安装已发布版本（其他人用这条）：

```
plugin_manager install_bundle "git+https://github.com/donghuz1/dsh_plugin.git#session-activity-v0.4.0-alpha.1&path:/plugins/session-activity"
```

本地开发安装（传插件目录的绝对路径）：

```
plugin_manager install_bundle <插件目录绝对路径>
```

新装 bundle 可热应用；替换同名包或移动插件目录后需要重启应用（客户端模块缓存按路径命中，见仓库 AGENTS.md §六）。

升级：DSH 没有原位升级，先 `plugin_manager remove_bundle @local/dsh-session-activity`，再按新 tag 安装。

## 行为

- 入口是可拖动的悬浮圆钮，默认在窗口右缘垂直居中：`shell.overlay` 的 `session-activity.launcher` entry，内容 portal 到 `document.body`，按坐标固定定位。它与侧栏滚动、折叠、窄窗抽屉都无关，工作区列表再长也顶不走。
- 拖动超过 4px 才算拖拽，位置在松手时写入 localStorage 的 `dsh.session-activity.position`；越界会被夹回视口，窗口缩放也会重新夹取。拖完浏览器补发的那次 click 不触发开关，没拖动就是普通点击。
- 点击入口展开浮层（`session-activity.flyout`，同为 `shell.overlay` entry，portal 到 body，`z-index: 200`）；浮层贴在入口旁边——入口在左半屏向右展开，否则向左——垂直居中于入口，宽度 328px，高度不超过视口，内部滚动。
- 关闭方式是再点一次入口、按 Esc 或点右上角 ×；不挂 document 点击监听，点外部不关闭。
- 在侧栏换会话不会收起浮层。点列表条目跳转时，未开启「默认展开」则随即收起（一次性启动器）；开启「默认展开」的常驻模式保持展开，方便连着跳转。
- 点条目跳转后，左侧会话列表滚动到该会话行：按侧栏行的 `data-row-key="session:<id>"` 定位，用 `scrollIntoView({ block: 'nearest' })` 只在需要时移动；行还没挂载时最多等 500ms（等组展开并渲染），连点多个条目只滚最后一次。
- 可访问性：入口按钮的 `aria-label` 带上任务数，`aria-haspopup` / `aria-expanded` / `aria-controls` 指向浮层；Esc 或关闭按钮关闭后焦点回到入口。
- 数据订阅 `sessions.list` + `uiSession.sessionStatus` + `uiSession.adapter.current`，会话起止/标题/目录变化即时反映；空白会话与 `origin: 'subagent'` 的子会话不列入。
- 分组按「运行中 → 待查看 → 今日」互斥优先级；今日用浏览器本地日历日判定，控制器每分钟重算一次，跨零点自动换组。
- 入口角标与「默认展开」只统计运行中 + 待查看；只有今日条目时不触发自动展开，手动打开仍能看到今日组。
- 每条显示会话标题、目录（末尾两段，完整路径在悬停提示里；没有 `cwd` 时显示「无目录」）、相对时间与「当前」标记。
- 入口与浮层都用 `ctx.slots.inject` 绑定到 `shell.overlay` 的声明生命周期：该席位暂缺/晚声明时插件不渲染，不会拖垮其他插件。
- 浮层底部「默认展开」开关持久化在 localStorage 的 `dsh.session-activity.default-open`：开启后，进入应用且存在任务时自动展开；默认关闭即「点击才展开」。
- 点条目只跳转；打开会话后该会话的 `completionUnread` 被清除，会从「待查看」里消失。跳转后浮层是否收起取决于「默认展开」（见上一条）。
- 客户端插件拿不到 profile 里插件行的 `config`（client-modules 建 entry 时只传 name），所以偏好只能放在 localStorage，不提供 profile 配置项。

## 限制

- 入口是悬浮元素：40px 圆钮，会覆盖该处的一小块内容；拖到哪就停在哪，位置只存在当前浏览器的 localStorage，没有「重置位置」入口。
- 拖动只支持指针设备；键盘用户保持在默认位置（右缘垂直居中）。
- 入口与浮层 portal 的 `z-index: 200` 依赖抽屉层仍在 70/71；上游若把抽屉或弹层层级抬到 200 以上，需要同步调整。
- 「默认展开」只存在当前浏览器的 localStorage，换设备/清缓存后回到默认关闭。
- 「默认展开」只在有运行中/待查看任务时展开；只有今日条目时不自动弹，但手动打开能看到今日组。
- 今日组可能较长（一天里看过的会话都算），当前不设上限，靠浮层滚动。
- 侧栏定位是尽力而为：行未挂载时（窄窗抽屉收起、用户手动折叠了所在组、行超出该组默认展示条数）不滚动，也不替用户展开组或抽屉。
- 没有 Host 半区，也没有视觉回归测试：真实页面渲染仍需人工确认。

## 目录

| 路径 | 职责 |
| --- | --- |
| `src/model.js` | 纯模型：筛选、排序、相对时间、浮层状态机；构建时内联进产物 |
| `src/client.js` | 浏览器半区源码：悬浮入口、浮层、CSS、服务订阅 |
| `client.js` | 生成物，请勿手改 |
| `build.mjs` | 零依赖构建 + 命名/产物断言 |
| `index.js` | 空 Host `apply`（Loader 行需要可载入条目） |
| `test/model.test.mjs` | 纯模型单测（不依赖 VM/React） |
| `test/plugin.test.mjs` | 在 VM 里跑真实 `client.js`，覆盖两个 overlay entry、入口开关、浮层内容、默认展开、跳会话、关闭 |
| `test/contract.test.mjs` | 对照 DSH 源码校验 slot / 服务 / 字段假设 |
| `locale/` · `icon.svg` | 插件管理器的展示元数据 |

## 门禁

```bash
node build.mjs
node --check client.js
node --test 'test/*.test.mjs'
```

契约测试默认读运行中 DSH Desktop 的 `app.asar`（可用 `DSH_ASAR` 覆盖），验证的是当前运行版本；没有应用包时回退到 `../deepseek-harness`（`DSH_SOURCE` 覆盖），两者都缺失时相关用例显式跳过。

## 验证安装

```
plugin_manager install_bundle <插件目录绝对路径>     # application: applied
```

无浏览器控制时，用只读 inspect 确认两个注册：

```json
// cordis_inspect_query → client / Slots / listSubTree { root: "shell.overlay" }
{ "registrant": "session-activity", "id": "session-activity.launcher", "order": 29, "active": true }
{ "registrant": "session-activity", "id": "session-activity.flyout", "order": 30, "active": true }
```

真实视觉效果（入口位置、浮层贴边、深浅色）需要在运行中的应用里现场确认。
