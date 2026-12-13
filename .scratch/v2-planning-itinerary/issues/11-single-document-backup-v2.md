# 11: 单文档备份 v2

**Roadmap:** V2-G
**Priority:** P1
**Blocked by:** 01, 02, 03, 04, 05.
**Status:** done

## What to build

把单文档 `.tgstudio` 升级为格式 v2：支持可选历史版本与设置，继续兼容 v1 文件；导入冲突副本时历史版本改挂新 id。

## Scope

- `parseDocumentBackup` 支持 `version: 1` 与 `version: 2`。
- v2 文件结构：`{ format, version: 2, exportedAt, appVersion, document, versions?, settings? }`。
- 导出 UI：单文档导出增加“包含历史版本”复选框（默认关闭）与“包含设置”（默认关闭）。
- 导入 v2 文件：文档 id 冲突 → 新 id +“（导入）”，versions 的 `documentId` 同步改挂新 id。
- 设置导入需要显式勾选；默认不覆盖。
- 校验：格式、版本、文档结构、经纬度、versions 结构；失败不写半成品。
- 保留 v1 导入的既有行为与测试。

## Acceptance

- [ ] V2-G2：单文档导出不含版本时无 `versions`；勾选后包含且可恢复。
- [ ] V2-G3：v1 `.tgstudio` 可导入，迁移为 v2 模型，点数/颜色/锁定不变。
- [ ] 版本随文档副本改挂新 id，不指向原文档。
- [ ] 设置默认不覆盖；勾选后恢复地图/配速设置。
- [ ] 损坏文件/版本过高给出明确错误，不写半成品。

## Implementation notes

- 现有 `src/io/documentBackup.ts` 做扩展；保持 `BACKUP_FORMAT` 不变，版本号 2。
- `appVersion` 从 `VERSION` 或构建常量读取；避免硬编码散落。
- versions 序列化要考虑体积：导出前显示估算大小；默认关闭。
- 设置结构由 05 定义；本票据只处理序列化/校验。
- 导入设置需要覆盖 settings store 并刷新 UI。

## Test plan

- 单测：v1/v2 parse、损坏、版本过高、版本 id 重映射、设置缺省。
- e2e：导出含/不含版本、重复导入、设置恢复。
- Firefox：文件导入导出。

## Comments

- 2026-12-13：`.tgstudio` 升到格式 v2，支持可选历史版本与地图/配速设置；继续兼容 v1 文件；导出增加备份选项弹窗；导入冲突副本会重建文档 id 并同步重挂历史版本，设置仅在用户勾选“恢复设置”时覆盖。新增 2 个 domain 单测、1 个 Playwright 用例；Chromium 全量、Firefox 4 例、构建通过。

