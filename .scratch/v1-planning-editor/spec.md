## Problem Statement

户外爱好者在规划线路时，手里往往有多条来自他人的 GPX、自己历史记录导出的 GPX，以及需要补画的新线路。现有的记录型 Web 应用只能按“工作空间”管理自己的记录，无法把多条他人轨迹叠加、隐藏、截取，也无法在保留海拔和时间的前提下删掉走错的路段；等高线与卫星底图又绑在同一套移动端交互里，不适合桌面上的精细规划。结果是用户只能靠外部工具手工编辑 GPX，容易丢数据，也无法确认导出的轨迹能被 Android 端正确导入。

## Solution

野径工坊是一个纯本地的桌面 Web 工作台。用户以**规划文档**为单位，把每个来源的轨迹导入为一个**轨迹图层**（轨迹 + 标注点），像 Photoshop 一样显隐、锁定、调透明度、排序和整体复制；在任意图层上选段、截取、复制，粘贴进自己的计划图层；通过顶点级编辑和区间删除修正走错的路径；用点击连线或自由手绘补画新线路，并从 DEM 采样海拔；最后按图层单独导出或合并导出与 Android 兼容的 GPX。卫星影像与等高线可独立开关，卫星关闭时保留深色底与等高线。

## User Stories

### 文档与持久化

1. As a planner, I want a document list, so that I can keep several trips separate.
2. As a planner, I want to create a new document, so that I can start planning without importing anything first.
3. As a planner, I want to open a document and restore its last map view, so that I can continue where I stopped.
4. As a planner, I want my edits saved automatically, so that a refresh or crash does not lose work.
5. As a planner, I want to see the save state (saving/saved/failed), so that I know whether my work is safe.
6. As a planner, I want an explicit failure state when storage is full or blocked, so that I can export a backup instead of losing data.
7. As a planner, I want to rename, duplicate and delete documents, so that I can manage variants of the same trip.
8. As a planner, I want to see layer count, total points and last-modified time in the list, so that I can identify the right document.
9. As a planner, I want deleting a document to require confirmation, so that I do not lose a plan by accident.
10. As a planner, I want documents and files to stay in my browser, so that my location data is not uploaded anywhere.

### 图层

11. As a planner, I want each imported file to become one track layer, so that one person's track and POIs stay together.
12. As a planner, I want to choose to split a multi-track file into one layer per `trk`, so that I can handle track collections separately.
13. As a planner, I want imported layers to be locked by default, so that I cannot accidentally modify someone else's reference.
14. As a planner, I want to mark an import as “my track” so that my own recording is editable immediately.
15. As a planner, I want to hide and show layers, so that I can reduce clutter and compare selected tracks.
16. As a planner, I want to lock and unlock a layer, so that I can protect content and still edit it when needed.
17. As a planner, I want to change a layer's opacity, so that overlapping tracks remain distinguishable.
18. As a planner, I want to reorder layers by dragging, so that important tracks are drawn on top.
19. As a planner, I want to rename a layer, so that the panel reads like my own plan.
20. As a planner, I want to assign a color to a layer, so that I can tell tracks apart on satellite imagery.
21. As a planner, I want to duplicate a whole layer, so that I can reuse a reference as an editable starting point.
22. As a planner, I want a duplicated layer to be unlocked, so that I can edit it immediately.
23. As a planner, I want to delete a layer with confirmation, so that I can remove unrelated tracks.
24. As a planner, I want layer deletion and duplication to be undoable, so that a misclick is recoverable.
25. As a planner, I want an active layer with a clear highlight, so that I know where edits will land.
26. As a planner, I want to zoom to a layer, so that I can inspect a track quickly.
27. As a planner, I want points, distance, elevation gain and segment count per layer, so that I can judge a reference track before using it.
28. As a planner, I want POIs to belong to a layer, so that hiding a person's track also hides their waypoints.

### 导入

29. As a planner, I want to import GPX with `trk`/`trkseg`/`trkpt`, so that common exported tracks load correctly.
30. As a planner, I want multiple `trkseg` to remain separate segments, so that gaps in the source are preserved.
31. As a planner, I want to import `wpt` as POIs, so that water, camps and hazards from others are available.
32. As a planner, I want to import KML line and point features, so that older sources still work.
33. As a planner, I want to drag several files at once, so that comparing tracks is quick.
34. As a planner, I want an import preview with point count, segment count, POI count, time range and bounds, so that I know what I am adding.
35. As a planner, I want to choose reference vs my-track identity at import, so that locking matches my intent.
36. As a planner, I want a split-per-`trk` option, so that collections do not become one giant layer.
37. As a planner, I want to correct GCJ-02 or BD-09 coordinates at import, so that tracks line up with Esri imagery.
38. As a planner, I want invalid coordinates to be skipped and reported, so that one bad point does not reject the file.
39. As a planner, I want a POI-only file to create a layer with no track, so that waypoint collections are still usable.
40. As a planner, I want unsupported `rte` points to be reported, so that I know part of the file was ignored.

### 地图

41. As a planner, I want Esri satellite imagery as the base, so that I can plan on real terrain.
42. As a planner, I want a separate place-label overlay, so that I can keep names while hiding imagery.
43. As a planner, I want locally generated contour lines, so that I can read relief without another service.
44. As a planner, I want to toggle satellite and contours independently, so that I can focus on one layer at a time.
45. As a planner, I want a neutral dark background when satellite is off, so that contours remain readable.
46. As a planner, I want to adjust contour opacity, so that tracks stay visible over busy terrain.
47. As a planner, I want contour intervals to adapt to zoom, so that the map is not overcrowded when zoomed out.
48. As a planner, I want major contours highlighted with elevation labels, so that I can estimate height quickly.
49. As a planner, I want to see attribution, so that tile sources are credited.
50. As a planner, I want clear failure states for imagery or contours, so that I know whether to retry or continue editing.
51. As a planner, I want editing and export to work without network tiles, so that a connection problem does not block data work.
52. As a planner, I want cursor coordinates in WGS84, so that I can verify alignment.

### 编辑

53. As a planner, I want to select a vertex, so that I can act on a single point.
54. As a planner, I want Shift-click to select a continuous range, so that I can delete a wrong stretch.
55. As a planner, I want Ctrl/Cmd-click to add or remove individual vertices, so that I can clean scattered outliers.
56. As a planner, I want box selection, so that I can remove a cluster of bad points quickly.
57. As a planner, I want lasso selection, so that I can remove points inside an arbitrary area.
58. As a planner, I want the selected range highlighted, so that I can verify before deleting.
59. As a planner, I want range deletion to connect the two cut points with a straight line, so that the track stays continuous.
60. As a planner, I want deleting a head or tail range to truncate without a connector, so that the remaining track is clean.
61. As a planner, I want to drag a vertex, so that I can fix a small positional error.
62. As a planner, I want to insert a vertex on a segment, so that I can add shape detail without redrawing.
63. As a planner, I want inserted vertices to interpolate elevation and time, so that the profile stays coherent.
64. As a planner, I want to split a track into two layers, so that divergent routes can be managed separately.
65. As a planner, I want to reverse a track, so that I can plan the return direction.
66. As a planner, I want to simplify a track with a tolerance preview, so that I can reduce points without losing shape.
67. As a planner, I want to join adjacent segments within a layer, so that imported gaps can be repaired.
68. As a planner, I want to clear a layer's track while keeping its POIs, so that I can replan from the same waypoints.
69. As a planner, I want undo and redo across all edits, so that I can experiment safely.
70. As a planner, I want locked layers to reject edits with an unlock prompt, so that a reference cannot be changed by accident.

### 绘制

71. As a planner, I want to draw a route by clicking vertices, so that I can plan precisely.
72. As a planner, I want a live rubber-band line while drawing, so that I can see the shape before finishing.
73. As a planner, I want to finish with double-click, Enter or a button, and cancel with Esc, so that drawing feels predictable.
74. As a planner, I want freehand drawing with pointer drag, so that I can sketch a route quickly.
75. As a planner, I want freehand strokes simplified on release, so that the track does not contain hundreds of jitter points.
76. As a planner, I want drawn points to sample elevation from the DEM, so that a new plan has a profile.
77. As a planner, I want to disable DEM sampling, so that I can keep drawn points height-free.
78. As a planner, I want start/end snapping to existing endpoints and vertices, so that drawn links connect cleanly.
79. As a planner, I want to append a drawing to either end of the active track, so that I can extend an existing plan.
80. As a planner, I want one drawing job to be one undo step, so that Ctrl+Z does not rewind vertex by vertex.

### 截取与粘贴

81. As a planner, I want to select a range on a locked reference layer, so that I can reuse part of someone else's track.
82. As a planner, I want cut points to snap to vertices or fall between them with interpolation, so that I can cut exactly where I need.
83. As a planner, I want copied segments to keep elevation and time, so that the result stays faithful.
84. As a planner, I want paste to append to the active layer, so that assembling a plan is fast.
85. As a planner, I want paste to insert at a selected endpoint, so that I can build a connected route.
86. As a planner, I want paste to create a layer when none is active, so that the action never dead-ends.
87. As a planner, I want a distance warning when pasted pieces do not touch, so that I know a straight connector was added.
88. As a planner, I want each paste to be one undo step, so that assembly is reversible.

### 标注点

89. As a planner, I want to add a POI by clicking the map, so that I can mark water, camps, hazards and viewpoints.
90. As a planner, I want a form for type, name, note and elevation, so that the POI carries useful information.
91. As a planner, I want to edit an existing POI, so that I can correct its type or description.
92. As a planner, I want to drag a POI to adjust its position, so that I can place it precisely.
93. As a planner, I want to delete a POI with undo, so that mistakes are recoverable.
94. As a planner, I want a grouped POI list for the active layer, so that I can find and locate them.
95. As a planner, I want locked layers to prevent POI edits, so that reference data stays intact.
96. As a planner, I want POIs to fade with the layer opacity, so that hidden or faint layers behave consistently.

### 高程剖面

97. As a planner, I want a distance-elevation profile of the active layer, so that I can understand climb and descent.
98. As a planner, I want hovering the profile to show distance, elevation and time, so that I can inspect points.
99. As a planner, I want clicking the profile to locate the corresponding map position, so that I can jump between views.
100. As a planner, I want to brush a range on the profile and delete it, so that I can remove a wrong climb without hunting on the map.
101. As a planner, I want map selections to highlight on the profile and vice versa, so that both views stay in sync.
102. As a planner, I want a clear “no elevation data” state, so that missing `ele` is not mistaken for sea level.

### 导出

103. As a planner, I want to export a single layer, so that I can hand one track to Android as a target path.
104. As a planner, I want that export to include the layer's POIs by default, so that waypoints travel with the track.
105. As a planner, I want to merge several layers into one GPX, so that I can distribute a combined plan.
106. As a planner, I want to preview and reorder the merge order, so that the concatenation makes sense.
107. As a planner, I want multi-layer separate export packaged as a ZIP, so that the browser does not block multiple downloads.
108. As a planner, I want options to include or omit elevation and time, so that I can match the receiver.
109. As a planner, I want sane default filenames that I can edit, so that exports are identifiable.
110. As a planner, I want a preflight that reports empty tracks, invalid points and file size, so that I do not export garbage.
111. As a planner, I want a warning that Android flattens multiple `trk` into one track, so that merged exports are used knowingly.
112. As a planner, I want the exported GPX to match the Android dialect exactly, so that it imports without loss.
113. As a planner, I want to export locked reference layers too, so that I can share a source track.

### 质量与交互

114. As a planner, I want keyboard shortcuts for tools, delete, undo, copy and paste, so that I can work without menus.
115. As a planner, I want destructive actions to be confirmed or undoable, so that I cannot lose work irreversibly.
116. As a planner, I want empty states that tell me the next action, so that a new document is not a dead end.
117. As a planner, I want errors to say what happened and what to do, so that I can recover without guessing.
118. As a planner, I want a minimum window size message, so that I do not attempt precise editing in a cramped viewport.
119. As a planner, I want 50,000-point layers to stay interactive, so that large recorded tracks are usable.
120. As a planner, I want no telemetry and no uploads, so that my tracks remain private.

## Implementation Decisions

### Modules

- **`track-core`**：纯 TypeScript 领域模块，承载所有文档、图层、轨迹、标注点、选区与命令。不依赖 DOM、Leaflet、IndexedDB 或网络。UI 与地图只通过它的命令与选择器读写状态。
- **`track-io`**：GPX/KML 解析与 GPX 序列化。解析输出中间结构 `ImportedFile { tracks: ImportedTrack[], waypoints: PoiDraft[] }`，与图层映射策略分离，便于单测和分别演进。仅此模块使用 `DOMParser`。
- **`track-geo`**：距离、爬升、边界、切点插值、Douglas-Peucker、GCJ-02/BD-09 纠偏、Terrarium 解码与双线性采样。纯计算，可单测。
- **`editor-store`**：Zustand 状态容器，持有当前 `PlanDocument` 与派生态（统计、剖面数据、选区、剪贴板、保存状态），把 UI 动作翻译为 `track-core` 命令。
- **`map-adapter`**：Leaflet 地图组件与 Canvas 覆盖层。负责底图、等高线、轨迹渲染、屏幕空间命中测试、拖拽/框选/套索/绘制事件，把事件翻译成命令；不包含业务规则。
- **`persistence`**：IndexedDB 文档、设置与瓦片缓存；自动保存与配额错误处理。
- **`export`**：调用 `track-core` 的出图选择与 `track-io` 序列化，负责 ZIP 打包与下载。
- **`profile`**：Canvas 剖面图组件，读取派生的距离/海拔序列，与共享选区双向联动。

### Domain model and commands

- `PlanDocument` 持有有序 `TrackLayer[]`、`activeLayerId` 与视图状态。
- `TrackLayer` 持有一条 `Track`（`segments: TrackPoint[][]`）、`Poi[]`、`visible`、`locked`、`opacity`、`color` 与 `origin`（导入来源、纠偏状态）。
- 所有内容修改以命令表达：导入映射、图层增删改排、选区变更、区间删除、顶点移动/插入/删除、分割、反向、简化、连接段、追加、复制/粘贴、POI 增删改移、纠偏、图层复制。
- **统一撤销栈**：命令执行前保存受影响文档切片的不可变快照，深度 50；新命令清空重做分支。图层删除、复制、排序、重命名也在栈内。
- **选区模型**：`{ layerId, vertexIndices: number[] }`，连续区间由索引集合推导；切点以 `{ segmentIndex, vertexIndex, fraction }` 表示，支持段内插值。
- **区间删除**：中段删除保留前后切点并直线连接；首尾删除直接截断；整条删除清空段但保留 POI。
- **锁定规则**：内容命令前置检查 `layer.locked`，返回可展示的拒绝原因；图层级命令不受锁限制。
- **剪贴板**：进程内对象，保存复制片段（点序列、来源图层名），不写系统剪贴板、不持久化；粘贴到活动图层末端、选中端点或无图层时新建。
- **纠偏**：一次性、可撤销的坐标变换；`origin.correction` 记录状态，重复执行由 UI 提示先撤销。

### Import mapping

- 一个文件默认映射为一个图层；多 `trk`/`trkseg` 成为该图层的多个段；`wpt` 归入该图层。
- `splitPerTrk` 开启时按 `trk` 生成多个图层；文件级 `wpt` 归入第一个图层并提示。
- 只有 `wpt` 的文件生成无轨迹图层。
- 导入身份决定 `locked`；参考轨迹默认锁定。
- 解析跳过越界坐标并计数；时间/海拔失败置空但不阻断。

### Editing and drawing

- 顶点/区间/框选/套索命中共用一个屏幕空间选择器，只对视口内顶点求交。
- 拖动顶点、插入顶点、分割、反向、简化、连接段均为独立命令。
- 绘制分点击连线与自由手绘；自由手绘按屏幕距离采样后在结束时空域简化。
- DEM 采样默认开启，失败则该点 `ele=null`；绘制点 `time=null`。
- 吸附阈值为 12px，仅吸附可见轨迹的端点与顶点。
- 追加支持起点前插与终点后接；一次绘制作业作为一个命令。

### Map and rendering

- 底图使用 Esri World Imagery 与 Reference 注记，独立开关；卫星关闭时使用 `#0F172A` 深色底。
- 等高线移植旧版 Canvas 生成器：Terrarium 解码、按缩放 50/100/200/500m 间隔、单瓦片最多 36 条、主曲线黄色加粗并标注高程；不透明度默认 72%。
- 瓦片经 IndexedDB 缓存，缓存键为完整 URL；缓存失败不阻断网络请求。
- 轨迹渲染使用预计算的分级简化几何；顶点只在缩放足够高或选中/编辑时绘制；轨迹线为深色描边 + 图层色。
- 渲染分层：底图 → 注记 → 等高线 Canvas → 轨迹 Canvas → 交互 Canvas。

### Persistence and export

- IndexedDB 数据库与旧版隔离；存储文档、设置、瓦片。文档变更 300ms 防抖保存，`pagehide` 立即 flush。
- 配额或权限失败进入阻断态，提示导出备份，禁止静默继续。
- 导出支持单图层、多图层合并、多图层分文件 ZIP；合并按可调整的图层顺序拼接。
- GPX 输出遵循 Android 方言：7 位小数、整数海拔、ISO 时间、`wpt` 的 `sym`/`type` 映射、`creator="TrailGuardian"`。
- 合并导出为每个图层一个 `trk`；UI 必须提示 Android 会拍平所有 `trkpt`。

### Performance

- 单图层建议上限 50,000 点，文档上限 200,000 点；超过时提示简化。
- 分级简化几何、视口裁剪、Canvas 渲染、屏幕空间命中，避免每次交互全量重算。
- 导入在解析完成后一次性构建文档快照，避免逐点触发渲染。

## Testing Decisions

Good tests assert externally observable behavior through the highest available seam: given a document and a user action, what does the resulting document look like; or given a user flow in the app, what does the user see. Tests must not assert private helpers, internal call order or renderer internals.

### Seams

1. **`track-core` seam (Vitest)**：以纯数据调用命令与选择器，覆盖导入映射、图层操作、选区与区间删除、插值、粘贴、纠偏、撤销/重做、导出前校验与 GPX 往返。这是主要 seam，绝大多数规则在这里验证。
2. **App seam (Playwright)**：驱动真实 React + Leaflet 应用，使用固定 GPX/KML fixtures，拦截 Esri/Terrarium 请求返回测试瓦片；覆盖导入对话框、图层面板、地图点选/框选/绘制、剖面联动、粘贴与导出下载。地图交互无法在纯数据层可靠验证，因此保留这一条。

不新增地图适配器的单测 seam：适配器逻辑通过 App seam 的交互覆盖，避免为内部事件翻译维护脆弱测试。

### Test scope

- `track-core`：命令的前置条件与不变量、撤销栈、锁定拒绝、分割/连接、粘贴插入位置、统计派生。
- `track-io`：GPX/KML 解析（多 `trk`、多 `trkseg`、`wpt`、坏点、无时间/海拔）、GPX 序列化与 Android 方言字段、往返不丢 `ele`/`time`。
- `track-geo`：距离/爬升、切点插值、Douglas-Peucker、纠偏、Terrarium 解码与采样。
- App flows：场景 A（导入 3 条→隐藏→选段复制→粘贴→导出）、场景 B（导入记录→区间删除→撤销→导出）、场景 C（关闭卫星→手绘→剖面→导出）。
- 性能冒烟：50,000 点 fixture 的导入与区间删除在阈值内完成。

### Prior art

新仓库尚无测试。旧记录型 Web 项目没有自动化测试，因此不复制其测试方式；等高线移植以旧实现的视觉输出作对照基准，但断言仍走 `track-geo` 与 App seam。

## Out of Scope

- 轨迹记录、GPS 采样、后台保活、指南针。
- 账号、云同步、分享链接、协作、遥测。
- 离线地图下载与 PWA 离线运行。
- 移动端精细编辑；触屏只保证浏览与基础缩放。
- 图层分组/文件夹、跨图层合并命令、图层搜索、多选批量操作。
- 版本历史、回收站、`rte/rtept` 导入、3D 地形、轨迹回放。
- 读取 Android 的 Room/DataStore；只通过 GPX/KML 交换。
- 系统剪贴板、跨标签页剪贴板。

## Further Notes

- 产品行为以 `docs/product/PRODUCT_SPEC.md` 为准；本规格只补充实现层决策。
- 旧 `trail-guardian-web` 仅作参考：等高线 Canvas 层、Esri 瓦片配置、瓦片缓存与 GPX 方言从那里移植；记录、保活、工作空间与离线下载逻辑不复用。
- 旧版曾因混用 GCJ-02 底图与 WGS84 地形导致整体偏移；新实现必须全链路 WGS84，纠偏只作为导入时的一次性可撤销变换。
- Android 的 GPX 解析器会把所有 `trkpt` 拍平为一条轨迹，且海拔按整数解析；导出与合并提示必须围绕这两个事实设计。
- Esri 与 AWS 瓦片的使用条款、限流与可用性需在上线前确认。
