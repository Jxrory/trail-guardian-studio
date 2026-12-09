# 12: 导出与 Android 兼容

**What to build:** 单图层导出、多图层合并导出（可调整顺序）、多图层分文件 ZIP；可选择标注点、海拔、时间；导出前预检空轨迹、坏点与文件大小；合并导出提示 Android 会拍平多个 `trk`；输出严格遵循 Android GPX 方言。

**Blocked by:** 05 图层面板完整操作

**Status:** done

- [ ] 单图层导出默认包含该图层全部标注点
- [ ] 多图层合并导出按可调整顺序生成多个 `trk`
- [ ] 多图层分别导出打包为 ZIP，文件名按图层名清理
- [ ] 标注点、`ele`、`time` 选项生效
- [ ] 预检报告空轨迹、无效点、文件大小；空内容禁止导出
- [ ] 合并导出显示 Android 拍平提示
- [ ] GPX 字段：7 位小数、整数海拔、ISO 时间、`sym`/`type` 映射、`creator="TrailGuardian"`
- [ ] 锁定参考层可导出
- [ ] 单元测试覆盖序列化与往返；Playwright 覆盖三种导出与下载内容

## Comments

- 2026-12-09：已实现并通过 `typecheck`、`pnpm test`、`pnpm e2e` 与 `pnpm build`；行为见 `docs/product/PRODUCT_SPEC.md`。
