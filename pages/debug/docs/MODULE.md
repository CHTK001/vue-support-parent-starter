模块：@pages/debug｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/debug｜构建：package.json｜最后更新：2026-12-14

## 1. 模块说明

- 一句话定位：@pages/debug 模块（vue-support-parent-starter/pages/debug，json 构建）
- 依赖方向：上游（本模块依赖）／下游（依赖本模块）
- 边界：归属本模块的业务／不归属（见规则.md R1/R2）
- 装配入口：包入口 ./src/index.ts；exports：.、./*
- 协作契约：提供 SPI：无；消费 SPI：无（ServiceProvider.of 命中 0 处）
- 协作契约（与相邻模块）：

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 页面/视图 vue-support-parent-starter/pages/debug/src/api/index.ts | 支持 | vue-support-parent-starter/pages/debug/src/api/index.ts |
| 页面/视图 vue-support-parent-starter/pages/debug/src/commands.ts | 支持 | vue-support-parent-starter/pages/debug/src/commands.ts |
| 页面/视图 vue-support-parent-starter/pages/debug/src/index.ts | 支持 | vue-support-parent-starter/pages/debug/src/index.ts |
| 页面/视图 vue-support-parent-starter/pages/debug/src/install.ts | 支持 | vue-support-parent-starter/pages/debug/src/install.ts |
| 页面/视图 vue-support-parent-starter/pages/debug/src/routes/index.ts | 支持 | vue-support-parent-starter/pages/debug/src/routes/index.ts |
| 页面/视图 vue-support-parent-starter/pages/debug/src/views/BrowserWorkbench.vue | 支持 | vue-support-parent-starter/pages/debug/src/views/BrowserWorkbench.vue |
| 页面/视图 vue-support-parent-starter/pages/debug/src/views/tshark/chartTheme.ts | 支持 | vue-support-parent-starter/pages/debug/src/views/tshark/chartTheme.ts |
| 页面/视图 vue-support-parent-starter/pages/debug/src/views/tshark/lifecyclePhases.ts | 支持 | vue-support-parent-starter/pages/debug/src/views/tshark/lifecyclePhases.ts |
| 页面/视图 vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkCapture.vue | 支持 | vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkCapture.vue |
| 页面/视图 vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkCreateDialog.vue | 支持 | vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkCreateDialog.vue |
| 页面/视图 vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkFilterBar.vue | 支持 | vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkFilterBar.vue |
| 页面/视图 vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkFlowPanel.vue | 支持 | vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkFlowPanel.vue |
| 页面/视图 vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkHttpBody.vue | 支持 | vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkHttpBody.vue |
| 页面/视图 vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkHttpInfo.vue | 支持 | vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkHttpInfo.vue |
| 页面/视图 vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkInsightsPanel.vue | 支持 | vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkInsightsPanel.vue |
| 页面/视图 vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkInstallDialog.vue | 支持 | vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkInstallDialog.vue |
| 页面/视图 vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkLifecycleDialog.vue | 支持 | vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkLifecycleDialog.vue |
| 页面/视图 vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkPacketDetail.vue | 支持 | vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkPacketDetail.vue |
| 页面/视图 vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkPacketPanel.vue | 支持 | vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkPacketPanel.vue |
| 页面/视图 vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkPcapAnalysis.vue | 支持 | vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkPcapAnalysis.vue |
| 页面/视图 vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkRestoreMatrix.vue | 支持 | vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkRestoreMatrix.vue |
| 页面/视图 vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkSessionDetailDialog.vue | 支持 | vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkSessionDetailDialog.vue |
| 页面/视图 vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkStatsPanel.vue | 支持 | vue-support-parent-starter/pages/debug/src/views/tshark/ScTsharkStatsPanel.vue |
| 页面/视图 vue-support-parent-starter/pages/debug/src/views/tshark/sessionView.ts | 支持 | vue-support-parent-starter/pages/debug/src/views/tshark/sessionView.ts |
| 页面/视图 vue-support-parent-starter/pages/debug/src/views/tshark/tsharkFormat.ts | 支持 | vue-support-parent-starter/pages/debug/src/views/tshark/tsharkFormat.ts |
| 页面/视图 vue-support-parent-starter/pages/debug/src/views/tshark/TsharkSessionActions.vue | 支持 | vue-support-parent-starter/pages/debug/src/views/tshark/TsharkSessionActions.vue |
| 页面/视图 vue-support-parent-starter/pages/debug/src/views/tshark/TsharkSessionStage.vue | 支持 | vue-support-parent-starter/pages/debug/src/views/tshark/TsharkSessionStage.vue |
| 页面/视图 vue-support-parent-starter/pages/debug/src/views/tshark/types.ts | 支持 | vue-support-parent-starter/pages/debug/src/views/tshark/types.ts |
| 页面/视图 vue-support-parent-starter/pages/debug/src/views/tshark/useTshark.ts | 支持 | vue-support-parent-starter/pages/debug/src/views/tshark/useTshark.ts |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | @pages/debug | 不支持 | 扫描依据：前端包源码 29 个文件内 @Spi/ServiceProvider 命中 0 处、无 META-INF/extensions 索引；本模块无 SPI 提供与消费 |

## 4. 任务：已完成

- ~~功能矩阵与 SPI 矩阵扫描填充~~（2026-12-14，证据：源码扫描 SPI 索引/@Spi/端点/依赖，汇总 temp/module-fill-report.txt；gen-module-docs -Verify）

- ~~TShark 抓包各面板空态去除已删除的 ReEmpty modern 布局用法~~（2026-12-21，证据：`ScTsharkCapture/FlowPanel/InsightsPanel/LifecycleDialog/PacketDetail/StatsPanel.vue` 共 11 处 ReEmpty 走默认 el；源码扫描 ReEmpty modern = 0；BOM=0/U+FFFD=0）

## 5. 任务：进行中

- 暂无

## 6. 任务：未完成

- 暂无

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：vue-support-parent-starter/pages/debug/src/api/index.ts、vue-support-parent-starter/pages/debug/src/commands.ts、vue-support-parent-starter/pages/debug/src/index.ts、vue-support-parent-starter/pages/debug/src/install.ts
- 当前有效口径：前端包 @pages/debug；入口 ./src/index.ts；依赖内部包 6 个
- 易踩坑：待人工补充：本次为 2026-12-14 自动源码扫描填充（索引/@Spi/端点/依赖/入口），边界判断与坑位需模块 owner 复核
- 最近一次大任务结论：2026-12-14 批量扫描填充 §1/§2/§3/§7（证据：temp/module-fill-report.txt；ops/gen-module-docs.ps1 -Verify）
