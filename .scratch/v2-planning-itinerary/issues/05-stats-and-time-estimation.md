# 05: 统计与时间估算

**Roadmap:** V2-C
**Priority:** P0
**Blocked by:** 01, 02, 03, 04.
**Status:** todo

## What to build

为路径、行程段、图层、图层组、选区和文档总计提供距离、爬升、下降与预计耗时；提供可配置的配速设置并在文档统计中默认排除锁定参考层。

## Scope

- 领域统计：`descentMeters`、`pathStats`、`legStats`、`groupStats`、`layerStatsV2`、`documentStats`、`selectionStats`。
- 距离复用现有测地线；爬升沿用 `delta >= 1m`，下降用 `delta <= -1m` 绝对值；缺 `ele` 跳过。
- 时间估算：`distanceKm/speedKmh*60 + ascentM/ascentRateMh*60 + breakMinutes`；默认 4 km/h、400 m/h、0 分钟。
- 配速设置（速度 1–10、爬升 100–2000、休息 0–120）保存到全局 settings，可备份。
- UI：图层详情、路径列表、行程段、组行、选区、文档摘要展示；单位 km、m、h:mm。
- 文档总计默认只算未锁定图层并标注“不含参考图层”；可切换“包含锁定图层”。
- 组统计为成员合计；含锁定成员时标注“含参考”。
- 实际记录时间（最早/最晚）额外显示，不覆盖估算。

## Acceptance

- [ ] V2-C1：固定 fixture 距离与 `trackDistanceMeters` 误差 ≤0.5%。
- [ ] V2-C2：+0.5/-0.5m 不累计，+5m 累计 5m；下降同理。
- [ ] V2-C3：默认参数公式与手工计算一致，分钟四舍五入。
- [ ] V2-C4：修改配速后所有范围立即更新，刷新保留。
- [ ] V2-C5：路径、行程段、图层、组、选区、文档六个范围正确；文档默认排除锁定层。
- [ ] V2-C6：无 `ele` 时显示“仅距离估算”，爬升/下降显示 `—`。
- [ ] V2-C7：统计不修改轨迹、不影响导出。
- [ ] V2-B8（完整化）：路径列表显示距离与爬升，并与 C5 路径范围一致。

## Implementation notes

- 统计函数保持纯函数，输入 `Track`/`TrackLayer`，避免依赖 UI store。
- 时间估算四舍五入到分钟；显示 `h:mm`，超过 24h 不截断。
- 选区统计只统计当前选区涉及的路径片段，不把整个路径计入。
- 文档总计只统计未锁定图层，但组总计包含成员全部图层。
- 设置结构需与 11/12 的备份 settings 兼容，提前定义 schema 版本。

## Test plan

- 单测：各范围统计、阈值、时间公式、缺 ele、选区。
- e2e：面板数值随选择/配速变化，刷新保留。
- 性能：50,000 点统计缓存或节流，不阻塞 >1s。

## Comments

