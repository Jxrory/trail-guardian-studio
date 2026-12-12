# ADR 0010：增量路径元数据与 v2 迁移

- 状态：已采纳
- 日期：2026-12-12

## 背景

v1 的 `Track` 只有 `segments` 与可选的 `pathColors`，路径没有稳定身份，也没有名称、显隐、锁定或所属行程段。v2 需要把路径变成可管理对象，同时避免重建整个轨迹存储与现有 track-core 操作。

## 决策

- 保留 `Track.segments` 作为唯一几何顺序来源，不引入嵌套的 `paths` 数组。
- 新增与 `segments` 平行的 `pathIds: string[]`，以及按 id 索引的 `pathMeta: Record<string, PathMeta>`。
- `PathMeta` 只存新增字段：`name`、`visible`、`locked`、`legId`；颜色继续使用 `pathColors`。
- 路径顺序即 `segments` 顺序；重排路径时同时移动 `segments`、`pathColors`、`pathIds`。
- 迁移在 `normalizeDocument` 中完成：补齐 `schemaVersion: 2`、`pathIds`、`pathMeta`、`legs` 与合法 `groupId`；路径名默认 `路径 N`，显隐默认可见、默认未锁定、未分配行程段。
- 迁移必须幂等：已有 id 与元数据保留，重复打开不生成新 id；损坏的重复 id 只修复重复项。
- 所有会重建 `Track` 的领域操作（删除、分割、反向、简化、合并、追加、细分）必须同步搬运 `pathIds` 与 `pathMeta`；合并保留基准路径元数据，分割为切点另一侧生成新 id。
- `duplicateLayer` 复制轨迹时生成全新路径 id，避免跨图层共享身份。

## 结果

- v1 文档与旧备份可无损迁移；现有 track-core 的坐标逻辑不需要重写。
- 路径显隐/锁定/名称可以按稳定 id 保存，重排与合并不会丢元数据。
- 代价是三个平行数组需要保持一致；集中到 `ensurePathData` / `buildTrack` 辅助函数，并用迁移与操作测试覆盖。
- `pathMeta` 与 `pathIds` 进入文档备份、历史版本与结构化克隆，后续备份格式升级需显式保留。
