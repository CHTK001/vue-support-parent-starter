模块：@pages/datasource-hub｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/datasource-hub｜构建：package.json｜最后更新：2026-12-14

## 1. 模块说明

- 一句话定位：@pages/datasource-hub 模块（vue-support-parent-starter/pages/datasource-hub，json 构建）
- 依赖方向：上游（本模块依赖）／下游（依赖本模块）
- 边界：归属本模块的业务／不归属（见规则.md R1/R2）
- 装配入口：包入口 src/index.ts；exports：.、./*
- 协作契约：提供 SPI：无；消费 SPI：无（ServiceProvider.of 命中 0 处）
- 协作契约（与相邻模块）：

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 页面/视图 vue-support-parent-starter/pages/datasource-hub/src/api/dsHubApi.ts | 支持 | vue-support-parent-starter/pages/datasource-hub/src/api/dsHubApi.ts |
| 页面/视图 vue-support-parent-starter/pages/datasource-hub/src/commands.ts | 支持 | vue-support-parent-starter/pages/datasource-hub/src/commands.ts |
| 页面/视图 vue-support-parent-starter/pages/datasource-hub/src/components/DdlResultTable.ts | 支持 | vue-support-parent-starter/pages/datasource-hub/src/components/DdlResultTable.ts |
| 页面/视图 vue-support-parent-starter/pages/datasource-hub/src/components/QueryResultTable.ts | 支持 | vue-support-parent-starter/pages/datasource-hub/src/components/QueryResultTable.ts |
| 页面/视图 vue-support-parent-starter/pages/datasource-hub/src/composables/useConfigIo.ts | 支持 | vue-support-parent-starter/pages/datasource-hub/src/composables/useConfigIo.ts |
| 页面/视图 vue-support-parent-starter/pages/datasource-hub/src/composables/useDsHubCore.ts | 支持 | vue-support-parent-starter/pages/datasource-hub/src/composables/useDsHubCore.ts |
| 页面/视图 vue-support-parent-starter/pages/datasource-hub/src/composables/useSqlConsole.ts | 支持 | vue-support-parent-starter/pages/datasource-hub/src/composables/useSqlConsole.ts |
| 页面/视图 vue-support-parent-starter/pages/datasource-hub/src/dsHubUtils.ts | 支持 | vue-support-parent-starter/pages/datasource-hub/src/dsHubUtils.ts |
| 页面/视图 vue-support-parent-starter/pages/datasource-hub/src/index.ts | 支持 | vue-support-parent-starter/pages/datasource-hub/src/index.ts |
| 页面/视图 vue-support-parent-starter/pages/datasource-hub/src/install.ts | 支持 | vue-support-parent-starter/pages/datasource-hub/src/install.ts |
| 页面/视图 vue-support-parent-starter/pages/datasource-hub/src/routes.ts | 支持 | vue-support-parent-starter/pages/datasource-hub/src/routes.ts |
| 页面/视图 vue-support-parent-starter/pages/datasource-hub/src/views/DsHubView.vue | 支持 | vue-support-parent-starter/pages/datasource-hub/src/views/DsHubView.vue |
| 页面/视图 vue-support-parent-starter/pages/datasource-hub/src/views/panels/CalcitePanel.vue | 支持 | vue-support-parent-starter/pages/datasource-hub/src/views/panels/CalcitePanel.vue |
| 页面/视图 vue-support-parent-starter/pages/datasource-hub/src/views/panels/MaterializedPanel.vue | 支持 | vue-support-parent-starter/pages/datasource-hub/src/views/panels/MaterializedPanel.vue |
| 页面/视图 vue-support-parent-starter/pages/datasource-hub/src/views/panels/OverviewPanel.vue | 支持 | vue-support-parent-starter/pages/datasource-hub/src/views/panels/OverviewPanel.vue |
| 页面/视图 vue-support-parent-starter/pages/datasource-hub/src/views/panels/PartitionPanel.vue | 支持 | vue-support-parent-starter/pages/datasource-hub/src/views/panels/PartitionPanel.vue |
| 页面/视图 vue-support-parent-starter/pages/datasource-hub/src/views/panels/ShardingPanel.vue | 支持 | vue-support-parent-starter/pages/datasource-hub/src/views/panels/ShardingPanel.vue |
| 页面/视图 vue-support-parent-starter/pages/datasource-hub/src/views/panels/TablesPanel.vue | 支持 | vue-support-parent-starter/pages/datasource-hub/src/views/panels/TablesPanel.vue |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | @pages/datasource-hub | 不支持 | 扫描依据：前端包源码 18 个文件内 @Spi/ServiceProvider 命中 0 处、无 META-INF/extensions 索引；本模块无 SPI 提供与消费 |

## 4. 任务：已完成

- ~~功能矩阵与 SPI 矩阵扫描填充~~（2026-12-14，证据：源码扫描 SPI 索引/@Spi/端点/依赖，汇总 temp/module-fill-report.txt；gen-module-docs -Verify）

## 5. 任务：进行中

- 暂无

## 6. 任务：未完成

- `ShardingPanel.vue` / `CalcitePanel.vue` 编辑弹窗内成员表保留 `el-table`（原因：行内是名称/台账下拉/JDBC URL/用户名/密码/驱动类输入与「测试/删」按钮，且按 `$index` 增删行；已存在同名 `memberDetailColumns` 仅供展开只读明细用，两者不要混用。前置：先验证 vxe 插槽行同一性与行内输入事件链，再逐表切换）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：vue-support-parent-starter/pages/datasource-hub/src/api/dsHubApi.ts、vue-support-parent-starter/pages/datasource-hub/src/commands.ts、vue-support-parent-starter/pages/datasource-hub/src/components/DdlResultTable.ts、vue-support-parent-starter/pages/datasource-hub/src/components/QueryResultTable.ts
- 当前有效口径：前端包 @pages/datasource-hub；入口 src/index.ts；依赖内部包 4 个
- 易踩坑：待人工补充：本次为 2026-12-14 自动源码扫描填充（索引/@Spi/端点/依赖/入口），边界判断与坑位需模块 owner 复核
- 最近一次大任务结论：2026-12-14 批量扫描填充 §1/§2/§3/§7（证据：temp/module-fill-report.txt；ops/gen-module-docs.ps1 -Verify）
