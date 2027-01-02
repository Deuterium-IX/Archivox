# Archivox 本机测试相机

面向 Minecraft Java 1.21.1 和 NeoForge 21.1.248 的独立客户端 Mod。仅在设置环境变量 `ARCHIVOX_CAMERA=1` 的测试进程中启用。请使用独立游戏目录，避免影响日常客户端的视角、窗口和设置。只连接 `127.0.0.1:25590`，相机不发送移动、管理或时钟命令。

在已安装 JDK 21 的 PowerShell 中，设置 JAVA_HOME 后从仓库根目录编译。Client 指向包含 libraries 的游戏目录。

```powershell
./client-camera/build-local.ps1 -Client '../Deuterium IX/.minecraft'
./client-animation/build-local.ps1 -Client '../Deuterium IX/.minecraft'
```

把 `client-camera/build/libs/archivox-camera-0.5.0.jar` 放进测试客户端的 mods 目录。编译时仅引用本机库，JAR 不包含整合包或游戏资产。

## 本地文件协议

控制端一次只发一个任务。使用游戏目录的 `archivox-camera/`，首次运行前确认该目录没有旧任务。先写临时文件，再原子替换 `request.json`，轮询 `response.json` 并匹配数值 id。每条命令使用新的正整数 id。相机只读取固定文件名，不接受输出路径、主机或聊天指令。

```json
{"id":1,"action":"connect"}
{"id":2,"action":"shot","x":5.5,"y":-48,"z":4.5,"yaw":-45,"pitch":15,"night":false}
{"id":3,"action":"stop"}
```

- connect 等待游戏加载和遮罩消失，再进入本机测试服。进入世界并加载当前位置区块后返回成功。
- shot 要求本机连接、旁观者模式和第一人称本人视角。控制端应先在测试服设置时钟并传送玩家。XYZ 为脚部坐标，允许 0.2 格误差。夜晚为 13000 至 22999 刻。自动隐藏 HUD，等待区块、光照队列、至少 8 帧和 1.5 秒，再从主帧缓冲抓取原始 PNG。截图采用客户端实际加载的材质、透明度和效果。
- stop 通知独立测试进程退出。

成功回执包含 id 和 ok=true。截图放在同目录的 `<id>.png`，回执另含服务器同步时间和玩家坐标、角度。失败时 ok=false 并提供 error。进入主循环后开始计时，连接上限 150 秒，拍摄上限 45 秒。可根据测试客户端日志中 Archivox Camera 的记录检查等待原因。
