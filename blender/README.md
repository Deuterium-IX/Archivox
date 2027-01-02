# 客户端快照到 Blender

需要本机 Blender 4.5 和 Java 1.21.1 客户端 JAR。以下命令从仓库上级目录执行，路径沿用本地 Deuterium IX 副本布局。

```powershell
& ./ax-tools/blender-4.5.3-windows-x64/blender.exe -b --factory-startup -t 6 --python-exit-code 1 -P Archivox/blender/render.py -- --jar 'Deuterium IX/.minecraft/versions/DeuteriumIX-Dev/DeuteriumIX-Dev.jar' --input gallery/site.json --origin 14 -60 10 --out gallery/render --size 2560 --samples 20 --save --views cover nave dusk front altar loft
```

第二版双塔教堂使用独立的机位和吊灯补光。该快照已保存原点坐标。

```powershell
& ./ax-tools/blender-4.5.3-windows-x64/blender.exe -b --factory-startup -t 6 --python-exit-code 1 -P Archivox/blender/render.py -- --jar 'Deuterium IX/.minecraft/versions/DeuteriumIX-Dev/DeuteriumIX-Dev.jar' --mods 'Deuterium IX/.minecraft/mods' --preset cathedral2 --input gallery-v2/site.json --out gallery-v2/render --size 2560 --samples 20 --save --views cover nave dusk front altar loft transept
```

- `--mods` 只读取该目录下 Yuushya 和 Macaw’s Paths 的静态 JSON 模型与 PNG 纹理，不执行 JAR。包含蜂巢和菱形铺路的薄层几何。清单 assets 记录使用的资源包，textures 仅列可见面的材质。
- 输入为已回读的选区 JSON，blocks 的每行依次为 x、y、z 和完整方块状态。origin 可直接写在 JSON 中，优先于命令行参数，默认零坐标。默认机位针对第一版 51×75 地块的大教堂。其他尺寸请使用 `--views custom --pose X Y Z TX TY TZ LENS`，相机坐标与目标坐标按相对 origin 的 Minecraft XYZ 填写，镜头焦距以毫米为单位。
- 渲染器读取本机原版资源中的 blockstates、模型继承关系、分件、朝向及纹理。按外露面构建网格，保留原版像素纹理。透明、玻璃透光、灯具亮度和草叶着色采用 Cycles 材质近似。背景为程序化天空与超平坦地面延伸，未写入存档。无法识别的方块以石块替代，在 manifest.json 的 fallback 中列明。该脚本不加载模组动态模型或游戏光影包。
- 默认尝试 GPU，`--cpu` 强制 CPU。可用 `--size 640 --samples 4` 试构图。高清 PNG 另存宽度 1100 的预览。manifest.json 记录输入 SHA-256、机位、采样、模型回退和分辨率。可选的 site.blend 保存首个机位的灯光与曝光、所有相机和打包材质，含本地游戏资产，请勿上传到仓库。
- 对同一存档的实际游戏截图，可看 gallery 目录下的实拍帧。Blender 使用独立照明和材质设置，不代表客户端的帧率或夜间能见度。

## 山湖城堡

完整施工并执行全量 verify 后，用 `alpine.py` 将地表快照、施工计划、回读结果和逐批避让日志合并。未施工的方案预览可跳过第一条命令，改用 `--input alpine/scene.json`。两者都只保留周围地形的表层，不能用于恢复游戏存档。

```powershell
& ./ax-tools/blender-4.5.3-windows-x64/4.5/python/bin/python.exe Archivox/blender/alpine.py alpine
& ./ax-tools/blender-4.5.3-windows-x64/blender.exe -b --factory-startup -t 6 --python-exit-code 1 -P Archivox/blender/render.py -- --jar 'Deuterium IX/.minecraft/versions/DeuteriumIX-Dev/DeuteriumIX-Dev.jar' --mods 'Deuterium IX/.minecraft/mods' --preset alpine --angles alpine/angles.json --input alpine/scene-built.json --out alpine/render --size 2560 --samples 20 --save --gpu-denoise --views hall dining cover aerial
```

机位表是含 `label,x,y,z,yaw,pitch` 的对象数组。坐标为 Minecraft 脚部位置，渲染时增加 1.62 格眼高。封面与俯瞰机位在“对岸看主堡”和“山湖鸟瞰”的基础上退后取景。“大宴会厅”和“宴席家具”使用原坐标、补光与独立焦距。场景使用扫描范围内的地表，边缘增加雾效，湖面下方 Y=60.99 有一层暗色遮光板遮住地表薄壳的漏光。

家具按 Another Furniture 静态部件组装，方块状态未记录的变体、植被生长阶段等取默认值。FramedBlocks 的斜坡和面板按朝向、上下半部重建几何，读取 `camo` 对应的原版材质。清单中的 faces 包括斜坡三角面。此工具没有运行模组的动态渲染器。
