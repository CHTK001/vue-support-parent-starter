模块：@pages/apm｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/apm｜构建：package.json｜最后更新：2026-12-14

## 1. 模块说明

- 一句话定位：@pages/apm 模块（vue-support-parent-starter/pages/apm，json 构建）
- 依赖方向：上游（本模块依赖）／下游（依赖本模块）
- 边界：归属本模块的业务／不归属（见规则.md R1/R2）
- 装配入口：包入口 src/index.ts；exports：.、./*
- 协作契约：提供 SPI：无；消费 SPI：无（ServiceProvider.of 命中 0 处）
- 协作契约（与相邻模块）：

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 页面/视图 vue-support-parent-starter/pages/apm/src/api/apmApi.ts | 支持 | vue-support-parent-starter/pages/apm/src/api/apmApi.ts |
| 页面/视图 vue-support-parent-starter/pages/apm/src/commands.ts | 支持 | vue-support-parent-starter/pages/apm/src/commands.ts |
| 页面/视图 vue-support-parent-starter/pages/apm/src/components/ApmAutoRefresh.vue | 支持 | vue-support-parent-starter/pages/apm/src/components/ApmAutoRefresh.vue |
| 页面/视图 vue-support-parent-starter/pages/apm/src/components/ApmGate.vue | 支持 | vue-support-parent-starter/pages/apm/src/components/ApmGate.vue |
| 页面/视图 vue-support-parent-starter/pages/apm/src/components/ApmGraph.vue | 支持 | vue-support-parent-starter/pages/apm/src/components/ApmGraph.vue |
| 页面/视图 vue-support-parent-starter/pages/apm/src/components/ApmOperLogPanel.vue | 支持 | vue-support-parent-starter/pages/apm/src/components/ApmOperLogPanel.vue |
| 页面/视图 vue-support-parent-starter/pages/apm/src/components/ApmTimeWindow.vue | 支持 | vue-support-parent-starter/pages/apm/src/components/ApmTimeWindow.vue |
| 页面/视图 vue-support-parent-starter/pages/apm/src/components/MetricChart.vue | 支持 | vue-support-parent-starter/pages/apm/src/components/MetricChart.vue |
| 页面/视图 vue-support-parent-starter/pages/apm/src/composables/useApmPalette.ts | 支持 | vue-support-parent-starter/pages/apm/src/composables/useApmPalette.ts |
| 页面/视图 vue-support-parent-starter/pages/apm/src/composables/useApmStatus.ts | 支持 | vue-support-parent-starter/pages/apm/src/composables/useApmStatus.ts |
| 页面/视图 vue-support-parent-starter/pages/apm/src/composables/useApmTabActivated.ts | 支持 | vue-support-parent-starter/pages/apm/src/composables/useApmTabActivated.ts |
| 页面/视图 vue-support-parent-starter/pages/apm/src/config.ts | 支持 | vue-support-parent-starter/pages/apm/src/config.ts |
| 页面/视图 vue-support-parent-starter/pages/apm/src/index.ts | 支持 | vue-support-parent-starter/pages/apm/src/index.ts |
| 页面/视图 vue-support-parent-starter/pages/apm/src/install.ts | 支持 | vue-support-parent-starter/pages/apm/src/install.ts |
| 页面/视图 vue-support-parent-starter/pages/apm/src/monitor/ApmCardBody.vue | 支持 | vue-support-parent-starter/pages/apm/src/monitor/ApmCardBody.vue |
| 页面/视图 vue-support-parent-starter/pages/apm/src/monitor/apmCards.ts | 支持 | vue-support-parent-starter/pages/apm/src/monitor/apmCards.ts |
| 页面/视图 vue-support-parent-starter/pages/apm/src/monitor/cards/ApmAlarmsCard.vue | 支持 | vue-support-parent-starter/pages/apm/src/monitor/cards/ApmAlarmsCard.vue |
| 页面/视图 vue-support-parent-starter/pages/apm/src/monitor/cards/ApmMetricsCard.vue | 支持 | vue-support-parent-starter/pages/apm/src/monitor/cards/ApmMetricsCard.vue |
| 页面/视图 vue-support-parent-starter/pages/apm/src/monitor/cards/ApmOverviewCard.vue | 支持 | vue-support-parent-starter/pages/apm/src/monitor/cards/ApmOverviewCard.vue |
| 页面/视图 vue-support-parent-starter/pages/apm/src/monitor/cards/ApmServicesCard.vue | 支持 | vue-support-parent-starter/pages/apm/src/monitor/cards/ApmServicesCard.vue |
| 页面/视图 vue-support-parent-starter/pages/apm/src/monitor/cards/ApmTracesCard.vue | 支持 | vue-support-parent-starter/pages/apm/src/monitor/cards/ApmTracesCard.vue |
| 页面/视图 vue-support-parent-starter/pages/apm/src/monitor/index.ts | 支持 | vue-support-parent-starter/pages/apm/src/monitor/index.ts |
| 页面/视图 vue-support-parent-starter/pages/apm/src/monitor/useApmCardGate.ts | 支持 | vue-support-parent-starter/pages/apm/src/monitor/useApmCardGate.ts |
| 页面/视图 vue-support-parent-starter/pages/apm/src/monitor/useApmPoll.ts | 支持 | vue-support-parent-starter/pages/apm/src/monitor/useApmPoll.ts |
| 页面/视图 vue-support-parent-starter/pages/apm/src/routes/index.ts | 支持 | vue-support-parent-starter/pages/apm/src/routes/index.ts |
| 页面/视图 vue-support-parent-starter/pages/apm/src/tabs.ts | 支持 | vue-support-parent-starter/pages/apm/src/tabs.ts |
| 页面/视图 vue-support-parent-starter/pages/apm/src/utils/format.ts | 支持 | vue-support-parent-starter/pages/apm/src/utils/format.ts |
| 页面/视图 vue-support-parent-starter/pages/apm/src/utils/timeRange.ts | 支持 | vue-support-parent-starter/pages/apm/src/utils/timeRange.ts |
| 页面/视图 vue-support-parent-starter/pages/apm/src/views/Alarms.vue | 支持 | vue-support-parent-starter/pages/apm/src/views/Alarms.vue |
| 页面/视图 vue-support-parent-starter/pages/apm/src/views/Alerts.vue | 支持 | vue-support-parent-starter/pages/apm/src/views/Alerts.vue |
| 页面/视图 vue-support-parent-starter/pages/apm/src/views/ApmSettings.vue | 支持 | vue-support-parent-starter/pages/apm/src/views/ApmSettings.vue |
| 页面/视图 vue-support-parent-starter/pages/apm/src/views/Compare.vue | 支持 | vue-support-parent-starter/pages/apm/src/views/Compare.vue |
| 页面/视图 vue-support-parent-starter/pages/apm/src/views/Endpoints.vue | 支持 | vue-support-parent-starter/pages/apm/src/views/Endpoints.vue |
| 页面/视图 vue-support-parent-starter/pages/apm/src/views/Infra3D.vue | 支持 | vue-support-parent-starter/pages/apm/src/views/Infra3D.vue |
| 页面/视图 vue-support-parent-starter/pages/apm/src/views/Logs.vue | 支持 | vue-support-parent-starter/pages/apm/src/views/Logs.vue |
| 页面/视图 vue-support-parent-starter/pages/apm/src/views/Metrics.vue | 支持 | vue-support-parent-starter/pages/apm/src/views/Metrics.vue |
| 页面/视图 vue-support-parent-starter/pages/apm/src/views/OperLog.vue | 支持 | vue-support-parent-starter/pages/apm/src/views/OperLog.vue |
| 页面/视图 vue-support-parent-starter/pages/apm/src/views/Overview.vue | 支持 | vue-support-parent-starter/pages/apm/src/views/Overview.vue |
| 页面/视图 vue-support-parent-starter/pages/apm/src/views/Profiles.vue | 支持 | vue-support-parent-starter/pages/apm/src/views/Profiles.vue |
| 页面/视图 vue-support-parent-starter/pages/apm/src/views/ServiceDetail.vue | 支持 | vue-support-parent-starter/pages/apm/src/views/ServiceDetail.vue |
| 其余页面/视图（共 45 个） | 支持 | 扫描计数页面文件 45 个 |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | @pages/apm | 不支持 | 扫描依据：前端包源码 45 个文件内 @Spi/ServiceProvider 命中 0 处、无 META-INF/extensions 索引；本模块无 SPI 提供与消费 |

## 4. 任务：已完成

- ~~功能矩阵与 SPI 矩阵扫描填充~~（2026-12-14，证据：源码扫描 SPI 索引/@Spi/端点/依赖，汇总 temp/module-fill-report.txt；gen-module-docs -Verify）

## 5. 任务：进行中

- 暂无

## 6. 任务：未完成

- 暂无

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：vue-support-parent-starter/pages/apm/src/api/apmApi.ts、vue-support-parent-starter/pages/apm/src/commands.ts、vue-support-parent-starter/pages/apm/src/components/ApmAutoRefresh.vue、vue-support-parent-starter/pages/apm/src/components/ApmGate.vue
- 当前有效口径：前端包 @pages/apm；入口 src/index.ts；依赖内部包 6 个
- 易踩坑：待人工补充：本次为 2026-12-14 自动源码扫描填充（索引/@Spi/端点/依赖/入口），边界判断与坑位需模块 owner 复核
- 最近一次大任务结论：2026-12-14 批量扫描填充 §1/§2/§3/§7（证据：temp/module-fill-report.txt；ops/gen-module-docs.ps1 -Verify）
