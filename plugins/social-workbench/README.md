# @local/dsh-social-workbench

在 DSH 里放一个社交账号工作台：先选平台，再进入对应应用。当前只有抖音可用，汇总作品与互动数据，提供 `main` 面板、侧栏入口和 Agent 查询工具。

当前是 P0：只有抖音只读数据。

## 数据来源

- 官方 `douyin-open-cli`（本机已登录）。当前版本只提供自己的作品列表、作品文本与收藏，没有播放量、粉丝数和发布能力。
- 数据存放在 `$DSH_HOME/social-workbench/workbench.sqlite`（默认 `~/.dsh/social-workbench/`）。

## 使用

- 面板：侧栏的「社交工作台」图标；首页选择平台，目前只有抖音可进入。
- 同步：面板右上角「同步」，或命令行：

```bash
node bin/social-cli.mjs status      # 授权状态与上次同步
node bin/social-cli.mjs sync        # 拉一次抖音作品快照
node bin/social-cli.mjs dashboard   # 打印看板 JSON
```

- Agent 工具：`social_workbench_report`，返回当前账号与作品汇总。

## P1 网页数据与发布

面板里的「同步网页」会读取创作中心内容管理页的作品指标（播放/点赞/评论/分享/收藏/划走率/吸粉），存入本地快照。

CLI：

```bash
node bin/douyin-web-sync.mjs --profile dsh-social
```

抖音页有「看板 / 发布图文 / 草稿 / 账号」四个页签。发布页支持系统文件选择、拖拽上传与本地缩略图预览，也可粘贴绝对路径；动作可选「存草稿」或「直接发布」，发布前有二次确认，建议先用「仅自己可见」验证。

看板只展示当前选中抖音账号的创作中心网页数据；CLI 只读数据保留给 Agent 工具（`social_workbench_report`）和 `social-cli`，不再占用看板空间。

### 草稿历史

在发布页点「保存草稿」成功后，本次图文会写入本地草稿历史（图片副本在 `$DSH_HOME/social-workbench/drafts/<id>/`），可在「草稿」页签继续编辑或删除。

- 只记录本功能上线后通过工作台保存的草稿；创作中心里已有的旧草稿不会自动出现，需要在发布页重新保存一次。
- 「删除」只删除本地草稿副本，不删除抖音创作中心里的草稿。
- 继续编辑会把本地图片重新载入发布页，再次保存时更新同一条记录。

多账号：账号是**抖音账号**（sec_uid/nickname/抖音号/头像/粉丝），不是 ego profile。绑定方式：在某个 ego profile 里登录抖音创作中心，然后在工作台选择该 profile 点「检测并绑定」。顶部下拉按抖音昵称切换；网页指标按抖音账号分开存储。未绑定任何账号时，工作台显示初始化引导。
CLI 只读数据仍是单账号（官方 CLI 一次只能登一个号）。

## P1 图文草稿

```bash
node bin/douyin-draft.mjs \
  --image /abs/a.png --image /abs/b.png \
  --title "测试草稿" --desc "流程验证" \
  --topics 测试,工作台 --visibility private --profile dsh-social
```

默认点「暂存离开」存草稿，不动发布按钮；加 `--publish` 才会真正发布。抖音的草稿会以「上次未发布的图文」出现在发布页，而不是内容管理的列表里。

## 账号命令（P1）

```bash
node bin/social-cli.mjs accounts                              # 已绑定的抖音账号
node bin/social-cli.mjs account-detect --profile dsh-social   # 检测该 profile 当前登录的抖音号
node bin/social-cli.mjs account-bind --profile dsh-social     # 检测并绑定
node bin/social-cli.mjs web-sync --account <accountId>        # 按抖音账号同步网页指标
```

## P1 环境体检

```bash
node bin/ego-doctor.mjs                                  # ego 是否可用、有哪些 profile
node bin/ego-doctor.mjs --profile dsh-social --check-login
```

专用 profile 可用 `--profile` 或 `EGO_PROFILE` 指定；P1 的草稿/发布流程会在该 profile 里创建 TaskSpace。

## 限制

- 依赖 `douyin-open-cli` 的安装与扫码登录；登录态约一天有效。
- 抖音接口当前不返回播放量、完播率、粉丝数；看板只展示作品与四项互动。
- 草稿历史只保存工作台内新保存的草稿；历史遗留草稿需要在创作中心继续编辑。
- 发布与草稿依赖 ego-browser 和已登录的 ego profile。
- 不读取、不存储任何 token；凭据由 `douyin-open-cli` 自己管理。

## 门禁

```bash
node build.mjs
node --check client.js
node --test 'test/*.test.mjs'
```
