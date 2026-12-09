# 02: 本地等高线层

**What to build:** 在地图上叠加浏览器实时生成的等高线；等高线可独立开关、可调不透明度；缩放时按级别使用 50/100/200/500 米间隔，主曲线黄色加粗并带高程标注；Terrarium 瓦片缓存与失败重试可用。

**Blocked by:** 01 工程骨架与卫星底图

**Status:** done

- [ ] 移植旧版 Canvas 等高线生成器并保持视觉语义
- [ ] 等高线默认开启，独立于卫星影像与注记
- [ ] 不透明度 10%–100%，默认 72%，随文档/设置保存
- [ ] 间隔：≥14 级 50m、≥12 级 100m、≥10 级 200m、其余 500m；单瓦片最多 36 条
- [ ] 主曲线使用 `#FBBF24` 加粗并显示高程标注
- [ ] Terrarium 瓦片经 IndexedDB 缓存，失败显示可重试状态
- [ ] 单元测试覆盖 Terrarium 解码、间隔选择与抽稀边界
- [ ] Playwright 覆盖开关、不透明度与失败态

## Comments

- 2026-12-09：已实现并通过 `typecheck`、`pnpm test`、`pnpm e2e` 与 `pnpm build`；行为见 `docs/product/PRODUCT_SPEC.md`。
