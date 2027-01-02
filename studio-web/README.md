# Archivox 双工作台

在仓库安装好依赖（Node 24、pnpm install）后，进入仓库根目录执行。Windows 也可双击对应的 cmd，保持终端运行，打开表中链接。

|用途|命令|Windows|地址|
|---|---|---|---|
|原版编辑器及 Web Relay| `node studio-web/original.mjs` | Archivox-Studio.cmd | http://127.0.0.1:4194/ |
|三维现场与实拍对比| `node studio-web/server.mjs` | Archivox-Live.cmd | http://127.0.0.1:18779/ |

原版直接构建 apps/studio 源码，首次运行写入 studio-web/dist。修改原工程后传 `--rebuild` 重新构建。可将现场下载的 .schem 导入原版，两个工作台的会话和撤销记录独立。

## 现场工作台

- 默认读取仓库上级 gallery 和 gallery-v2 的 site.json、receipt.json、design.json、评审记录和实拍图，约每 12 秒检查更新。新版本未就绪时显示旧版。无快照也可以连接测试服扫描。此页不自动启动 Minecraft。
- 左键旋转、右键平移、滚轮缩放，WASD 飞行，Q/E 下降与上升。选择水平或纵横剖切，滑动世界坐标查看内部。点击方块读取状态。三维模型简化材质和几何，楼梯、半砖、玻璃和部分连接方块近似显示。颜色及夜间亮度以客户端实拍为准。
- 未配置桥接时只查看快照。连接授权服务器时，在本机受信任的环境传递该服的 ARCHIVOX_TOKEN、ARCHIVOX_PORT 后启动。与快照进程并存可设置 ARCHIVOX_STUDIO_PORT 为 18780，通过 http://127.0.0.1:18780/ 访问。不要把令牌写到浏览器或 URL。页面仅绑定 IPv4 回环，限制 Host 和同源指令，不向局域网转发。服务端代表桥接管理员执行，仅在可信的单人电脑开启，结束后 Ctrl+C 关闭。
- 输入在线玩家名，读取 WorldEdit 木斧长方体选区；也可以手动输入坐标，或点击框选后在模型上拖动选择 XZ，再调整 Y。核对维度、地面和净高，点击扫描显示选区实景。此操作刷新当前快照，需要更新时再次扫描。
- 输入愿望，勾选联网研究会给愿望添加「研究 」前缀。生成后从三维视图检查方案与现有地形，点击确认施工，并在确认框核对范围与愿望。规划使用实时模型和服务器模拟；教堂实拍报告来自独立测试流程。修改坐标或愿望需重新规划。施工成功后本页保留最近一次施工撤销按钮，刷新页面前记下回执及必要的日志。

## 验证

`node --test studio-web/server.test.mjs` 在 19779 临时端口以模拟命令测试请求过滤、来源限制和指令分发。程序内可用 `const server = await startStudio({port:18780})` 启动，完成后调用 `server.close()`。
