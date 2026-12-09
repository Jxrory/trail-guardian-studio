# 04: GPX/KML 导入与轨迹渲染

**What to build:** 将 GPX/KML 文件拖入或选择导入，看到预览并选择身份、是否按 `trk` 拆分、是否纠偏、是否带入标注点；确认后生成轨迹图层，地图渲染轨迹、起终点与标注点，并缩放到轨迹边界；参考轨迹默认锁定。

**Blocked by:** 03 规划文档与持久化

**Status:** done

- [ ] 支持 GPX `trk/trkseg/trkpt` 与 `wpt`，KML `LineString` 与 `Point`
- [ ] 多 `trk`/`trkseg` 保留为多个轨迹段；多文件导入逐个生成图层
- [ ] 导入预览显示点数、段数、标注点数、时间范围、边界框
- [ ] 身份选择决定锁定状态，参考轨迹默认锁定
- [ ] 拆分选项按 `trk` 生成多个图层；`wpt` 归属规则与提示正确
- [ ] 纠偏选项 GCJ-02/BD-09 → WGS84 生效
- [ ] 越界坐标跳过并计数；时间/海拔解析失败置空不阻断
- [ ] 只有 `wpt` 的文件生成无轨迹图层；`rte` 被忽略并提示
- [ ] 轨迹、端点、标注点按图层颜色与类型色渲染，缩放到边界
- [ ] 单元测试覆盖解析与导入映射；Playwright 覆盖导入流程

## Comments

- 2026-12-09：已实现并通过 `typecheck`、`pnpm test`、`pnpm e2e` 与 `pnpm build`；行为见 `docs/product/PRODUCT_SPEC.md`。
