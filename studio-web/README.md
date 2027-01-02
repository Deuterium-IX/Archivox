# Archivox Map · 本地 Codex MCP

1. 进入装有新版桥接的服务器，在游戏内执行 `/axmap pair`。在本机 Web 填入 120 秒内有效的一次性配对码。ID 留空可自动识别，也可以手填核对。配对绑定玩家 UUID，凭据有效期 7 天，`/axmap revoke` 撤销授权。
2. 输入 `/axmap wand` 开启选区模式，手持木斧左、右击同一维度的两个对角。再次执行关闭。普通玩家可以使用。在线时，本人的实时范围和方块每隔几秒刷新。
3. 在 Codex 里说“读取我的选区”。`read_selection` 返回当前模式、作者、维度、边界、数量、版本和本机 JSON 路径，无需启动 Web。需要看模型时调用 `show_map` 打开[本机工作台](http://127.0.0.1:18780/)，或执行 `pnpm serve:web` 复用同一地址。无人访问约十分钟后自动退出。
4. 在实时页保存时填写名称和 1 到 8 级目录，例如「湖山堡 / 城镇 / 水岸」。保存会向同服已配对用户公开作者、范围、维度、时间和保存时扫描的方块状态。备份世界时保留 `archivox-selections` 目录。
5. 在「选区库」展开目录打开共享快照。Web 和 MCP 同步切换。快照固定不变，不会修改玩家的木斧选区。点击「回到我的实时选区」恢复跟随。设计意见在 Codex 中提出。

## 安装与配置

在安装 Node 24 和仓库依赖后，从仓库根目录执行以下 PowerShell 命令一次。已经注册过时不需要重装。

```powershell
codex mcp add archivox-map -- (Get-Command node.exe).Source (Resolve-Path packages/live-agent/map-mcp.mjs).Path
node packages/live-agent/map-config.mjs local auto
```

用户可编辑 $CODEX_HOME/archivox-map.json，也可让 Codex 修改。默认目录为用户主目录下的 .codex。文件只包含服务器与玩家名。

```json
{"server":"local","player":""}
```

- `local` 使用本机测试服发布的桥接地址。远程服务器填地图服务 HTTPS 源地址或本地隧道地址，不能用游戏端口代替。由管理员仅转发 /map/ 接口，保留管理接口在回环地址。多人服应启用可靠的玩家身份验证，离线模式只用于隔离测试。
- 例子为 `node packages/live-agent/map-config.mjs https://map.example.org Builder2`。限定 ID 后只能配对对应账号。恢复自动识别可将 Builder2 改为 auto。配对数据保存在本机 Codex 配置目录，Windows 下使用当前用户 DPAPI 保护凭据。不要把配对码或凭据发给其他人。
- 测试用 `node --test packages/live-agent/map-mcp.test.mjs studio-web/*.test.mjs`。
