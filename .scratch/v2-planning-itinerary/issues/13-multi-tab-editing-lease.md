# 13: 多标签页保护

**Roadmap:** V2-H
**Priority:** P1
**Blocked by:** 02, 04, 09, 10, 11, 12 (all write paths).
**Status:** done

## What to build

同一文档在多个标签页打开时，只有一个写者：后开页面只读并可显式接管；接管前写者先 flush 保存。

## Scope

- `BroadcastChannel` 维护文档编辑租约：claim/release/heartbeat；心跳 5s，15s 过期。
- 第二个标签页打开同一文档 → 只读模式：禁止写入操作，允许查看、剖面、导出、备份。
- 只读横幅提供“接管编辑”，确认流程：请求 → 写者 flush 保存并广播 release → 接管者收到确认后启用编辑 → 原写者转只读。
- 关闭/刷新/`pagehide` 释放租约。
- 不同文档互不影响。
- BroadcastChannel 不可用时用 IndexedDB 租约记录退化，不静默放行。
- 禁用所有写入口：自动保存、保存按钮、撤销/重做、编辑工具、导入、恢复版本、回收站操作等。

## Acceptance

- [ ] V2-H1：两页同文档，第二页只读，无法改名/编辑/拖动/保存。
- [ ] V2-H2：只读页仍可导出 GPX 与文档备份。
- [ ] V2-H3：接管后写者先保存并转只读，接管者可编辑，两端提示正确。
- [ ] V2-H4：关闭写者后 15s 内释放，只读页可请求编辑权。
- [ ] V2-H5：不同文档两页均可编辑。
- [ ] V2-H6：Chromium 与 Firefox 双页面场景通过，无未处理异常。

## Implementation notes

- 租约状态独立于文档数据；不要写入 `PlanDocument`。
- 读-only 判定必须在 store 层与 UI 层同时生效，避免快捷键绕过。
- 接管需要超时/失败提示；写者 3s 内无响应则取消接管。
- 自动保存 effect 在只读模式必须停止；`pagehide` flush 只能由写者执行。
- 记录 ADR：单写者租约与接管协议。

## Test plan

- e2e：两页面同文档只读、接管、关闭释放、不同文档并行。
- Firefox：同上。
- 单测：租约过期判定（注入时钟）。

## Comments

- 2026-12-13：使用 localStorage 租约 + BroadcastChannel 通知实现单写者；后开标签页只读（store 层拦截 commit/undo/redo，保存与编辑 UI 禁用，查看/剖面/导出可用）；接管时写者先 flush 保存并释放租约，接管者重新加载最新文档后转为可编辑；关闭/刷新/pagehide/unload 释放，15s 过期兜底；不同文档互不影响。新增 2 个 Playwright 双页面用例；Chromium 54 例、Firefox 2 例、构建通过。

