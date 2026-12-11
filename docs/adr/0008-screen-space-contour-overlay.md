# 等高线改为屏幕空间矢量图层

Terrarium 原生最大 z15，旧等高线层把等高线画进 256px Canvas 后作为瓦片交给 Leaflet；z16–18 时整张瓦片被放大 2–8 倍，线宽补偿无法恢复抗锯齿，且主曲线描边会膨胀到约 9 屏幕像素。我们改为按当前视口生成屏幕空间等高线：DEM 取 `min(15, floor(mapZoom))`，拼接视口所需瓦片，双线性采样到 CSS 像素网格并做轻微 4 邻域平滑，在 Worker 中运行 marching squares 并按 DPR 绘制，最后作为 `L.ImageOverlay` 放进独立的 `contourPane`。线宽、字号和标注都以屏幕像素定义，Leaflet 只在手势中平移/缩放已有图像，不再放大 256px 等高线瓦片。

**Considered Options:** 继续使用瓦片栅格但按 DPR 生成 512px 或更大 Canvas，仍会在更高 zoom 过采样，标注仍按瓦片烘焙并可能出现接缝；迁移到 MapLibre GL + `maplibre-contour` 的清晰度最好，但需要迁移或双栈共存现有 Leaflet 编辑层，成本高于本次 2D 需求；换 OpenTopoMap 等预生成栅格底图在 z18 仍会放大，且样式/间隔不可控。

**Consequences:** 等高线在 pan/zoom 结束后重算，几何只做内存缓存；DEM 瓦片仍走 IndexedDB 缓存。Terrarium 多数地区底层为 30m DEM，因此 z18 的清晰只是屏幕空间清晰，不会增加真实地形细节。
