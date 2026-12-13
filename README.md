# 野径工坊 · TrailGuardian Studio

桌面浏览器的轨迹规划与编辑工作台：叠加他人轨迹、截取片段、修正自己的记录、手绘新线路，导出与 TrailGuardian Android 兼容的 GPX。

当前版本：**2.0.0**（见 [`VERSION`](./VERSION)，变更记录见 [`CHANGELOG.md`](./CHANGELOG.md)）。单测、Playwright 验收与生产构建通过。

## 功能

- 规划文档列表：新建、打开、重命名、复制、删除；IndexedDB 自动保存与恢复；单文档与全量备份
- 图层组：分组显隐/锁定/透明度、批量操作、搜索
- 路径与行程段：重命名、显隐、锁定、排序、按天编排
- 行程统计：距离/爬升/下降/预计耗时、配速设置
- 端点连接：自动方向、分级确认、闭合环、DEM 插值、断点查找
- 回收站：文档与图层 30 天恢复，撤销/重做联动
- 多标签页：单写者只读保护与显式接管
- 历史版本：自动快照（最多 10 个）与手动带备注版本（最多 50 个），可恢复、导出单个版本
- 轨迹图层栈：显隐、锁定、不透明度、拖拽排序、重命名、颜色、整体复制、删除、缩放到图层
- 地图：Esri 卫星影像、地名注记、本地生成的等高线，三者独立开关；卫星关闭时深色底
- 导入：GPX / KML、多文件、多 `trk`/`trkseg`、`wpt`、导入预览、身份、拆分、坐标纠偏
- 编辑：顶点/区间/框选/套索、区间删除（直线连接）、拖动/插入/删除顶点、分割、反向、简化、合并相接路径
- 绘制：点击连线、自由手绘、DEM 海拔采样、从路径头/尾续画、从内部点新起路径、端点相接自动合并
- 截取与复制：跨图层选段复制、粘贴为新路径、端点相接才合并、路径检查与多路径导出提醒
- 路径颜色：同一图层内每条路径独立配色，可手动改色，仅编辑器可见
- 标注点：新增、编辑、拖拽、删除、分组列表，固定五类
- 高程剖面：距离-海拔图，悬停/定位、刷选删除、与地图选区双向联动
- 导出：路径级选择与排序、每层/合并/按行程段/按路径 ZIP、文件名模板、`rte`、标注点/海拔/时间选项；Android 兼容提示

## 快速开始

需要 fnm 与 Node.js 26 LTS（仓库内 `.node-version` 固定为 `26.15.0`）：

```bash
fnm install --lts
fnm use
pnpm install
pnpm dev        # http://localhost:5173
```

首次运行 Playwright 需要浏览器：

```bash
pnpm exec playwright install chromium
```

## 检查

```bash
pnpm typecheck
pnpm test       # Vitest：domain / gpx / export / contour / 50k smoke
pnpm e2e        # Playwright：地图、导入、图层、编辑、复制粘贴、绘制、POI、剖面、导出、备份、历史版本
pnpm build
```

## 结构

```
src/
├── domain/        # 纯 TypeScript 领域模型、轨迹编辑、导入映射、GPX 方言
├── io/            # GPX/KML 解析与序列化、导出与 ZIP、下载
├── map/           # Leaflet 地图、等高线、瓦片缓存、轨迹 Canvas、交互
├── persistence/   # IndexedDB 文档 / 设置 / 瓦片
├── store/         # Zustand 编辑器与会话状态、统一撤销栈
└── ui/            # 文档列表、编辑器、图层面板、对话框、剖面
```

## 文档

- [产品规格](docs/product/PRODUCT_SPEC.md)
- [v2 路线图](docs/product/ROADMAP.md)
- [术语表](GLOSSARY.md)
- 架构决策：[docs/adr](docs/adr/)
- 实现规格与票据：v1 [.scratch/v1-planning-editor](.scratch/v1-planning-editor)；v2.0 [.scratch/v2-planning-itinerary](.scratch/v2-planning-itinerary)

## 参考项目

- `../trail-guardian-web`：已废弃的记录型 Web/PWA 1.0.0。Esri 瓦片配置、瓦片缓存与 GPX 方言从该项目移植；等高线算法已重写为屏幕空间矢量层（见 ADR 0008）。
- `../trail-guardian-android`：Android 端基线；GPX 方言、WGS84 基准与标注点类型以它为准。
