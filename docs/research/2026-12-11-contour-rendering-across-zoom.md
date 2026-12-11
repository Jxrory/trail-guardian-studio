# 等高线跨缩放渲染调研（2026-12-11）

> 目的：对比主流户外/地图产品如何处理等高线，评估 TrailGuardian 当前
> “Leaflet + Terrarium PNG + 每瓦片 Canvas 等高线” 架构的模糊问题。
> 只记录事实与可验证推断；不包含代码改动。
>
> 后续：本次结论已落地为 [ADR 0008](../adr/0008-screen-space-contour-overlay.md)：
> 等高线改为按视口生成的屏幕空间矢量图层，不再使用 256px 等高线瓦片。

## 结论先行

主流产品大致分两派：

1. **预生成多尺度栅格底图/叠加层**（Gaia GPS、Outdooractive、CalTopo 屏上瓦片）：
   等高线烘焙进每个缩放级别的瓦片。清晰度靠“更高分辨率瓦片 + 更高缩放级别重渲染”维持；
   线宽和标注是烘焙的，不能真正屏幕空间恒定。
2. **矢量/客户端渲染**（OsmAnd、Garmin IMG、AllTrails/Mapbox、maplibre-contour）：
   等高线是矢量线，由渲染器在屏幕分辨率下绘制。线宽、标注天然屏幕空间恒定，缩放后仍清晰；
   等高线间隔/密度由样式或用户设置按缩放级别控制。

TrailGuardian 当前属于第 1 派，但只生成 **256 px** 瓦片、DEM 原生缩放只到 **z15**，
却允许显示到 **z18**，且未按 devicePixelRatio 渲染。因此 z16+ 和 Retina 屏上的模糊是结构性的，
`1/zoomScale` 只能让线“看起来一样粗”，不能恢复被放大后的分辨率。

## 对比表

| 产品 | 等高线来源 / 渲染方式 | 是否按缩放切换间隔/LOD | 线宽/标注是否屏幕空间恒定 | 预生成底图 vs 实时叠加 | 高倍缩放已知限制 | 置信度 |
|---|---|---|---|---|---|---|
| **CalTopo** | 服务端 Mapnik/PostGIS 从矢量数据渲染成栅格瓦片；等高线是透明叠加层。2011 年文章明确称其为 “vector data drawn on a transparent background”。 | 是。MapBuilder 按缩放级别定制渲染；40 ft 等高线层在 z16 以上曾出现像素化，后用 MapBuilder 数据重做以保持清晰。 | 每个缩放级别重新渲染，离散级别上可调线宽；标注烘焙进瓦片，连续缩放时仍会缩放。 | 预生成瓦片；等高线是可开关的叠加层，不是浏览器实时从 DEM 生成。 | 旧 40 ft 层 z16+ 像素化；Retina 用 512 px 瓦片（由下一级 4 张瓦片拼合）改善，但仍是栅格。 | 高（官方博客原文） |
| **Gaia GPS** | 官方技术说明：“Most of the maps in Gaia GPS are raster maps cut into tiles… often different images for different zoom levels.” Gaia Topo 是预生成栅格底图，等高线烘焙其中。 | 是，栅格金字塔每个级别一套图；具体等高距未在帮助文档中给出。 | 否。线宽/标注烘焙；清晰度取决于该级别瓦片原生分辨率。 | 预生成底图；没有“从 DEM 实时生成等高线”的官方说明。 | 受底图 max zoom 与瓦片分辨率限制；高倍缩放是放大栅格。 | 高（栅格瓦片）；中（等高距） |
| **AllTrails** | AllTrails 自有地图包含 “contour lines, hill shading…”，地图数据来自 Mapbox + OpenStreetMap。Mapbox 通常为矢量瓦片 + GL 渲染，故推断为矢量渲染。 | 未公开。Mapbox 样式通常按 zoom 设置线宽/可见性；无官方等高距说明。 | 推断是：GL 矢量线宽/文字以屏幕像素计。 | 预生成矢量瓦片底图/样式；不是客户端 DEM 生成。 | 官方未说明；矢量渲染在高倍缩放下通常保持清晰。 | 中（官方确认有等高线+Mapbox；矢量渲染为推断） |
| **Outdooractive** | 官方地图说明称地图含 “slope gradients, contour lines, and trails”，并 “automatically adapt to the desired zoom level”；同时提供 Swisstopo/OS/IGN/USGS 等官方地形图系列。 | 是，按缩放级别切换地图系列/细节。 | 官方未说明；预生成地图系列通常线宽/标注随级别烘焙。 | 预生成多尺度地图（官方地形图为栅格；自有 Outdooractive Map 渲染格式未确认）。 | 受各官方地图系列原生比例尺/最大缩放限制。 | 高（含等高线、随缩放适配）；中（渲染格式） |
| **OsmAnd** | 等高线插件基于 SRTM/ASTER 高程数据，按区域下载；OsmAnd 用本机矢量渲染器绘制。官方帮助称其为 “terrain contour lines data provider”。 | 是。用户可设置最小缩放、颜色方案、**线宽**和**密度**；放大后可看到线上高度数字。 | 是（矢量渲染）：线宽/文字按屏幕像素绘制；用户可调线宽。 | 下载离线高程/等高线数据，本机矢量渲染；不是栅格底图烘焙。 | 受下载数据覆盖与密度设置限制；矢量线在高倍缩放下保持清晰。 | 高（官方帮助）；中（“矢量渲染器”为 OsmAnd 架构通识） |
| **Locus Map** | 已知 LoMaps 为矢量地图，另有等高线叠加功能；但官方文档在本环境被反爬拦截（HTTP 466），未能核验具体实现。 | 未核验。 | 推断矢量渲染下为屏幕空间恒定。 | 推断为矢量地图 + 可选等高线叠加。 | 未核验。 | 低（推断，未取得官方原文） |
| **Garmin / BaseCamp** | Garmin TopoActive 为 Garmin IMG 地图产品；Garmin IMG 为设备端矢量地图格式（行业通识）。官方产品页只确认产品，不说明渲染细节。 | 等高距随具体地图产品/比例尺而定；未在可访问页面核验。 | 推断是：设备端矢量渲染，线宽/标注屏幕空间。 | 预生成矢量地图文件，设备端渲染；不是实时 DEM 生成。 | 受地图产品比例尺与设备渲染限制；未核验。 | 低（产品存在为高；矢量/间隔为推断） |
| **Komoot** | 官方 “Map Layers” 仅列出 Default、Satellite、OpenStreetMap、OpenCycleMap；未记录专门等高线层。默认地图强调 terrain/paths/roads 的平衡。 | 未记录。 | 未记录。 | 预生成底图样式；无等高线叠加说明。 | 不适用（没有可核验的等高线功能）。 | 高（官方图层列表）；不代表默认图完全没有地形阴影 |
| **maplibre-contour（技术参考）** | 浏览器内从 `raster-dem`（支持 Terrarium）实时生成 **vector tiles**；计算可放 Web Worker；MapLibre 按普通矢量瓦片渲染。 | 是。`thresholds` 按 zoom 配置 `[minor, major]` 等高距，例如 z11 [200,1000]、z14 [50,200]。 | 是。MapLibre `line-width` 为屏幕像素，`text-size` 为像素；标注沿 line placement。 | 实时客户端生成叠加层；同一 DEM 也可同时用于 hillshade。 | DEM `maxzoom` 有限，但矢量瓦片可 overzoom；线条不会因瓦片放大而模糊。 | 高（官方 README + 源码说明） |
| **TrailGuardian（当前）** | Leaflet `GridLayer` 每瓦片 256 px Canvas，从 Terrarium PNG 解码 DEM，marching squares 生成线段，输出透明 Canvas 瓦片。 | 是。`contourIntervalForZoom`: z<10=500, z10–11=200, z12–13=100, z≥14=50；单瓦片最多 36 条，超出则翻倍间隔。 | 部分补偿：`width=1.3/zoomScale`、label `10/zoomScale`，但仍是栅格；放大后抗锯齿被拉伸。 | 实时从 DEM 生成栅格叠加层。 | `maxNativeZoom=15`、`maxZoom=18`；z16–18 为 2–8 倍栅格放大；未按 devicePixelRatio 渲染，Retina 也会放大 256 px。 | 高（本仓库代码） |

## 对 TrailGuardian 的直接含义

- 模糊不是 marching squares 算法本身，而是 **几何被栅格化进 256 px 瓦片后再被 Leaflet 放大**。
- 当前 `zoomScale` 补偿只改变绘制时的线宽/字号，让放大后的视觉宽度接近恒定；
  但瓦片像素已经被拉伸，边缘和标注的抗锯齿无法恢复。
- 每个瓦片独立生成标注，跨瓦片会出现重复/断裂/旋转不一致；瓦片边缘还可能因裁剪出现接缝。
- 与 CalTopo 的旧方案相同：CalTopo 在 z16+ 也遇到 “pixellated lines”，其修复不是继续放大栅格，
  而是改用 MapBuilder 矢量数据按更高级别重渲染，并提供 512 px Retina 瓦片。
- 真正“任意缩放都清晰 + 线宽/标注屏幕空间恒定”的方案，必须把等高线几何从瓦片栅格中解耦，
  在屏幕空间用矢量渲染（OsmAnd/Garmin/AllTrails 路线），或至少用 maplibre-contour 式的
  “DEM → 矢量瓦片 → GL 渲染”。

## 可选修复方向（仅供决策，不是建议直接实施）

1. **短期/低改动**：保持 Leaflet + 栅格，但
   - 按 `devicePixelRatio` 生成 512 px（或 2×）Canvas；
   - 不用 `maxNativeZoom` 把 z16–18 放大 2–8 倍，改为在更高 zoom 重新采样/重生成，或限制显示缩放；
   - 等高线随当前 zoom 重新生成，而不是只按 tile zoom。
   这能明显改善，但不能做到连续缩放完全清晰，标注仍是烘焙的。
2. **中期/结构修复**：保留 Leaflet，把等高线生成为**地理坐标矢量线段**（每瓦片缓存），
   用 `L.Canvas`/自定义 Canvas 叠加层按当前缩放和 DPR 重绘；线宽、字号用屏幕像素。
   需要解决：跨瓦片接缝、标注碰撞、缩放动画期间的重绘成本。
3. **彻底/换渲染栈**：MapLibre GL + `maplibre-contour`（Terrarium → 浏览器矢量瓦片 → GL line/symbol）。
   最接近 OsmAnd/AllTrails 的效果，但要把现有 Leaflet 编辑层/交互迁移或双栈共存，成本最高。

## 来源

- CalTopo, “Summer Layer Update” (2017-07-30): https://blog.caltopo.com/2017/07/30/summer-layer-update/
  - 关键原文：40′ 等高线层改用 MapBuilder 数据，“instead of the pixellated lines that used to exist when going past zoom level 16”。
- CalTopo, “MapBuilder: It’s Back And Better Than Ever” (2017-04-17): https://blog.caltopo.com/2017/04/17/mapbuilder-its-back-and-better-than-ever/
  - MapBuilder 为 Python/Mapnik/PostGIS；Retina/HiDPI 512 px 瓦片由下一级 4 张瓦片拼合。
- CalTopo, “Introducing the 40′ Contour Layer” (2011-12-10): https://blog.caltopo.com/2011/12/10/introducing-the-40-contour-layer/
  - 等高线为 “vector data drawn on a transparent background” 的叠加层。
- Gaia GPS, “How Do Maps Work in Gaia GPS?”: https://help.gaiagps.com/hc/en-us/articles/115003523787-How-Do-Maps-Work-in-Gaia-GPS
  - “Most of the maps in Gaia GPS are raster maps cut into tiles… different images for different zoom levels.”
- Gaia GPS, “What maps are included in Gaia GPS?”: https://help.gaiagps.com/hc/en-us/articles/115003524587-What-maps-are-included-in-Gaia-GPS
- AllTrails, “AllTrails map types, overlays, and details”: https://support.alltrails.com/hc/en-us/articles/37228180990228-AllTrails-map-types-overlays-and-details
  - AllTrails 地图含 contour lines、hill shading；Terrain 类型含等高线与高程。
- AllTrails, “AllTrails map legend”: https://support.alltrails.com/hc/en-us/articles/11555324555924-AllTrails-map-legend
  - “uses data from Mapbox and OpenStreetMap”。
- Outdooractive, “Map information”: https://www.outdooractive.com/en/map-information.html
  - 含 slope gradients、contour lines、trails；“automatically adapt to the desired zoom level”。
- OsmAnd, “Contour lines maps and Terrain” (official feature article): https://osmand.net/features/contour-lines-plugin
  - 源文件（可核验）：https://github.com/osmandapp/osmandapp.github.io/blob/master/website/feature_articles/contour-lines-plugin.html
  - SRTM/ASTER 数据；可设置最小缩放、颜色方案、线宽、密度。
- Komoot, “Map Layers”: https://support.komoot.com/hc/en-us/articles/10194649347098-Map-Layers
  - 图层列表未包含专门等高线层。
- Garmin, “TopoActive Maps” product page: https://www.garmin.com/en-US/p/730831/
  - 仅确认产品与地图类别；渲染格式未在页面说明。
- maplibre-contour, official README: https://github.com/onthegomap/maplibre-contour
  - 浏览器内从 raster-dem 生成矢量瓦片；`thresholds` 按 zoom；MapLibre line/symbol 渲染。
- MapLibre Style Spec, Line layer `line-width`: https://maplibre.org/maplibre-style-spec/layers/#line-width
  - 线宽为屏幕像素；`text-size` 同样为像素。
- Leaflet `GridLayer` `maxNativeZoom`: https://leafletjs.com/reference.html#gridlayer-maxnativezoom
  - 超过 native zoom 时 Leaflet 会放大瓦片图像。
- 本仓库：`trail-guardian-studio/src/map/contour.ts`（`TILE_SIZE=256`、`maxNativeZoom=15`、`maxZoom=18`、`zoomScale` 补偿、每瓦片标注）；`src/map/MapView.tsx`（ContourTileLayer 挂载）。

## 置信度说明

- **高**：官方文档/官方博客原文，或本仓库代码可直接核验。
- **中**：官方文档只确认功能/数据源，渲染架构由产品技术栈推断（已在表中标注“推断”）。
- **低**：官方页面不可访问或仅有行业通识；不应作为决策的唯一依据。

## 未能在时限内核验

- Locus Map 官方文档（`docs.locusmap.eu` / `docs.locusmap.app`）在本环境返回 HTTP 466 反爬页面。
- Garmin 官方技术说明/BaseCamp 帮助页未找到可直接访问的渲染细节页面；Garmin IMG 为矢量格式属于行业通识，非本次官方原文。
- CalTopo 当前各层的等高距（40 ft 之外的米制层、MapBuilder 各 zoom 的等高距）未逐一核验。
