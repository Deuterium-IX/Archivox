# Archivox · 只读现场预览

[打开预览](http://127.0.0.1:18780/)。在游戏里用 WorldEdit 木斧选择长方体，向 Codex 描述要求或修改意见。页面自动显示选区与 Codex 发布的方案。可以自由旋转、剖切、切换历史工程和查看实拍。网页不接受设计指令、施工或撤销。

## 服务器接入

- 需在服务器侧安装本仓库对应的桥接模组与 WorldEdit 7.3.x。在授权环境中设置 ARCHIVOX_TOKEN、ARCHIVOX_PORT 后用 Node 24 在仓库根目录执行 pnpm serve:web 或 studio-web/Archivox-Studio.cmd。也可使用已管理桥接的 pack.mjs --web，两者共用端口，选一种启动。独立山湖测试进程支持任务 {"viewer":"start"} 和 {"viewer":"stop"}。
- 单人在线时自动识别，多人服需配置 ARCHIVOX_PLAYER 指定跟随的在线管理员。WorldEdit 选区要求有对应权限的 OP。两点应在同一维度，包含地表和所需净空。最大体积 2,097,152 格，最多 128 个已加载区块。禁止把令牌写入页面、URL 或代码。远端服应通过受信任的本机隧道连接回环桥接。
- 每次检查间隔约 1.2 秒。两次选区相同后扫描，完成后再次核对玩家、维度和边界。稳定选区约每 3 至 5 秒复查，耗时受体积与服务器负载影响。浏览器约每秒检查版本，仅变化时取回方块。离线保留上次画面并提示。三维模型材质和形状简化，实拍为历史图片。

## Codex 端

导入成功后读取 .archivox-live/viewer/selection.json 的 player、dimension、min、max、blocks 和 revision。ARCHIVOX_HOME 可替换 .archivox-live。先确认 GET /sync 的 revision 仍有效。生成 {"base":"对应的 revision","title":"方案名","blocks":[[x,y,z,"minecraft:stone"]]}，使用绝对坐标和完整覆盖层，空气表示移除。执行 node studio-web/publish.mjs 方案路径。发布前核对选区版本和边界。选区或现场变化后旧方案自动失效。此文件仅供预览，真实施工仍须走独立的服务端验证与回执流程。

运行 node --test studio-web/*.test.mjs 验证选区、覆盖层、只读接口及草模计算。
