# 湖山堡 · Deuterium IX

从 [山湖方案室](http://127.0.0.1:18780/) 查看施工前地形、模型体量、已施工建筑和离线道路返修。重启使用 studio-web/Archivox-Studio.cmd。工作台仅监听回环，请在受信任的本机使用。

## 先看场地

- 本机工程放在仓库同级 alpine。选择原地形时读取 dx-alpine/lake-pristine/region 的 256 × 256 地表和树冠。只显示浅表，不含洞穴和完整方块实体。旧版地形图生成时流水还在扩散，方案室改读已保存的施工前副本。
- 在 Codex 内描述要求，由 Codex 调用 terrain.mjs 的 propose。已登录的 Codex CLI 接收愿望、场地图、8 格高程采样和上版草模及问题，返回路网控制点与建筑体量。服务端按逐格地面投影，在局部寻找高差不超过一格的绕道。绿色表示道路中心线，红色表示相邻高差超过一格。体量报告列出高差、占水、重叠。下一次生成会更新 massing.json。
- 草模是重新设计的第一步，尚不能直接变成带内饰的施工图。旧城堡来自 castle.mjs 独立生成器。现有城堡预览叠加施工回执和浅表地形，实拍对照才是客户端实际画面。道路预览基于该城堡的固定坐标。按两格净空和台阶半格高差检查，未模拟动态碰撞。四个项目视图均不能直接施工。
- [实时选区](studio-web/README.md)只读导入 WorldEdit 长方体，独立于山湖历史工程。

## 复现实验

使用 Node 24、pnpm 安装依赖、Java 21、NeoForge 21.1.248 和本地 Deuterium IX，安装本仓库桥接模组。整合包、地图和模型账户均不随仓库提供。以下脚本从仓库根目录以 node packages/live-agent/脚本名 运行。

1. 仅在全新独立副本 dx-alpine 使用 alpine.mjs。服务器需自行同意 EULA，按启动器校验设置单人回环、旁观、端口 25590、普通地形，使用种子 24406811913，关闭结构，建立 local.hosts。桥接端口 18778。程序会修改该测试世界的时间和随机刻并强加载区块。
2. 将单个 JSON 任务放入 dx-alpine/task.json，等 ALPINE_DONE 后再发下一项。用 `{"flush":true}` 生成区块，等存盘完成，发 `{"stop":true}`，进程退出后复制 alpine-lake 为 lake-pristine。创建空的同级 alpine 输出目录。
3. 依次运行 anvil-map.mjs、alpine-design.mjs、alpine-scene.mjs、clearance.mjs。方案固定西向，设计区 224 × 224。检查 prune.json 和 conflicts.json。可用 alpine-design.mjs --check 验证复现性。
4. 重启测试服，发 `{"check":true}` 做材料放置和撤销测试。仅本次自然地形测试使用 `{"prune":true}` 清理相交植被，`{"moveWildlife":true}` 移开范围内非玩家生物。这两步不在施工撤销内，保留原始副本。禁止对已有玩家建筑使用这两个任务。
5. 先发 `{"action":"simulate"}`。人工核查后才发 `{"action":"build","limit":1}`，再发 `{"action":"build"}` 续建。用 `{"action":"verify"}` 全量回读。mega.mjs 支持带 min/max 的 region 局部核查和补缺，按计划指纹与回执恢复。不得跨存档复用 job。仅在专用无人操作摄影客户端使用 photos 任务。
6. 存盘后运行 alpine-audit.mjs 比较 Y 48 至 319 的原有非空气方块种类和水源，生成 built.json。运行 alpine-overlay.mjs 生成回执视图和道路方案。后者不改游戏。执行 pnpm test:live 和 node --test studio-web/*.test.mjs。

本次已施工 19 批 134744 格，避让 478 格流水。回读针对已写入方块。道路需要独立验收。房屋家具与 FramedBlocks 贴面采用有限白名单，camo 为桥接语法。
