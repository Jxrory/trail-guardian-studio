# 08: `rte` 导入与导出

**Roadmap:** V2-E
**Priority:** P0
**Blocked by:** 01, 02, 07.
**Status:** done

## What to build

支持 GPX/KML 的 `rte/rtept`：导入时映射为路径，导出时可选在 trk 之外同时写入 rte。

## Scope

- GPX 解析 `rte`，每个 `rte` 生成一条路径；`rtept` 支持 lat/lng/ele/time。
- KML 路线/线要素继续按现有路径导入；导入预览显示路线数量。
- 同一文件同时含 `trk` 与 `rte` 时两者都导入，分别生成图层/路径，不自动去重。
- 纯 `rte` 文件也可创建图层。
- 导出对话框增加“同时写入 rte”（默认关闭）；为每条路径写 `<rte>` 与 `rtept`，不生成转向指令。
- 不支持的 rte 子元素忽略并计入警告，不阻断导入。

## Acceptance

- [ ] V2-E5：含 2 个 `rte` 的 GPX 生成 2 条路径，点序一致；纯路线文件可导入。
- [ ] V2-E6：勾选“同时写入 rte”后同文件含 trk 与 rte，点数一致；关闭不含 rte。

## Implementation notes

- 现有 `parseTrackFile` 已有 `rte` 识别但可能只警告；先检查 `src/io/gpx.ts` 与 KML 映射。
- rte 与 trk 共存时，导入预览的身份选择、拆分 `trk` 逻辑如何作用于 rte 需明确：v2 默认每条 rte 一条路径，不参与“按 trk 拆分”。
- `<rte>` 名称使用路径名；无名称用 `<rte>` 序号。
- Android 端可能优先读取 trk；rte 仅是兼容补充，验收不要求 Android 行为改变。

## Test plan

- 单测：GPX 2 rte、trk+rte、rtept ele/time、导出结构。
- e2e：导入纯 rte、导出勾选 rte。
- fixtures：新增 `routes-only.gpx`、`trk-and-rte.gpx`。

## Comments

- 2026-12-13：完成 `rte/rtept` 导入为路径（可与 trk 同时存在、纯路线文件可用），按 `trk` 拆分层级时所有 rte 合并为一个“路线”图层，不参与逐 trk 拆分；导出增加“同时写入 rte”选项，在 trk 之外为每条路径写 `<rte>`。新增 3 个 domain 单测、2 个 Playwright 用例、2 个 fixtures；Chromium 44 例、Firefox 2 例、构建全通过。

