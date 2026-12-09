# 野径工坊 · TrailGuardian Studio

桌面浏览器的轨迹规划与编辑工作台：叠加他人轨迹、截取片段、修正自己的记录、手绘新线路，导出与 TrailGuardian Android 兼容的 GPX。

当前状态：**产品文档评审中，尚未开始编码。**

## 文档

- [产品规格](docs/product/PRODUCT_SPEC.md)：场景、数据模型、图层、编辑、导入导出、验收标准
- [术语表](GLOSSARY.md)：规划文档、轨迹图层、选段、区间删除等
- 架构决策：
  - [0001 沿用 Leaflet 并移植旧版等高线](docs/adr/0001-leaflet-and-reused-contour-layer.md)
  - [0002 自研 track-core 与统一撤销栈](docs/adr/0002-track-core-with-unified-undo.md)
  - [0003 纯本地静态站与 GPX 交换](docs/adr/0003-local-first-static-gpx-interchange.md)
  - [0004 Photoshop 式轨迹图层栈](docs/adr/0004-photoshop-style-track-layers.md)

## 参考项目

- `../trail-guardian-web`：已废弃的记录型 Web/PWA 1.0.0，仅作参考。等高线生成、Esri 瓦片配置、瓦片缓存与 GPX 解析从该项目移植。
- `../trail-guardian-android`：Android 端实现基线；GPX 方言、坐标基准与标注点类型以它为准。

## 下一步

1. 评审并确认产品文档。
2. `/to-spec` 拆分为实现规格，`/to-tickets` 生成可执行票据。
3. 按票实现，每个票据走 TDD 与代码评审。
