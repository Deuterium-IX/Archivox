# Minecraft 实拍与局部返修

使用本地照片、测试大型教堂或导出高清渲染，请看[参考图与教堂工作流](CATHEDRAL.md)。

在 Windows 的独立 Deuterium IX 实验世界中，使用 Minecraft 1.21.1 / NeoForge 21.1.248 客户端、相机 Mod 0.5.0 与服务端桥接 0.4.0。需要本地已安装的游戏、资源与有图像能力的 Codex CLI。仓库不包含游戏资产。

## 使用

```powershell
# 在仓库根目录运行。首次部署需要先按 LIVE.md 准备同级 dx-server 测试服及 JDK 21。
pnpm install --frozen-lockfile
$env:JAVA_HOME=(Resolve-Path ../jdk21.0.13_1).Path
./client-camera/build-local.ps1 -Client '../Deuterium IX/.minecraft'
# 仅首次创建 dx-studio，依赖测试服已有的 EULA、libraries、disabled 列表和桥接
./client-camera/prepare-studio.ps1
# 实际调用模型、渲染、施工并撤销
./client-camera/run-studio.ps1 -Test
# 以自己的愿望在独立世界生成，完成后可以留在游戏里查看
./client-camera/run-studio.ps1 -Wish '中心抬起两格草坡，建一座日式玻璃茶室，屋内有茶桌，夜间有暖光'
```

本机根目录应有 ax-tools/node.exe、jdk21.0.13_1、Deuterium IX/.minecraft、dx-server 和 Archivox。运行脚本会使用 dx-client 拍摄副本，读取本地已安装的游戏库与资源。测试名 AxCamera，单人旁观者，拍摄服关闭在线认证，仅绑定 127.0.0.1:25590，管理桥接使用回环 18778 和每次随机令牌。不要把测试端口转发出去。关闭占用相同端口的旧测试服后再启动。

脚本通过控制台发送 /wish terrain auto，允许地形雕刻和自动施工，作用范围限于新建的 ax-studio-* 世界。建议描述草坡高度、建筑、风格和功能。自己输入愿望时，按回车结束观察并保存独立世界。原版 /wish 默认继续使用[模拟四视图](VISION.md)，没有连接拍摄客户端时不会改动在线地图来取景。

## 评审过程

- 对合格的各版 WorldSmith 设计，在拍摄服先校验原始快照，临时放置，再逐格回读。只有一致才取景。每次拍摄结束或拍摄异常，尝试撤销并再次检查全区。强制终止或游戏崩溃可能留下未完成的临时世界。
- 自动计算可见外景、室内地面、净空、屋顶与视线。旁观者按多个中间坐标飞行，可穿墙。选不出合适房间时改拍室外近景。左上白天外景，右上白天室内，左下夜间外景，右下夜间室内。时间固定为 2000 和 18000 游戏刻。
- 客户端确认位置、区块、时段及渲染状态后读取 Minecraft 帧缓冲。采用客户端实际玻璃、材质、光照与阴影设置，不额外启用光影包。渲染范围受客户端视距影响。仅拍摄游戏画面，不录制桌面或声音。
- 通过 Codex 发送愿望、局部设计和客户端拼图。请勿在拍摄世界放置敏感内容。每轮按实拍结果提出修改，新旧方案按净差异限制在 96 格以内。两轮返修都重新试建和拍摄，最终依据图片和原愿望统一复评，保留旧版获胜的可能。评审结果有主观性。
- 查看 .archivox-live 下同一编号的 .trials.html、.trials.json、.V*.png 与 .V*.*.png。JSON 记录相机坐标、角度、时刻与分数，报告内可点开原始图片。临时帧保存在 dx-client/archivox-camera。手动运行 studio.mjs 或 alpine.mjs 时，可将 `ARCHIVOX_CAMERA_DIR` 指向独立拍摄客户端的 `archivox-camera` 目录。
- 本地独立服没有整合包专用聊天后端，拍摄客户端副本停用 deuterium-chat 与 deuterium-chat-toast-fix。主游戏目录和日常服务器均不修改。相机协议见 [client-camera](client-camera/README.md)。

## 本机实测

使用当前 Deuterium IX 客户端副本，保留 237 个整合包 JAR，另装相机；服务端保留 232 个整合包 JAR 和桥接。自动生成三版，实拍两次返修，共 20 帧。评审选择 V4 松影暖灯茶寮。V1 为 83.8 分，首轮更改 54 格后为 87.7 分，再改 37 格得到 V5 的 86.6 分。施工 1465 格，回读 0 差异，撤销后全区与基线一致。拍摄服的商店日志提示缺少 SQLite JDBC，未覆盖经济和聊天业务。
