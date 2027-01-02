# Archivox Map · 本地 Codex MCP

## 最小使用流程

1. 在 Minecraft 里用 WorldEdit 木斧左击、右击两个对角。当前要求在线 OP、同一维度和完整的长方体。上限为 128 个已加载区块和 2,097,152 格。
2. 在 Codex 里说“读取我的选区”。工具 read_selection 返回玩家、维度、边界、方块数量、版本和本地 JSON 路径。无需启动 Web。
3. 需要看立体效果时，Codex 调用 show_map 并打开返回的 [本机地址](http://127.0.0.1:18780/)。这个入口只提供现场模型，页面不接收施工和反馈。Web 在用户的 Node 进程里运行，与 Minecraft 模组分离。不再访问约 10 分钟后退出。已打开的页面会继续刷新。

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

- server 使用 local 自动连接同一用户运行的 alpine.mjs 或 pack.mjs 测试会话。测试适配器只转发玩家和已选区域的读取请求，管理凭据留在启动进程。山湖摄影服固定为 AxCamera。
- 自定义 server 填桥接服务的 HTTPS 源地址或本地转发地址，如 http://127.0.0.1:18765。游戏端口 25565 不能代替桥接服务。现有 Java 桥接只监听回环，远程使用需通过已授权的本地隧道或受保护的 HTTPS 网关。由用户在本地安全环境提供 ARCHIVOX_MAP_ORIGIN（与规范化后的源地址完全一致，不含末尾斜杠）和 ARCHIVOX_MAP_TOKEN，重新启动 Codex 使进程继承。凭据不得写入聊天、URL、仓库或上述 JSON。切换源不会把旧凭据自动发给其他地址。
- player 留空时，服务器只有一个在线玩家才自动识别。多人配合时填具体游戏名，例如 Builder2。此字段选择要跟随的角色，不承担登录认证。切换 ID 仍需对应玩家在线且符合服务器权限要求。
- 例如由 Codex 执行 `node packages/live-agent/map-config.mjs http://127.0.0.1:18765 Builder2`。恢复自动选择使用 `node packages/live-agent/map-config.mjs local auto`。
- 读取时复查选区，Web 活跃时约每 1.2 秒检查选区，每 3 至 5 秒复查方块。耗时取决于范围和负载。同步暂停时已打开的页面保留上次画面。显示为简化的三维方块模型。
- 测试 `node --test packages/live-agent/map-mcp.test.mjs studio-web/*.test.mjs`。历史工程开发入口为 pnpm serve:web，与 MCP 预览共用端口，不同时启动。
