# Archivox · Deuterium IX

在 Minecraft Java 专用服用木斧选择一片地形，在本机 Web 查看三维地图，在 Codex 里讨论设计。需要施工时，先保存选区并取得编辑锁，再由获授权的施工端提交方案。

**测试组合**　Minecraft Java 1.21.1 · NeoForge 21.1.248 · Java 21 · Windows x64

**本地工作台**　[选区地图](http://127.0.0.1:18780/) · [配对、选区与历史](studio-web/README.md) · [施工 API](LIVE.md) · [上游 Archivox 2.1.1](UPSTREAM.md)

## 先确定你要装什么

| 使用者 | 必装 | 用途 |
| --- | --- | --- |
| 每位进服玩家 | 与服务器匹配的整合包和 `archivox-animation-0.1.0.jar` | 放入**当前游戏实例**的 `mods/`。即使关闭动画，连接仍需此模块 |
| 想用 Codex 的玩家 | 上述客户端、Codex、Node.js 24、pnpm 11.25.0、本仓库和 `archivox-map` MCP | 配对、选区、查材料、查看本地 Web。无需管理员令牌 |
| 专用服管理员 | 对应 NeoForge 服务端和 `archivox-bridge-0.4.0.jar` | 放入**服务端** `mods/`。负责选区、权限、编辑锁、写入、历史和动画同步 |
| 可信施工机 | 玩家侧的地图环境、可读取的客户端资源、`archivox-live` MCP、管理员授权 | 生成施工预览、校验、执行。可与管理员电脑共用 |
| 开发或打包人员 | Git、PowerShell 7、JDK 21，以及安装好的客户端和服务端类库 | 从源码构建下方两个 JAR |

普通木斧选区用桥接自带的 `/axmap wand`，无需 OP 或 WorldEdit。游戏实拍才需要[相机模块](client-camera/README.md)。Web 和 Codex 都在用户本机运行，游戏服务器无需安装 Node.js 或 Codex。

## 1. 管理员构建安装包

已有本分支配套安装包可跳至第 2 步。上游桌面版安装包不含本分支的两个模组。下面的命令均从仓库根目录执行，示例路径请换成本机路径。

```powershell
git clone https://github.com/Deuterium-IX/Archivox.git
Set-Location Archivox
$env:JAVA_HOME = 'C:\Java\jdk-21'
pwsh -NoProfile -File .\scripts\package-neoforge.ps1 -Server 'D:\MC\server' -Client 'D:\MC\.minecraft'
```

`-Server` 和 `-Client` 分别指包含 `libraries/net/neoforged/neoforge/21.1.248/` 的安装根目录。里面应分别存在 `neoforge-21.1.248-server.jar` 和 `neoforge-21.1.248-client.jar`。启动器可能将类库放在多个版本共用的根目录。

输出为 `dist/Archivox-Deuterium-1.21.1.zip`，含 `server/mods/`、`client/mods/` 和 `SHA256SUMS.txt`。脚本先编译，再跑动画测试，不会安装到游戏或修改世界。两端请使用同一次构建，升级时移走旧版本，避免重复加载。

## 2. 专用服启动

1. 备份世界，在副本上测试。把包内 `server/mods/` 下的桥接 JAR 放入专用服。每位玩家将 `client/mods/` 下的动画 JAR 放入自己的实例。
2. 在服务端进程环境设置 `ARCHIVOX_TOKEN` 和 `ARCHIVOX_PORT`。令牌至少 16 个字符，建议使用 32 字节随机值。缺失时连配对接口也会关闭。以下示例为 PowerShell 7 的一次性本机测试，每次执行都会生成新令牌。

```powershell
Set-Location 'D:\MC\server'
$env:ARCHIVOX_TOKEN = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
$env:ARCHIVOX_PORT = '18765'
.\run.bat nogui
```

3. 正式部署从同一私有配置向服务端和可信施工进程注入相同的值。已经运行的 Codex 不会继承后来在另一个终端设置的变量。请勿把令牌发给玩家、写进聊天、提交到仓库或放入客户端整合包。
4. 日志应有 `Archivox listening on 127.0.0.1:18765`。这是桥接 HTTP 端口。游戏仍使用原有 Minecraft 端口。局域网或公网玩家需要管理员提供 HTTPS 地图服务地址，仅代理 `/map/` 路由，保留管理接口在回环地址。多人服应使用可靠的玩家身份验证。

## 3. 玩家接入 Codex 和本地 Web

从上述仓库克隆一份到使用 Codex 的电脑。在仓库根目录检查 `node --version` 为 24.x，`pnpm --version` 为 11.25.0。以下注册命令只需执行一次。

```powershell
pnpm install --frozen-lockfile
codex mcp add archivox-map -- (Get-Command node.exe).Source (Resolve-Path packages/live-agent/map-mcp.mjs).Path
node packages/live-agent/map-config.mjs http://127.0.0.1:18765 auto
pnpm serve:web
```

- 同机手动部署使用上面的显式回环地址。异地玩家把地址替换为管理员给的 HTTPS 源地址，如 `https://map.example.org`，不附加路径。`local` 仅供会发布地址的本地测试启动器使用。
- `auto` 根据游戏内配对认定身份，也可改成玩家 ID 核对。更改地址或 ID 时重新运行上面的 map-config 命令。重载 Codex 配置或新开会话后，平时可直接让 Codex 调用 `show_map`，按需启动工作台。
- 进服执行 `/axmap pair`，在 [本机工作台](http://127.0.0.1:18780/) 输入一次性配对码。有效期 120 秒，授权持续 7 天，可用 `/axmap revoke` 撤销。
- 在「方块与模组」确认**实际含 mods 的实例目录**，按需开启或停用模组和方块。也可设置 `ARCHIVOX_CLIENT`。客户端资源扫描复用未变化的 JAR 缓存。
- 执行 `/axmap wand`，用木斧左右点击两个对角，包含地面与屋顶上方空间。实时选区只能查看和保存。保存后同服已配对玩家可以看到快照，不能跟踪你的后续选点。

## 4. 需要新施工时，仅在可信施工机配置

编辑锁负责避免冲突，单有锁不能提交新建筑。施工机需使用同一用户的地图配对、客户端资源和已保存快照。将下面的配置合入该机 Codex 的 `config.toml`，使用绝对路径。由父进程注入第 2 步的两个环境变量，配置中不要填写令牌值。

```toml
[mcp_servers.archivox-live]
command = "node"
args = ["D:/projects/Archivox/packages/live-agent/mcp.mjs"]
cwd = "D:/projects/Archivox"
env_vars = ["ARCHIVOX_TOKEN", "ARCHIVOX_PORT"]
tool_timeout_sec = 150
```

施工机的地图配置必须解析到 `http://127.0.0.1:<ARCHIVOX_PORT>`。远程管理可通过受控隧道转发到服务器的回环端口，在施工机显式填写本地转发地址并重新配对。普通玩家的 HTTPS 地图入口不能直接提交施工。

1. 在选区库打开快照，选择「与 Agent 编辑此区域」。可先在 Codex 聊设计，无需一直占锁。编辑期间保持页面打开。
2. 让 Codex 用 `read_selection` 核对选区版本和 `editing`，再用 `search_materials` 查候选。自由设计可通过 `generate_plan` 传相对坐标方块表、笔刷或蓝图。单独传 `wish` 只走内置示例模板。
3. 确认坐标、预览和材料表，先 `validate_build` 后 `execute_build`。施工后检查回读和自动更新的快照。在「施工历史」对比、撤销或重做，完成后结束编辑。切回实时页不会更改木斧选点。

游戏内 `/axanim on`、`/axanim off`、`/axanim status` 控制本机动画。另有独立的 [游戏聊天许愿实验](WISH.md)，需要管理员运行 `pnpm wishes`，与上述地图 MCP 分开部署。

## 参考图为什么还会有差距

客户端能显示的方块、桥接已适配的方块、玩家最终启用的方块是三个集合。框架有形状和覆面限制，实体、流体及复杂状态需要单独适配。Web 使用客户端静态模型及代表贴图，动态渲染、光照、光影包和真实游戏会有差异。轮廓受方块尺寸、可用斜率和建筑比例约束，不能保证从单张照片还原连续曲面或被遮挡的空间。

下面是一条可直接交给 Codex 的示例。

> 先读取我选中的快照，按参考图拆分屋顶轮廓、主墙和木构。对比候选方块的连续铺贴效果，列出不可用材料和原因。用屋檐剖面、墙面样段和同角度游戏实拍核对，保留原始地形。先给方案，暂不施工。

[材料诊断与查询示例](studio-web/README.md#方块与模组) · [视觉返修](VISION.md) · [参考图与 Blender](CATHEDRAL.md) · [地形试建](TRIALS.md) · [大型工程](ALPINE.md)

## 验证与故障排查

| 现象 | 检查 |
| --- | --- |
| 无法配对 | 查服务器监听日志、桥接地址、配对码时效和登录身份。不要将游戏端口或本地 Web 端口填作桥接地址 |
| 只能查看 | 核对是否打开保存的快照、持有编辑锁、可信机已配置施工 MCP，地图与施工地址一致 |
| 方块能看到却不可用 | 查看服务器支持数量、玩家开关、框架覆面、客户端路径和缓存。仅安装模组不会自动获得施工支持 |
| 施工中断 | 先核对现场与历史，确认加载区块和保护区。不要盲目重复提交。定期备份整个世界及桥接数据 |
| 看到原版工程库 | 上游 Web 默认使用 4194，本分支的选区工作台使用 18780，两者的数据独立 |

开发验证用 `pnpm test:live`。需要对照工程编辑器时，执行 `pnpm build` 后运行 `pnpm serve:upstream`，访问 [本地原版界面](http://127.0.0.1:4194/)。测试启动器会操作专用的本地测试世界，请勿指向正式服。历史专题文档包含本机实验布局和早期使用流程，新部署以本页为准。

本仓库基于 [ariamather/Archivox](https://github.com/ariamather/Archivox)。保留了[上游中文说明](UPSTREAM.md)、[英文说明](README.en.md)、[许可证](LICENSE)与[第三方声明](NOTICE.md)。整合包、玩家地图、配对凭据和模组资源不随源码分发。
