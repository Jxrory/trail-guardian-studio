# 沿用 Leaflet 作为地图引擎

野径工坊的地图引擎继续使用 Leaflet 1.9.4，并沿用旧 Web 版 `trail-guardian-web` 的 Esri 瓦片配置与 IndexedDB 瓦片缓存；项目升级为 React 19 + TypeScript + Vite 7。编辑器的轨迹渲染、命中测试和选区是自绘 Canvas 覆盖层，Leaflet 的 `latLngToContainerPoint` 与图层栈已足够支撑 5k–30k 点级别轨迹。

等高线层不再沿用旧版的 256px Canvas 瓦片实现；它在 z16–18 会被 Leaflet 放大 2–8 倍。新的屏幕空间矢量等高线方案见 ADR 0008。

**Considered Options:** MapLibre GL JS + `maplibre-contour` 能获得更顺滑的 GPU 渲染和未来 3D 地形，但必须重写等高线生成并替换瓦片缓存；只有当单图层超过约 50k 点或需要 3D 地形时才值得迁移。

**Consequences:** 没有 3D 地形；超大轨迹依赖按缩放级别简化；`track-core` 保持与地图引擎无关，为将来迁移保留余地。编辑地图关闭缩放过渡动画（`zoomAnimation: false`）：Canvas 与等高线本就按视口重绘，动画只产生缩放伪影，且 Leaflet 的缩放结束定时器会在 `map.remove()` 之后继续执行并抛错。
