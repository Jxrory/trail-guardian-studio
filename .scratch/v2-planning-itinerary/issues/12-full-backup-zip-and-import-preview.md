# 12: 全量备份 `.tgbackup` 与导入预览

**Roadmap:** V2-G
**Priority:** P1
**Blocked by:** 09, 10, 11.
**Status:** done

## What to build

新增全量备份 `.tgbackup`（ZIP）：导出全部文档、可选历史版本与设置；导入先预览冲突并逐文档选择覆盖/副本/跳过。

## Scope

- ZIP 结构：`manifest.json`、`documents/<id>.json`、`versions/<id>.json`（可选）、`settings.json`（可选）。
- `manifest.json`：`format: "trail-guardian-studio-backup"`、`version: 2`、`appVersion`、`exportedAt`、文档数、版本数、包含项。
- 导出默认包含历史版本与设置，可取消；导出前显示估算大小；取消不产生文件。
- 导入预览：文档数、图层/点数、版本数、冲突列表；逐文档覆盖/副本/跳过；“全部应用”。
- 覆盖：文档与版本按备份替换；备份无版本时清除旧版本，预览明确警告。
- 副本：新文档 id，版本改挂新 id。
- 设置：预览中显式勾选才覆盖，默认不覆盖。
- 损坏/版本过高拒绝；单文档损坏隔离，其他有效文档继续；失败不留半成品。
- 回收站不进入备份；导入不触碰回收站。

## Acceptance

- [ ] V2-G1：2 个文档 + 版本 + 设置的 `.tgbackup`，清空数据库导入后全部对象与数值一致。
- [ ] V2-G4：预览列出冲突；选择副本后新增“（导入）”，版本挂新 id。
- [ ] V2-G5：覆盖替换文档及版本；备份无版本时旧版本清除；跳过不写入。
- [ ] V2-G6：设置默认不覆盖，勾选后恢复底图/等高线/配速。
- [ ] V2-G7：损坏 ZIP、单文档损坏、版本过高均有明确错误且无半成品。
- [ ] V2-G8：导出前显示包含项与估算大小；取消不产生文件。

## Implementation notes

- 复用 11 的单文档序列化/校验，ZIP 读写用 `fflate`。
- manifest 与文档内容分别校验；先解析 manifest，再逐文档隔离错误。
- 导入预览状态只存在内存；取消不写任何对象。
- 覆盖时先删除该文档 versions，再写备份 versions；用一个事务范围处理，失败回滚。
- 配额不足时提示导出/清理；不得留下部分文档。
- 记录 ADR：备份 v2 格式与冲突策略。

## Test plan

- 单测：ZIP round-trip、manifest 校验、冲突策略、版本重映射、损坏隔离。
- e2e：全量导出→清空→导入预览→副本/覆盖/跳过；设置勾选。
- Firefox：ZIP 导入导出。

## Comments

- 2026-12-13：新增 `.tgbackup` ZIP（manifest/documents/versions/settings），默认含历史版本与设置；导出弹窗显示文档数、版本数与估算大小；导入先解析并展示逐文档冲突，可覆盖/副本/跳过或全部应用，设置需显式勾选；损坏文档隔离。历史版本导入会重建 version id 并重挂目标文档；覆盖且备份不含版本时清除旧版本。新增 4 个 domain 单测与 2 个 Playwright 用例；Chromium 52 例、Firefox 2 例、构建通过。

