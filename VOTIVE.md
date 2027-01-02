# 现场建造与维也纳还愿教堂

## 实时使用

保留[原版工作台和现场 3D 工作台](studio-web/README.md)。原版编辑器处理工程、总装、素材和工作流，现场页面处理服务器扫描、计划、确认和撤销。可用 Sponge 文件交流方案，两端不共享撤销栈。

沿用[拍摄环境](CAMERA.md)和 [Live 部署](LIVE.md)，重新编译本次桥接，更换独立服务器副本中的旧版 JAR。版本号仍为 0.4.0。已安装依赖的仓库可运行以下命令启动本地 dx-server，默认连接 Java 1.21.1、NeoForge 21.1.248。

```powershell
node packages/live-agent/pack.mjs ../dx-server --web
```

本地游戏地址由 dx-server/server.properties 决定。工作台绑定 http://127.0.0.1:18780/ ，拥有本机管理员能力，不要代理到公网。仅查看快照使用 18779。使用本人有权限的在线 OP 角色和 WorldEdit 7.3.8 木斧，在同一维度左击、右击对角，包含地表、入口外净空和足够高度。可用 WorldEdit 的 //expand 100 up 增加上方范围。预览只发给申请人，复杂项目的游戏投影可能被抽样。现场页另外支持全量预览。

```text
/wish we 研究 依山傍水设计一栋木结构民居，主入口望向河面
/wish preview
/wish build
/wish progress
/wish undo
```

- we 可写作 selected。明确输入 auto 才会在规划后自动施工。游戏与网页都有独立确认和撤销流程，用提交任务的同一端操作。
- 研究前缀或 ARCHIVOX_RESEARCH=1 启用独立联网检索，来源、假设和设计建议归档为 research-*.json 并传给生成和评审模型。搜索和模型调用会发送需求，请勿放入秘密。普通设计模型不开放搜索。建筑规范、消防和采光建议仅用于游戏，不作为现实合规结论。
- 单体方案写入依景、临水、靠山等要求后，在扫描区域比较四个朝向的视域、水岸距离、背坡、入口净空、地基和障碍。可加“正门朝东”等固定要求。初始设计以北侧中点为入口，旋转时一同变换轴向、楼梯和连接状态。保留地表时只补地基，强起伏、受保护、无法落脚的地块可能无解。地形雕刻另需 terrain 授权。
- 游戏或网页愿望可直接写“复建还愿教堂”，在没有干扰的平地上还原本次优胜版。示例为 /wish we 复建还愿教堂。可追加空格和“依景临水”。含前庭需至少 65×109 格和地表上 99 格净空，建议 96×112×128 的 XYZ 选区。入口规划需要额外余地。超出 128 区块、2,097,152 格体积或 98,304 格变更会拒绝。大任务由桥接逐 tick 执行，尚不支持任意多区域原子提交。
- 仅接入九种已验证的 Yuushya 和 Macaw’s Paths 静态装饰块。服务端 palette 返回可用 ID。动态模型、方块实体、任意 NBT 和 FramedBlocks 伪装数据未开放。

## 单独重跑建筑研究、实拍与渲染

在仓库根目录运行以下命令。图片路径使用自己的本地参考图。拍摄服与 dx-server 不能同时占用 25590 端口。

```powershell
./client-camera/run-studio.ps1 -Votive -Reference C:\pictures\church.jpg -Test -Blender
```

实验服使用独立超平坦世界，保存赢家和实拍，不会编辑原客户端存档。先以 1 格约 1 米重建北向双塔，模型拟合材质，按实拍调整窗花、灯具和内饰等参数。形体由专用程序生成，普通愿望仍使用自由设计。四机位复评三版后拍七张定点和最多八张巡拍照片。巡拍在空旷场地假设下计算外景视锥，从室内中心视线和侧向遮挡挑选机位。超出渲染距离、背后有山或狭小夹层时不能保证覆盖。Blender 细节见[渲染说明](blender/README.md)。

实验使用[Thomas Ledl 的教堂照片](https://commons.wikimedia.org/wiki/File:Votivkirche,_Wien,_2024.jpg)（CC BY-SA 4.0）。[维也纳教区](https://www.erzdioezese-wien.at/unit/virc/de/sehenswuerdigkeiten/standorte/article/76639.html)记载塔高 99 米，[建筑资料](https://en.wikipedia.org/wiki/Votivkirche,_Vienna)记载长 85 米、宽 55 米。外挑饰件、家具、精确跨距和朝向按游戏场地调整。

## 本地回归

使用 --votive --listen 启动 studio.mjs 及独立 AxCamera 后，在 dx-studio/run.json 逐次放入单个对象，等待上一步结束。以下固定测试只用于空白、单人、回环拍摄服。木斧用例临时授予测试角色权限并在结束时收回。

- {"axe":true} 用原版交互包实际选点，固定庭院验证预览、建造和撤销。
- {"axe":true,"web":true} 复用选区，检查 18780 工作台的真实模型、施工与撤销。
- {"axe":true,"shore":true} 在独立空地构造坡岸和水面，测试依景旋转并撤销。
- {"stop":true} 正常保存退出。
