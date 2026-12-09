# 01: 工程骨架与卫星底图

**What to build:** 打开应用即可看到可平移缩放的 Esri 卫星地图；影像与地名注记可独立开关；关闭影像后显示中性深色底；视图与开关在刷新后恢复；瓦片经 IndexedDB 缓存。状态栏显示光标坐标、缩放级别与底图状态。

**Blocked by:** None (can start immediately).

**Status:** done

- [ ] Vite + React 19 + TypeScript(strict) + Tailwind 4 + Leaflet 应用可启动与构建
- [ ] Esri World Imagery 默认加载，Reference 注记默认开启且可单独关闭
- [ ] 关闭卫星影像后画布为 `#0F172A` 深色底，地图仍可操作
- [ ] 视图中心/缩放与底图开关持久化，刷新后恢复
- [ ] 瓦片经 IndexedDB 缓存，命中缓存时不重复请求
- [ ] 瓦片失败时保留深色底并在状态栏提示
- [ ] 状态栏显示 WGS84 光标坐标、缩放级别、底图状态
- [ ] 类型检查、构建通过；Playwright 冒烟用拦截的测试瓦片验证

## Comments

- 2026-12-09：已实现并通过 `typecheck`、`pnpm test`、`pnpm e2e` 与 `pnpm build`；行为见 `docs/product/PRODUCT_SPEC.md`。
