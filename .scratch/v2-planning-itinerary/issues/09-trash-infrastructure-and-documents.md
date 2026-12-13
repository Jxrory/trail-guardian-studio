# 09: 回收站基础设施与文档回收站

**Roadmap:** V2-F
**Priority:** P1
**Blocked by:** 01.
**Status:** done

## What to build

新增 IndexedDB `trash` 仓库与 30 天保留策略；删除文档进入回收站并可恢复，历史版本随文档保留，彻底删除才清除。

## Scope

- 数据库版本升级，新增 `trash` 仓库；记录 `{ id, kind, name, deletedAt, expiresAt, document?, layer?, parentDocumentId?, originalIndex?, originalGroupId? }`。
- 文档删除改为写入回收站，不再立即删除 `versions`；彻底删除才清理文档、版本与 `versionLatestAuto` 设置键。
- 启动时清理过期项；运行期间每 24 小时清理一次；保留期 30 天。
- 文档列表增加“回收站”入口：列表、恢复、彻底删除、清空；显示对象数与估算占用。
- 恢复文档：同 id 可用则原 id 恢复；冲突则新 id +“（恢复）”，版本改挂新 id。
- 回收站不计入文档列表，不进入备份。
- 删除文档不清除回收站外其他文档。

## Acceptance

- [ ] V2-F1：删除文档后从列表消失并进回收站；恢复后图层、标注点、路径颜色、分组、行程段、历史版本全部回来。
- [ ] V2-F4：30 天保留；可控时钟验证第 30 天保留、第 31 天清理。
- [ ] V2-F5：彻底删除清除历史版本；清空需确认，之后文档与版本不可见。
- [ ] V2-F6：回收站不计入文档列表/`.tgbackup`；显示对象数与占用。
- [ ] V2-F3（文档部分）：原文档在回收站时，图层恢复被禁用；恢复文档后可用（图层 UI 由 10 验证）。

## Implementation notes

- 现有 `deleteDocument` 调用点需要改为 `trashDocument`；确认对话框文案改为“移入回收站”。
- 恢复文档必须 `normalizeDocument`，再写回；`lastDocumentId` 若指向被删文档需清理。
- 过期清理与“彻底删除”要在一个事务里完成文档/版本/设置键清理，避免半状态。
- 占用估算可用 `navigator.storage.estimate()` 或按记录大小估算，失败时显示“不可用”。
- 记录 ADR：回收站 30 天与版本随文档保留。

## Test plan

- 单测：过期策略（注入时钟）、版本随文档删除/恢复、id 冲突重映射。
- e2e：删除→回收站→恢复→版本仍可打开；彻底删除。
- 刷新/重启后回收站仍在。

## Comments

- 2026-12-13：IndexedDB 升至 v3 并新增 `trash` 仓库；文档删除改为 30 天回收站，历史版本随文档保留，彻底删除才清理；文档列表新增回收站入口，支持恢复、彻底删除、清空；启动时清理过期项。新增 1 个保留期单测与 1 个 Playwright 用例；Chromium 49 例、Firefox 5 例子集、构建全通过。

