# Archivox 客户端施工动画

适用于 Minecraft Java 1.21.1、NeoForge 21.1.248。使用新版 Archivox 桥接的服务器要求所有玩家将动画 JAR 放入各自客户端的 `mods` 目录。它独立于相机模组和 Web 工作台，不要求玩家安装 Codex。连接配套服务器后，靠近动态或电影模式的工程，即可看到施工、撤销和重做特效。极速模式不播放这些特效。

## 本机指令

这些指令由客户端直接处理，不要求 OP 权限。设置会保存到当前游戏实例，重新启动游戏后生效状态保持不变。

| 指令 | 作用 |
| --- | --- |
| `/axanim on` | 开启本机施工、撤销和重做动画 |
| `/axanim off` | 立即清除本机飞行预览并关闭动画、粒子和音效 |
| `/axanim status` 或 `/axanim` | 查看本机当前开关状态 |

在游戏的「选项 → 控制 → 按键绑定 → 杂项」里为「开关 Archivox 施工动画」指定按键，默认未绑定。也可以在游戏关闭时修改 `config/archivox_animation-client.toml`，设置 `enabled = false`。关闭仅影响本机，不会停止施工。安装但关闭显示时仍可接收动画事件。

客户端依据方块状态调用本机模型和资源包，不生成动画实体，不写入世界。96 格外不绘制，近处优先。根据本机 FPS，同时在途的预览上限为 12、32、64 或 128 个。低帧率时自动减少或停用粒子。飞行结束、服务器取消任务、切换世界或断线都会清理相应预览。包中不含方块实体数据，依赖特殊渲染器或覆面数据的模型可能只显示基础外观。最终方块以服务器正常同步为准。

## 本地编译

使用 JDK 21，先设置 `JAVA_HOME`。在仓库根目录运行下面的 PowerShell 命令，`Client` 指向含有 `libraries` 的整合包目录。

```powershell
./client-animation/build-local.ps1 -Client '../Deuterium IX/.minecraft'
./client-animation/test-local.ps1
```

输出为 `client-animation/build/libs/archivox-animation-0.1.0.jar`。构建包含共享的 `animation-protocol` 源码，不包含游戏和整合包资源。仅测试进程设置 `ARCHIVOX_CAMERA=1` 时会记录以 `Archivox FX` 开头的接收和渲染计数。`rendered` 统计每帧实际提交的方块模型次数，同一个飞行方块可能累计多次。
