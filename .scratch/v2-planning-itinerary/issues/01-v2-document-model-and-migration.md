# 01: v2 文档模型、路径元数据与迁移

**Roadmap:** V2-B
**Priority:** P0
**Blocked by:** None (can start immediately).
**Status:** done

## What to build

建立 v2 文档模型并完成 v1 → v2 的无损、幂等迁移：图层组容器、路径稳定 id 与元数据、行程段容器、`schemaVersion`。本票据只做领域模型与迁移，不做界面。

## Scope

- `PlanDocument` 增加 `schemaVersion?: 2` 与 `groups?: LayerGroup[]`。
- `LayerGroup { id, name, collapsed, visible, locked, opacity }`，单层、不嵌套。
- `TrackLayer` 增加 `groupId?: string | null` 与 `legs?: ItineraryLeg[]`。
- `Track` 增加 `pathIds?: string[]` 与 `pathMeta?: Record<string, PathMeta>`；保留 `segments` 与 `pathColors`。
- `PathMeta { name, visible, locked, legId: string | null }`。
- 路径生成与补齐工具：确保 `pathIds` 与 `segments` 平行；缺失时生成稳定 id 并写回文档。
- 路径元数据工具：读取、重命名、显隐、锁定、改 legId、路径重排时同步 `segments/pathColors/pathIds`。
- `normalizeDocument` 幂等：重复打开不得生成新 id、不得新增重复 leg/group。
- 领域层保证路径 id 唯一；拆分/合并的 id 规则先定义接口，具体 UI 操作由 02 接入。

## Acceptance

- [ ] V2-B1：v1 文档中 3 条路径的图层打开后生成 3 个稳定路径 id；颜色、点数、锁定状态不变；刷新两次不新增重复 id。
- [ ] V2-M1：v1 golden fixtures（单层/多层、多路径、标注点、锁定、透明度、颜色）迁移后字段逐项无损失。
- [ ] V2-M2：迁移后导出 v2 数据再导入，内容与迁移前一致（本票据先做领域层 round-trip 测试，文件格式由 11/12 接入）。
- [ ] V2-M3：迁移异常时不写入半成品；原数据保留并返回可显示的错误。

## Implementation notes

- 迁移默认值：路径名 `路径 1`、`路径 2`…，`visible: true`，`locked: false`，`legId: null`；图层未分组。
- 不要重建 `segments`，避免触碰现有 track-core 的大量逻辑。
- 现有 `pathColors` 继续作为颜色来源；`pathMeta` 只存新增元数据。
- `pathIds` 与 `pathMeta` 必须随结构化克隆、备份、版本快照一起保留。
- 为迁移准备 v1 文档 fixture；建议增加 `tests/fixtures/v1-document-*.json` 或单测内构造。
- 同步记录 ADR：路径元数据增量模型与迁移策略（可新建 ADR 0010）。

## Test plan

- 单测：迁移幂等、路径 id 稳定、pathMeta 默认值、重排同步、leg 引用清理。
- 单测：现有 domain 测试全部保持通过。
- 类型检查：`pnpm typecheck`。

## Comments

- 2026-12-12：完成增量路径模型（`pathIds`/`pathMeta`）、`schemaVersion: 2`、图层组与行程段迁移；`ensurePathData` 幂等补齐，所有轨迹重建操作同步搬运元数据。新增 14 个迁移/元数据单测；`typecheck`、116 个单测、24 个 e2e、构建全部通过。ADR 见 `docs/adr/0010-incremental-path-metadata-and-v2-migration.md`。

