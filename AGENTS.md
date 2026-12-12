# AGENTS.md

## 项目

野径工坊 · TrailGuardian Studio：桌面浏览器的轨迹规划与编辑工作台。React + TypeScript + Vite + Leaflet，纯本地静态站，通过 GPX 与 Android 端交换数据。

当前状态：v1 已实现并发布 1.0.0；v2.0 范围已确认，按 `.scratch/v2-planning-itinerary/` 的 spec 与 tickets 实现。

## 必读

- `docs/product/PRODUCT_SPEC.md`：用户可见行为
- `docs/product/ROADMAP.md`：v2.0 / v2.1 范围、优先级与验收标准
- `GLOSSARY.md`：领域术语
- `docs/adr/`：架构决策
- `docs/agents/issue-tracker.md`：本地票据约定

## 约定

- 版本号：`VERSION`、`package.json`、`CHANGELOG.md` 最新条目三处保持一致；发布时打 `vX.Y.Z` 标签。
- 领域模型与编辑操作放在 `track-core`，保持纯函数、无 DOM 与地图依赖。
- 地图只负责渲染、命中测试与事件翻译；不在图层代码里写业务规则。
- 所有改变文档内容的操作都通过统一命令栈，支持撤销/重做。
- 不引入后端、账号、云同步、系统剪贴板或移动端保活方案。
- 完成每个票据前运行类型检查、单测与构建；涉及地图交互的票据补 Playwright 验收。

## Agent skills

### Issue tracker

Local Markdown under `.scratch/`. See `docs/agents/issue-tracker.md`.

### Domain docs

Single-context. See `docs/agents/domain.md`.

## 常用命令

Node 版本由 fnm 管理，仓库内 `.node-version` 为 `26.15.0`。

```bash
fnm use
pnpm install
pnpm dev
pnpm typecheck
pnpm test
pnpm e2e
pnpm build
```

- 单测在 `tests/unit`，Playwright 验收在 `tests/e2e`，GPX/KML fixtures 在 `tests/fixtures`。
- 新增地图/编辑行为时优先补 `track-core` 单测；影响地图交互时补 Playwright。
- 提交前至少运行 `typecheck`、`test`、`build`；涉及地图交互时运行 `e2e`。
