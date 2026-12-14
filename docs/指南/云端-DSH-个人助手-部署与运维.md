# 云端 DSH 个人助手：部署与运维

## 一、架构

手机飞书 → 飞书开放平台 ⇄ 服务器上的 dsh-im → DSH web profile → DeepSeek / 工作区。

- 公网只开 SSH，DSH Web 只监听 `127.0.0.1:3080`。
- 日常入口是飞书机器人；SSH 隧道只用于打开 Web UI。
- 不需要公网域名、80/443，也不需要 ICP 备案。

```text
手机飞书
  │ HTTPS
  ▼
飞书开放平台
  ▲
  │ 出站长连接（服务器主动建立）
  │
服务器 dsh-web.service
  ├─ DSH web profile（127.0.0.1:3080）
  ├─ dsh-im（飞书机器人）
  ├─ DeepSeek API
  └─ /home/agent/workspace

配置时：Mac ──SSH 隧道──> 服务器 127.0.0.1:3080
```

## 二、当前实例

| 项 | 值 |
| --- | --- |
| 主机 | `lavm-7g8cu3pe73` |
| 系统 | Debian 12 (bookworm) |
| SSH 用户 | `<ssh-user>`（当前 root；建 admin 后替换） |
| 运行用户 | `agent`（无 sudo） |
| Node | nvm，`/home/agent/.nvm/versions/node/v24.22.2` |
| DSH | `/home/agent/.nvm/versions/node/v24.22.2/bin/dsh` |
| DSH home | `/home/agent/.dsh` |
| profile | `web`，`/home/agent/.dsh/profiles/web` |
| 服务 | `dsh-web.service`（systemd） |
| 监听 | `127.0.0.1:3080` |
| IM | 飞书机器人，插件 `@xmanrui/dsh-im` |
| 模型 | DeepSeek API key，存于 `~/.dsh`，不写入本文档 |
| 防火墙 | 云安全组/UFW 入站仅 22（未完成按第十节补） |
| 工作区 | `/home/agent/workspace` |

## 三、服务管理

```sh
systemctl status dsh-web --no-pager -l
systemctl start dsh-web
systemctl stop dsh-web
systemctl restart dsh-web
systemctl enable dsh-web        # 开机自启
journalctl -u dsh-web -f        # 实时日志
journalctl -u dsh-web -n 200 --no-pager
ss -ltnp | grep 3080            # 期望 127.0.0.1:3080
```

## 四、打开 Web UI：SSH 隧道

隧道只把 Mac 的本地端口转到服务器的 `127.0.0.1:3080`，不改变服务器防火墙。

```sh
ssh -N -L 3080:127.0.0.1:3080 <ssh-user>@<server-ip>
```

- 保持终端开着，浏览器打开日志里的完整 URL（含 token）。
- Mac 本地 3080 被占用时改用 `-L 3081:127.0.0.1:3080`，URL 端口同步改成 3081。
- 关闭：`Ctrl-C`。

后台运行与停止：

```sh
ssh -f -N -L 3080:127.0.0.1:3080 <ssh-user>@<server-ip>
pgrep -fl 'ssh -N -L 3080'
pkill -f 'ssh -N -L 3080'
lsof -iTCP:3080 -sTCP:LISTEN
```

推荐写进 `~/.ssh/config`，以后只需 `ssh -N dsh`：

```sshconfig
Host dsh
  HostName <server-ip>
  User <ssh-user>
  LocalForward 3080 127.0.0.1:3080
  ServerAliveInterval 30
  ExitOnForwardFailure yes
```

公网验证：

```sh
nc -vz <server-ip> 3080
# 应该失败/超时
```

## 五、为什么关掉隧道手机还能用

dsh-im 在 DSH 进程内主动向飞书开放平台建立长连接（出站）。

手机飞书发消息 → 飞书服务器 → 已建立的长连接 → 你的服务器 → DSH。

这条链路不需要服务器有公网入站端口，也不经过 SSH 隧道；隧道只负责 Web UI 的浏览器流量。

- 关隧道：Web UI 断，飞书机器人正常。
- 停 `dsh-web`：飞书机器人也断。
- 服务器重启：systemd 拉起 DSH，dsh-im 自动重连飞书。

## 六、Web UI 的 token

`dsh-web` 启动时生成一个**进程级 token**，拼进打印的 URL：`dsh web: http://127.0.0.1:3080/?token=...`。

- 由 DSH 生成并校验，是 Web UI 的访问凭据；不是模型 API key，也不是飞书凭据。
- 重启 `dsh-web` 后通常换新，以新日志为准。
- 隧道只提供网络通路，不代替 token；没有 token 仍进不去。
- 不要写进文档、截图或聊天；泄露后 `systemctl restart dsh-web` 换新。

## 七、升级

升级前先备份（见第八节），并记录当前版本：

```sh
su - agent -c 'dsh --version; node -v; npm ls -g --depth=0'
```

### 7.1 升级 DSH

```sh
su - agent
npm install -g @deepseek-ai/dsh@<version>
dsh --version
exit
systemctl restart dsh-web
journalctl -u dsh-web -n 100 --no-pager | grep 'dsh web:'
```

Node 路径不变时 unit 不用改。

### 7.2 升级 dsh-im

```sh
su - agent
dsh plugin --profile web add -w @xmanrui/dsh-im@latest
exit
systemctl restart dsh-web
```

升级后手机发一条消息验证飞书链路。

### 7.3 升级 Node（最容易漏）

nvm 每个 Node 版本的全局包独立；换 Node 版本后必须重装 DSH，并改 unit 里的两处路径。

```sh
su - agent
nvm install 24
nvm alias default 24
nvm use 24
npm install -g pnpm @deepseek-ai/dsh@<version>
nvm which current          # 输出去掉末尾 /node 就是 unit 里的 bin 目录
exit
```

把 `/etc/systemd/system/dsh-web.service` 里的两处 `v24.22.2` 换成新版本目录：

```ini
Environment=PATH=/home/agent/.nvm/versions/node/<new-version>/bin:/usr/local/bin:/usr/bin:/bin
ExecStart=/home/agent/.nvm/versions/node/<new-version>/bin/dsh web --host 127.0.0.1 --port 3080 --no-open
```

```sh
systemctl daemon-reload
systemctl restart dsh-web
systemctl status dsh-web --no-pager -l
```

系统更新：`apt update && apt upgrade -y`，必要时 `reboot`；`dsh-web` 已 enable，开机会自动拉起。

## 八、备份与恢复

备份前先停服务，避免会话/凭据写到一半：

```sh
systemctl stop dsh-web
tar -C /home/agent -czf /root/dsh-backup-$(date +%F).tar.gz .dsh workspace
systemctl start dsh-web
gpg -c /root/dsh-backup-$(date +%F).tar.gz   # .dsh 含凭据，必须加密
```

恢复：

```sh
systemctl stop dsh-web
tar -C /home/agent -xzf dsh-backup-YYYY-MM-DD.tar.gz
chown -R agent:agent /home/agent/.dsh /home/agent/workspace
systemctl start dsh-web
```

## 九、故障排查

| 现象 | 检查 |
| --- | --- |
| Web UI 打不开 | `systemctl status dsh-web`；`ss -ltnp \| grep 3080`；Mac 上 `lsof -iTCP:3080` |
| 401 / token 无效 | 重启后 token 变了；重新取 `journalctl -u dsh-web \| grep 'dsh web:'` |
| 服务 failed | `journalctl -u dsh-web -n 200 --no-pager`；检查 unit 的 Node 路径与 PATH |
| `dsh: command not found` | `ls -l <node-bin>/node`；unit 的 `Environment=PATH` 是否包含 nvm bin |
| 3080 被占用 | `ss -ltnp \| grep 3080`；改 unit 的 `--port`，同步改隧道目标 |
| 飞书无回复 | 服务是否 active；`curl -I https://open.feishu.cn`；日志搜 `feishu`/`im`；机器人凭据与白名单 |
| 升级 Node 后起不来 | 重装 DSH，更新 unit 两处版本路径，`daemon-reload` |
| 手机能发但不执行 | 权限档位/审批；飞书里 `/permissionlist`；白名单 |

## 十、安全检查清单

- 云安全组入站仅 22；UFW 仅 22；无 3080/80/443。
- `ss -ltnp | grep 3080` 只显示 `127.0.0.1`。
- 飞书机器人白名单只有自己；仅私聊；命令权限只给自己。
- DSH 默认权限不是 `danger-full-access`；危险操作走审批。
- `agent` 用户无 sudo、无云 API key、无个人 SSH key。
- 模型 key 单独申请、可限额、可轮换；机器人 token 等同于执行权限。
- SSH 仅密钥登录、root 登录已禁用；`fail2ban` 开启。
- 飞书账号开两步验证；手机丢失时下线设备并轮换 bot token。
- token 不写入聊天/文档/仓库；泄露后重启换新。
- `~/.dsh` 备份加密；系统和 DSH 定期更新。


