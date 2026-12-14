模块：@pages/software｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/software｜构建：package.json｜最后更新：2026-12-14

## 1. 模块说明

- 一句话定位：@pages/software 模块（vue-support-parent-starter/pages/software，json 构建）
- 依赖方向：上游（本模块依赖）／下游（依赖本模块）
- 边界：归属本模块的业务／不归属（见规则.md R1/R2）
- 装配入口：包入口 src/index.ts；exports：.、./*
- 协作契约：提供 SPI：无；消费 SPI：无（ServiceProvider.of 命中 0 处）
- 协作契约（与相邻模块）：

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 页面/视图 vue-support-parent-starter/pages/software/src/api/softwareApi.ts | 支持 | vue-support-parent-starter/pages/software/src/api/softwareApi.ts |
| 页面/视图 vue-support-parent-starter/pages/software/src/api/softwareEvents.ts | 支持 | vue-support-parent-starter/pages/software/src/api/softwareEvents.ts |
| 页面/视图 vue-support-parent-starter/pages/software/src/commands.ts | 支持 | vue-support-parent-starter/pages/software/src/commands.ts |
| 页面/视图 vue-support-parent-starter/pages/software/src/index.ts | 支持 | vue-support-parent-starter/pages/software/src/index.ts |
| 页面/视图 vue-support-parent-starter/pages/software/src/install.ts | 支持 | vue-support-parent-starter/pages/software/src/install.ts |
| 页面/视图 vue-support-parent-starter/pages/software/src/routes/index.ts | 支持 | vue-support-parent-starter/pages/software/src/routes/index.ts |
| 页面/视图 vue-support-parent-starter/pages/software/src/types/software.ts | 支持 | vue-support-parent-starter/pages/software/src/types/software.ts |
| 页面/视图 vue-support-parent-starter/pages/software/src/utils/display.ts | 支持 | vue-support-parent-starter/pages/software/src/utils/display.ts |
| 页面/视图 vue-support-parent-starter/pages/software/src/views/SoftwareCatalogView.vue | 支持 | vue-support-parent-starter/pages/software/src/views/SoftwareCatalogView.vue |
| 页面/视图 vue-support-parent-starter/pages/software/src/views/SoftwareJobsView.vue | 支持 | vue-support-parent-starter/pages/software/src/views/SoftwareJobsView.vue |
| 页面/视图 vue-support-parent-starter/pages/software/src/views/SoftwareProvidersView.vue | 支持 | vue-support-parent-starter/pages/software/src/views/SoftwareProvidersView.vue |
| 页面/视图 vue-support-parent-starter/pages/software/src/views/SoftwareSettingsView.vue | 支持 | vue-support-parent-starter/pages/software/src/views/SoftwareSettingsView.vue |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | @pages/software | 不支持 | 扫描依据：前端包源码 12 个文件内 @Spi/ServiceProvider 命中 0 处、无 META-INF/extensions 索引；本模块无 SPI 提供与消费 |

## 4. 任务：已完成

- ~~功能矩阵与 SPI 矩阵扫描填充~~（2026-12-14，证据：源码扫描 SPI 索引/@Spi/端点/依赖，汇总 temp/module-fill-report.txt；gen-module-docs -Verify）

## 5. 任务：进行中

- 2026-12-14 软件页面可观测性增强：任务页显示重试轮次和失败原因；版本弹窗显示已校验/未校验与完整性状态，并显示批量选择计数。阻塞：完成后需定向类型检查与浏览器验收。

## 6. 任务：未完成

- 暂无

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：vue-support-parent-starter/pages/software/src/api/softwareApi.ts、vue-support-parent-starter/pages/software/src/api/softwareEvents.ts、vue-support-parent-starter/pages/software/src/commands.ts、vue-support-parent-starter/pages/software/src/index.ts
- 当前有效口径：前端包 @pages/software；入口 src/index.ts；依赖内部包 4 个
- 易踩坑：待人工补充：本次为 2026-12-14 自动源码扫描填充（索引/@Spi/端点/依赖/入口），边界判断与坑位需模块 owner 复核
- 最近一次大任务结论：2026-12-14 批量扫描填充 §1/§2/§3/§7（证据：temp/module-fill-report.txt；ops/gen-module-docs.ps1 -Verify）
