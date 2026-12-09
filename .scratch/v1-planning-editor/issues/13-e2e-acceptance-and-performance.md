# 13: 端到端验收与性能

**What to build:** 收口快捷键、空状态、错误态与性能；用 Playwright 跑通场景 A（导入多条→隐藏→选段复制→粘贴→导出）、场景 B（导入记录→区间删除→撤销→导出）、场景 C（关闭卫星→手绘→剖面→导出）；50,000 点 fixture 在阈值内可导入并完成区间删除。

**Blocked by:** 02, 03, 04, 05, 06, 07, 08, 09, 10, 11, 12

**Status:** done

- [ ] 快捷键 V/D/F/P、Delete、Ctrl/Cmd+Z、Ctrl/Cmd+Shift+Z、Ctrl/Cmd+C/V、Esc 生效且输入框内不误触
- [ ] 空状态、错误提示与可执行动作完整
- [ ] 场景 A/B/C 的 Playwright 验收全绿
- [ ] 50,000 点导入与区间删除在阈值内完成，交互不冻结超过 1 秒
- [ ] 类型检查、单测、构建、e2e 全部通过
- [ ] 验收中发现的产品文档偏差回填到 `docs/product/PRODUCT_SPEC.md`

## Comments

- 2026-12-09：已实现并通过 `typecheck`、`pnpm test`、`pnpm e2e` 与 `pnpm build`；行为见 `docs/product/PRODUCT_SPEC.md`。
