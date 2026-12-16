模块：@pages/actuator｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/actuator｜构建：package.json｜最后更新：2026-12-14

## 1. 模块说明

- 一句话定位：@pages/actuator 模块（vue-support-parent-starter/pages/actuator，json 构建）
- 依赖方向：上游（本模块依赖）／下游（依赖本模块）
- 边界：归属本模块的业务／不归属（见规则.md R1/R2）
- 装配入口：包入口 src/index.ts；exports：.、./*
- 协作契约：提供 SPI：无；消费 SPI：无（ServiceProvider.of 命中 0 处）
- 协作契约（与相邻模块）：

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/api/actuatorApi.ts | 支持 | vue-support-parent-starter/pages/actuator/src/api/actuatorApi.ts |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/api/actuatorCardApi.ts | 支持 | vue-support-parent-starter/pages/actuator/src/api/actuatorCardApi.ts |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/cards/ActuatorBeansCard.vue | 支持 | vue-support-parent-starter/pages/actuator/src/cards/ActuatorBeansCard.vue |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/cards/ActuatorEnvCard.vue | 支持 | vue-support-parent-starter/pages/actuator/src/cards/ActuatorEnvCard.vue |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/cards/ActuatorHealthCard.vue | 支持 | vue-support-parent-starter/pages/actuator/src/cards/ActuatorHealthCard.vue |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/cards/ActuatorInfoCard.vue | 支持 | vue-support-parent-starter/pages/actuator/src/cards/ActuatorInfoCard.vue |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/cards/ActuatorLoggersCard.vue | 支持 | vue-support-parent-starter/pages/actuator/src/cards/ActuatorLoggersCard.vue |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/cards/ActuatorMappingsCard.vue | 支持 | vue-support-parent-starter/pages/actuator/src/cards/ActuatorMappingsCard.vue |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/cards/ActuatorMetricsCard.vue | 支持 | vue-support-parent-starter/pages/actuator/src/cards/ActuatorMetricsCard.vue |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/cards/ActuatorPrometheusCard.vue | 支持 | vue-support-parent-starter/pages/actuator/src/cards/ActuatorPrometheusCard.vue |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/cards/ActuatorScheduledTasksCard.vue | 支持 | vue-support-parent-starter/pages/actuator/src/cards/ActuatorScheduledTasksCard.vue |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/cards/ActuatorThreadsCard.vue | 支持 | vue-support-parent-starter/pages/actuator/src/cards/ActuatorThreadsCard.vue |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/cards/CardBody.vue | 支持 | vue-support-parent-starter/pages/actuator/src/cards/CardBody.vue |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/cards/parts/CardKpi.vue | 支持 | vue-support-parent-starter/pages/actuator/src/cards/parts/CardKpi.vue |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/cards/parts/CardList.vue | 支持 | vue-support-parent-starter/pages/actuator/src/cards/parts/CardList.vue |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/cards/parts/types.ts | 支持 | vue-support-parent-starter/pages/actuator/src/cards/parts/types.ts |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/cards/prometheus.ts | 支持 | vue-support-parent-starter/pages/actuator/src/cards/prometheus.ts |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/cards/useCardResource.ts | 支持 | vue-support-parent-starter/pages/actuator/src/cards/useCardResource.ts |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/cards/useMetricRows.ts | 支持 | vue-support-parent-starter/pages/actuator/src/cards/useMetricRows.ts |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/commands.ts | 支持 | vue-support-parent-starter/pages/actuator/src/commands.ts |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/endpoints.ts | 支持 | vue-support-parent-starter/pages/actuator/src/endpoints.ts |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/index.ts | 支持 | vue-support-parent-starter/pages/actuator/src/index.ts |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/install.ts | 支持 | vue-support-parent-starter/pages/actuator/src/install.ts |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/monitor/actuatorCards.ts | 支持 | vue-support-parent-starter/pages/actuator/src/monitor/actuatorCards.ts |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/routes/index.ts | 支持 | vue-support-parent-starter/pages/actuator/src/routes/index.ts |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/tabs.ts | 支持 | vue-support-parent-starter/pages/actuator/src/tabs.ts |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/views/ActTablePager.vue | 支持 | vue-support-parent-starter/pages/actuator/src/views/ActTablePager.vue |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/views/ActuatorPage.vue | 支持 | vue-support-parent-starter/pages/actuator/src/views/ActuatorPage.vue |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/views/csvExport.ts | 支持 | vue-support-parent-starter/pages/actuator/src/views/csvExport.ts |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/views/Sparkline.vue | 支持 | vue-support-parent-starter/pages/actuator/src/views/Sparkline.vue |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/views/tabs/BeansView.vue | 支持 | vue-support-parent-starter/pages/actuator/src/views/tabs/BeansView.vue |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/views/tabs/ConditionsView.vue | 支持 | vue-support-parent-starter/pages/actuator/src/views/tabs/ConditionsView.vue |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/views/tabs/ConfigPropsView.vue | 支持 | vue-support-parent-starter/pages/actuator/src/views/tabs/ConfigPropsView.vue |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/views/tabs/EnvView.vue | 支持 | vue-support-parent-starter/pages/actuator/src/views/tabs/EnvView.vue |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/views/tabs/HealthView.vue | 支持 | vue-support-parent-starter/pages/actuator/src/views/tabs/HealthView.vue |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/views/tabs/InfoView.vue | 支持 | vue-support-parent-starter/pages/actuator/src/views/tabs/InfoView.vue |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/views/tabs/LoggersView.vue | 支持 | vue-support-parent-starter/pages/actuator/src/views/tabs/LoggersView.vue |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/views/tabs/MappingsView.vue | 支持 | vue-support-parent-starter/pages/actuator/src/views/tabs/MappingsView.vue |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/views/tabs/MetricsView.vue | 支持 | vue-support-parent-starter/pages/actuator/src/views/tabs/MetricsView.vue |
| 页面/视图 vue-support-parent-starter/pages/actuator/src/views/tabs/ScheduledTasksView.vue | 支持 | vue-support-parent-starter/pages/actuator/src/views/tabs/ScheduledTasksView.vue |
| 其余页面/视图（共 45 个） | 支持 | 扫描计数页面文件 45 个 |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | @pages/actuator | 不支持 | 扫描依据：前端包源码 45 个文件内 @Spi/ServiceProvider 命中 0 处、无 META-INF/extensions 索引；本模块无 SPI 提供与消费 |

## 4. 任务：已完成

- ~~功能矩阵与 SPI 矩阵扫描填充~~（2026-12-14，证据：源码扫描 SPI 索引/@Spi/端点/依赖，汇总 temp/module-fill-report.txt；gen-module-docs -Verify）
- ~~日志级别表与定时任务可编辑表切换至 ReTable 虚拟滚动~~（2026-12-15，证据：`LoggersView.vue` 提交 `6d9d29ffe`（级别下拉走方法回调，不回写行字段）、`ScheduledTasksView.vue` 随同步提交 `1e9b84e60`；ScheduledTasks 单项检查 EXIT=2 仅无关 `MetricsView` 既有 TS7006、目标文件零新增，编码 BOM=0/FFFD=0；浏览器复验待环境恢复）

## 5. 任务：进行中

- 暂无

## 6. 任务：未完成

- 暂无

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：vue-support-parent-starter/pages/actuator/src/api/actuatorApi.ts、vue-support-parent-starter/pages/actuator/src/api/actuatorCardApi.ts、vue-support-parent-starter/pages/actuator/src/cards/ActuatorBeansCard.vue、vue-support-parent-starter/pages/actuator/src/cards/ActuatorEnvCard.vue
- 当前有效口径：前端包 @pages/actuator；入口 src/index.ts；依赖内部包 3 个
- 易踩坑：待人工补充：本次为 2026-12-14 自动源码扫描填充（索引/@Spi/端点/依赖/入口），边界判断与坑位需模块 owner 复核
- 最近一次大任务结论：2026-12-14 批量扫描填充 §1/§2/§3/§7（证据：temp/module-fill-report.txt；ops/gen-module-docs.ps1 -Verify）
