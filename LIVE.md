> [0.4.0 多方案试建、自动返修与地形雕刻](TRIALS.md) · terrain 可授权挖填，auto 可授权自动施工。

# Archivox Live · 在现有服务器选区建造

Deuterium-IX 分支，实验版 0.4.0。基于 Archivox 2.1.1，新增独立的本地 MCP 服务和专用服 Mod。复用上游 Sponge 蓝图编解码器。原桌面端仍以 Java 1.20.1 为目标，在线桥接针对 **Java 1.21.1 / NeoForge 21.1.248**。

## 先在测试服试建

需要 Node 24、pnpm 11、JDK 21 和单独安装好的 NeoForge 21.1.248 专用服。仓库根目录运行：

```powershell
pnpm install --frozen-lockfile --ignore-scripts
pnpm test:live
# 二选一。Gradle 使用远程依赖，PowerShell 使用已安装的 Windows 服务端类库。
./server-bridge/gradlew.bat -p server-bridge build
./server-bridge/build-local.ps1 -Server ../ax-server
# 所有玩家需要客户端动画模块
./client-animation/build-local.ps1 -Client '../Deuterium IX/.minecraft'
```

将 server-bridge/build/libs/archivox-bridge-0.4.0.jar 放到**服务端** mods 目录。可选安装 WorldEdit 7.3.8 以读取玩家长方体选区。写入使用 NeoForge 服务端原生接口，WorldEdit 的 //undo 和领地插件不负责这些写入。

将 `client-animation/build/libs/archivox-animation-0.1.0.jar` 放入**每位玩家客户端**的 `mods` 目录，重启游戏。新版服务端桥接在连接时要求动画协议。玩家用 `/axanim off` 关闭本机效果，`/axanim on` 恢复，`/axanim status` 查看状态。无需 OP 和测试相机模组。详见[客户端动画模块](client-animation/README.md)。

首次创建独立测试服时请自行阅读并接受 Minecraft EULA。在生成世界前将 server.properties 设为：

```properties
server-ip=127.0.0.1
server-port=25589
level-type=minecraft:flat
generate-structures=false
```

设置 JAVA_HOME 指向 JDK 21。Windows 下从仓库根目录运行以下命令，每次只运行一种模式。演示程序会启动并在结束时关闭专用服，为本次进程生成随机凭据，强制加载 X/Z 0 到 31。**只用于独立测试服**。自动测试还将 randomTickSpeed 设置为 0，并要求 Y=-61 有完整草地、上方为空。

```powershell
node packages/live-agent/demo.mjs ../ax-server --smoke
node packages/live-agent/demo.mjs ../ax-server
node packages/live-agent/demo.mjs ../ax-server --mcp
```

`--smoke` 通过 MCP 验证工具列表与区域扫描，再由独立测试服的本地演示程序执行模板、蓝图、施工回读和撤销。它不模拟已配对玩家的编辑锁。`--mcp` 在隔离演示服启动标准输入输出服务，只能直接测试读操作。接入玩家账号和已锁定快照的流程见[选区工作台](studio-web/README.md)。

在交互模式依次输入「建一座中世纪城堡」「施工」「撤销」「退出」。输入新愿望会替换待施工方案。可用「撤销 回执ID」撤销更早的施工。可在游戏中加入 127.0.0.1:25589 查看结果，注意避开施工区域。此 demo.mjs 仅演示四种参数化模板。使用游戏聊天与 Codex 自由设计请看 [游戏内许愿](WISH.md)。

## 在自己的地图上接入 Agent

请先按[当前安装指南](README.md)配置地图 MCP、客户端动画和桥接。普通玩家用 `/axmap pair` 和 `/axmap wand`，用 `read_selection` 读范围。先在本地 Web 保存快照，再打开并点击「与 Agent 编辑此区域」。施工 MCP 需要另行授权且地图地址必须匹配本机回环桥接。

1. 先备份地图，在副本测试。将 Mod 加入专用服，为服务器和 MCP 子进程设置相同的 ARCHIVOX_TOKEN（建议随机 32 字节的十六进制字符串，至少 16 个字符）。ARCHIVOX_PORT 默认 18765，桥接只绑定 127.0.0.1。远程服务器可使用 SSH 本机端口转发。不要公开端口或提交凭据。
2. 启动服务器。为支持 stdio 的 Agent 添加下列 MCP 服务。将路径换成实际绝对路径，由父进程注入环境变量。演示模式和此模式互相独立。

```toml
[mcp_servers.archivox-live]
command = "node"
args = ["C:/path/Archivox/packages/live-agent/mcp.mjs"]
cwd = "C:/path/Archivox"
env_vars = ["ARCHIVOX_TOKEN", "ARCHIVOX_PORT"]
tool_timeout_sec = 150
```

3. 给 Agent 的示例任务如下。

> 读取我保存并已锁定的选区，先分析地形。在林边空地建一座中式凉亭，避开树木和水面。先给我看预览、坐标和材料。确认后施工并回读，保留撤销 ID。

| 工具 | 用法 |
|---|---|
| get_player_position / get_selection | 传 player 名称，单人在线时可省略。后者仅供有 WorldEdit 的在线 OP 读取 WorldEdit 长方体 |
| scan_region | dimension、min、max，XYZ 方块坐标，含两端。可加 detail=columns 或 blocks，offset 从 0 开始，每页最多 512 项 |
| generate_plan | 同选区参数，加 wish、blocks 或 schematic 三选一。只预览，返回 id、材料、SVG 和可导入 Archivox 的 .schem |
| validate_build | 传 id，重扫选区并在服务端检查可写性 |
| execute_build | 经授权后传 id，分批施工并回读。检查 verified 和 mismatches |
| undo_build | 传成功施工的 id，检查当前方块仍匹配再撤销 |

示例参数：

```json
{"dimension":"minecraft:overworld","min":[0,-61,0],"max":[31,-40,31],"wish":"建一座宽9深7高8的中世纪小屋"}
```

模板支持小屋、塔、亭、城堡，风格有原木、中世纪、中式、现代。复杂愿望由外部 Agent 设计，自定义 blocks 格式如 [[0,0,0,"minecraft:stone"],[0,1,0,"minecraft:oak_log[axis=y]"]]，按包围盒归一后自动选址。也可以把静态 .schem 放进 .archivox-live/inbox，传文件名。ARCHIVOX_HOME 可覆盖数据目录。含方块实体、导入警告或非白名单材料会被拒绝。原工程中的机器和复杂 NBT 不会在线落地。

## 写入边界与恢复

- 扫描已加载区块，最多 128 个区块和 2,097,152 格。选区要包括地面和足够净空。只分析选区内每列的最高方块。天然材料铺成的玩家地板可能被当作地面。干地地基允许总高差 12 格，相邻列高差最多 4 格。
- 每次最多改动 98,304 格，单 tick 最多写入 256 格。默认只往空气中放置已支持且已启用的方块，检查生物占位、世界边界及方块冲突。工具不会清树、拆建筑、修改机器或消耗背包材料。多 tick 扫描和施工不具备事务隔离。
- 安全边界是持有令牌的管理员。令牌可访问任何符合限制的已加载选区，木斧选区用于提供坐标，并非权限围栏。可在服务器目录配置 config/archivox-protected.json 禁写区，详见 [区域施工](TOWN.md)。若只允许某个地块，仍需服务端白名单。不要向不受信任的 Agent 或玩家开放。
- 每个 MCP 进程最多保留 4 份计划，15 分钟有效。执行前重扫，发现变化要求重做。计划只提交一次。预览文件保留在磁盘。
- 每次写入前记录 world/archivox-history 下的 JSON。断线或超时时服务器可能继续施工，先按计划 ID 查日志并回读，勿盲目重试。中断时尽量回滚，已卸载或被改过的格子会跳过并记录坐标。检查 .interrupted.json 并由管理员处理残留。突然断电、物理更新和自然变化不能保证自动恢复。撤销不会恢复实体或游戏刻变化。
- 本地测试覆盖独立专用服、MCP、模板、蓝图、回读及撤销。联网玩家的 WorldEdit 选区、全部模组玩法兼容性及高负载表现尚待实测。
