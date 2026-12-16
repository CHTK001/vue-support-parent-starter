模块：@pages/monitor｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/monitor｜构建：package.json｜最后更新：2026-12-14

## 1. 模块说明

- 一句话定位：@pages/monitor 模块（vue-support-parent-starter/pages/monitor，json 构建）
- 依赖方向：上游（本模块依赖）／下游（依赖本模块）
- 边界：归属本模块的业务／不归属（见规则.md R1/R2）
- 装配入口：包入口 ./src/index.ts；exports：.、./*
- 协作契约：提供 SPI：无；消费 SPI：无（ServiceProvider.of 命中 0 处）
- 协作契约（与相邻模块）：

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 页面/视图 vue-support-parent-starter/pages/monitor/src/api/aiAnalyze.ts | 支持 | vue-support-parent-starter/pages/monitor/src/api/aiAnalyze.ts |
| 页面/视图 vue-support-parent-starter/pages/monitor/src/api/index.ts | 支持 | vue-support-parent-starter/pages/monitor/src/api/index.ts |
| 页面/视图 vue-support-parent-starter/pages/monitor/src/api/monitorApi.ts | 支持 | vue-support-parent-starter/pages/monitor/src/api/monitorApi.ts |
| 页面/视图 vue-support-parent-starter/pages/monitor/src/api/monitorNodesApi.ts | 支持 | vue-support-parent-starter/pages/monitor/src/api/monitorNodesApi.ts |
| 页面/视图 vue-support-parent-starter/pages/monitor/src/commands.ts | 支持 | vue-support-parent-starter/pages/monitor/src/commands.ts |
| 页面/视图 vue-support-parent-starter/pages/monitor/src/index.ts | 支持 | vue-support-parent-starter/pages/monitor/src/index.ts |
| 页面/视图 vue-support-parent-starter/pages/monitor/src/install.ts | 支持 | vue-support-parent-starter/pages/monitor/src/install.ts |
| 页面/视图 vue-support-parent-starter/pages/monitor/src/router/index.ts | 支持 | vue-support-parent-starter/pages/monitor/src/router/index.ts |
| 页面/视图 vue-support-parent-starter/pages/monitor/src/routes.ts | 支持 | vue-support-parent-starter/pages/monitor/src/routes.ts |
| 页面/视图 vue-support-parent-starter/pages/monitor/src/utils/autoRefresh.ts | 支持 | vue-support-parent-starter/pages/monitor/src/utils/autoRefresh.ts |
| 页面/视图 vue-support-parent-starter/pages/monitor/src/utils/confirmThen.ts | 支持 | vue-support-parent-starter/pages/monitor/src/utils/confirmThen.ts |
| 页面/视图 vue-support-parent-starter/pages/monitor/src/utils/dialogPrerender.ts | 支持 | vue-support-parent-starter/pages/monitor/src/utils/dialogPrerender.ts |
| 页面/视图 vue-support-parent-starter/pages/monitor/src/views/agents/ScAgentList.vue | 支持 | vue-support-parent-starter/pages/monitor/src/views/agents/ScAgentList.vue |
| 页面/视图 vue-support-parent-starter/pages/monitor/src/views/alarm/alarmView.ts | 支持 | vue-support-parent-starter/pages/monitor/src/views/alarm/alarmView.ts |
| 页面/视图 vue-support-parent-starter/pages/monitor/src/views/alarm/liveChannel.ts | 支持 | vue-support-parent-starter/pages/monitor/src/views/alarm/liveChannel.ts |
| 页面/视图 vue-support-parent-starter/pages/monitor/src/views/AlarmsView.vue | 支持 | vue-support-parent-starter/pages/monitor/src/views/AlarmsView.vue |
| 页面/视图 vue-support-parent-starter/pages/monitor/src/views/assets/ReAssetList.vue | 支持 | vue-support-parent-starter/pages/monitor/src/views/assets/ReAssetList.vue |
| 页面/视图 vue-support-parent-starter/pages/monitor/src/views/assets/ScAssetCenter.vue | 支持 | vue-support-parent-starter/pages/monitor/src/views/assets/ScAssetCenter.vue |
| 页面/视图 vue-support-parent-starter/pages/monitor/src/views/config/ScConfigPanel.vue | 支持 | vue-support-parent-starter/pages/monitor/src/views/config/ScConfigPanel.vue |
| 页面/视图 vue-support-parent-starter/pages/monitor/src/views/ConfigView.vue | 支持 | vue-support-parent-starter/pages/monitor/src/views/ConfigView.vue |
| 页面/视图 vue-support-parent-starter/pages/monitor/src/views/OnlineNodesView.vue | 支持 | vue-support-parent-starter/pages/monitor/src/views/OnlineNodesView.vue |
| 页面/视图 vue-support-parent-starter/pages/monitor/src/views/overview/ScOverview.vue | 支持 | vue-support-parent-starter/pages/monitor/src/views/overview/ScOverview.vue |
| 页面/视图 vue-support-parent-starter/pages/monitor/src/views/ReRelationGraphLab.vue | 支持 | vue-support-parent-starter/pages/monitor/src/views/ReRelationGraphLab.vue |
| 页面/视图 vue-support-parent-starter/pages/monitor/src/views/ReRemoteSelectLab.vue | 支持 | vue-support-parent-starter/pages/monitor/src/views/ReRemoteSelectLab.vue |
| 页面/视图 vue-support-parent-starter/pages/monitor/src/views/ReTableLab.vue | 支持 | vue-support-parent-starter/pages/monitor/src/views/ReTableLab.vue |
| 页面/视图 vue-support-parent-starter/pages/monitor/src/views/ScAssetList.vue | 支持 | vue-support-parent-starter/pages/monitor/src/views/ScAssetList.vue |
| 页面/视图 vue-support-parent-starter/pages/monitor/src/views/tasks/ScTaskList.vue | 支持 | vue-support-parent-starter/pages/monitor/src/views/tasks/ScTaskList.vue |
| 页面/视图 vue-support-parent-starter/pages/monitor/src/views/WorkbenchView.vue | 支持 | vue-support-parent-starter/pages/monitor/src/views/WorkbenchView.vue |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | @pages/monitor | 不支持 | 扫描依据：前端包源码 28 个文件内 @Spi/ServiceProvider 命中 0 处、无 META-INF/extensions 索引；本模块无 SPI 提供与消费 |

## 4. 任务：已完成

- ~~功能矩阵与 SPI 矩阵扫描填充~~（2026-12-14，证据：源码扫描 SPI 索引/@Spi/端点/依赖，汇总 temp/module-fill-report.txt；gen-module-docs -Verify）
- ~~监控 8848 UI/功能增强（概览错误文案与更新时刻、告警零数据批量按钮门控）~~（2026-12-15，证据：定向类型检查目标文件零命中、编码 BOM=0/FFFD=0；浏览器复验概览「更新于 13:53:08」、告警零数据两批量钮禁用，报告《监控管理平台生产级验收》§2026-12-15）
- ~~监控 8848 首屏挂载复验（剩余三项收口）~~（2026-12-16，证据：`boot-app-mounted` 通过（`#app` 已挂载且含完整菜单文案），探针 `temp/monitor-run-direct.mjs`，结果 `截图-20261215/results-run-direct.json`）

## 5. 任务：进行中

- P0 工作台三态修复与生产验收复跑（2026-12-14 开始，阻塞：8848 属主持续轮换、8082 间歇抖动；下一步：待 8848 空窗后用当前 dist preview 复跑 seg-wb-w1 并回写报告 §5.10）

## 6. 任务：未完成

- 暂无

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：vue-support-parent-starter/pages/monitor/src/api/aiAnalyze.ts、vue-support-parent-starter/pages/monitor/src/api/index.ts、vue-support-parent-starter/pages/monitor/src/api/monitorApi.ts、vue-support-parent-starter/pages/monitor/src/api/monitorNodesApi.ts
- 当前有效口径：前端包 @pages/monitor；入口 ./src/index.ts；依赖内部包 8 个
- 易踩坑：待人工补充：本次为 2026-12-14 自动源码扫描填充（索引/@Spi/端点/依赖/入口），边界判断与坑位需模块 owner 复核
- 最近一次大任务结论：2026-12-14 批量扫描填充 §1/§2/§3/§7（证据：temp/module-fill-report.txt；ops/gen-module-docs.ps1 -Verify）
