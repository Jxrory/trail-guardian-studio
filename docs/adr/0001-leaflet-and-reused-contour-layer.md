# 沿用 Leaflet 并移植旧版等高线生成器

野径工坊的地图引擎继续使用 Leaflet 1.9，并直接移植旧 Web 版 `trail-guardian-web` 的 Canvas 等高线层、Esri 瓦片配置与 IndexedDB 瓦片缓存；项目升级为 React 19 + TypeScript + Vite 7。

旧版 297 行的 `contourTileLayer.js` 已经验证了 Terrarium 解码、随缩放抽稀、主曲线高亮和高程标注，是本项目最难重写的资产。我们在新编辑器里需要的轨道渲染、命中测试和选区都是自绘 Canvas 覆盖层，Leaflet 的 `latLngToContainerPoint` 与图层栈已足够支撑 5k–30k 点级别轨迹。

**Considered Options:** MapLibre GL JS + `maplibre-contour` 能获得更顺滑的 GPU 渲染和未来 3D 地形，但必须重写等高线生成并替换瓦片缓存；只有当单图层超过约 50k 点或需要 3D 地形时才值得迁移。

**Consequences:** 没有 3D 地形；超大轨迹依赖按缩放级别简化；`track-core` 保持与地图引擎无关，为将来迁移保留余地。
