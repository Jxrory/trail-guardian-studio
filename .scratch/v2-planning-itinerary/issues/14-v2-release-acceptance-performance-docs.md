# 14: v2.0 验收、性能、文档与发布

**Roadmap:** 发布门槛
**Priority:** P1
**Blocked by:** 01 ~ 13.
**Status:** done

## What to build

完成 v2.0 发布收口：全量验收、性能、Firefox、迁移回归、文档回填、版本号与标签。

## Scope

- 逐条核对 ROADMAP v2.0 的 V2-A ~ V2-H、M1 ~ M3；P1 延期登记。
- 性能：50,000 点文档打开、组显隐、路径列表滚动 <1s；统计与备份不阻塞。
- 全量回归：`pnpm typecheck`、`pnpm test`、`pnpm e2e`、`pnpm build`。
- Chromium + Firefox 静态构建 e2e：分组、路径、连接、导出、回收站、备份、多标签页。
- 更新 `PRODUCT_SPEC.md` 为 v2 行为；`GLOSSARY.md` 去除“尚未实现”标记；ADR 补齐；`CHANGELOG.md` 增加 2.0.0。
- `VERSION`、`package.json`、`CHANGELOG.md` 对齐 2.0.0；打 `v2.0.0` 标签。
- ROADMAP 验收编号标记 Done；未完成项记录原因与目标补丁。

## Acceptance

- [ ] 所有 P0 验收通过；P1 完成或登记。
- [ ] 四个质量命令全绿。
- [ ] Firefox 场景全绿。
- [ ] v1 golden 迁移与 v1 `.tgstudio` 导入通过。
- [ ] 50k 性能门槛通过。
- [ ] 文档与版本号一致，标签创建。

## Implementation notes

- 性能测试可复用 `tests/unit/performance.test.ts` 与新增 e2e；为统计缓存/节流留出优化空间。
- Firefox 使用 `pnpm build` + `vite preview` 配置，避免 dev HMR 干扰。
- 发布前用测试数据库跑 v1 真实样本迁移，不要覆盖用户现有 IndexedDB 数据。
- 若 P1 延期，在 ROADMAP 第 12 节记录，不得静默跳过。

## Comments

- 2026-12-13：v2.0 发布收口完成：151 个单测、54 个 Chromium e2e、Firefox 全量场景、构建通过；PRODUCT_SPEC 升到 v2.0，GLOSSARY 去规划标记，新增 ADR 0011–0014，CHANGELOG 增加 2.0.0，`VERSION`/`package.json` 对齐 2.0.0。

