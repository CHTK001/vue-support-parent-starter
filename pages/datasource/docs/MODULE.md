模块：@pages/datasource｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/datasource｜构建：package.json｜最后更新：2026-12-14

## 1. 模块说明

- 一句话定位：monitor 数据中心页面包，提供数据源中心、数据同步、同步日志、备份与数据库管理台相关页面，供 monitor / collect 等宿主通过路由装配使用。
- 依赖方向：上游依赖 `@repo/core`、`@repo/ui`、`@repo/utils`、`@repo/config`、`@repo/theme`、`@repo/pinia`；下游为 monitor 宿主（`apps/vue-support-monitor-starter`）与 collect 宿主的路由聚合。
- 边界：只做页面与交互编排；数据源、同步任务、执行日志等业务规则与落库归后端 `spring-support-datapool-starter`，本模块不直接读写后端表结构，不在前端复刻校验/级联规则。
- 装配入口：`src/index.ts` 导出页面与路由；后端契约入口为 `src/api/syncTaskApi.ts`（`/ms/monitor/datasync/**`）、数据源与备份相关 API 模块。
- 协作契约（与相邻模块）：后端提供 `/ms/monitor/datasync/*`、`/ms/datasource/*`、`/ms/monitor/database-backup/*`；宿主通过路由 `/grp-data` 下的子路由挂载三页。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 数据源中心列表/状态筛选/详情页签 | 支持 | `src/views/ScDataSourceView.vue`；2026-12-13 浏览器复验 13 条真实源 |
| 数据同步任务空态/时间窗/新建与批量导入弹窗 | 支持 | `src/views/sync/SyncTaskView.vue`；2026-12-13 时间窗三档与双弹窗开/关真点通过 |
| 同步日志筛选/展开/详情/失败重跑入口 | 降级 | `src/views/sync/SyncTaskLogView.vue`；展开与详情已开，重跑未提交；台账/关键词/触发三项待同承载复验 |
| 数据源新增/编辑/删除/连通测试 | 未实测 | 仅新增弹窗打开后取消关闭，未做写操作回读 |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 本模块无 SPI 提供与消费 | - | - | @pages/datasource | 未实测 | 本模块为前端页面包，无 `META-INF/extensions`、无 `@Spi` 消费；业务能力经 HTTP 契约对接后端 |

## 4. 任务：已完成

- ~~备份浮层互斥~~（2026-12-14，证据：`DatabaseBackupView.vue` diff 与定向 vue-tsc）
- ~~数据源管理台生产验收（已测部分）~~（2026-12-14，证据：`D:\ch\验收报告\03-数据中心\数据源管理台生产验收\数据源管理台生产验收.md`，三段 49/49 与第一组写路径 8/8 已落盘并截图）

## 5. 任务：进行中

- 同步日志 P0 复验（2026-12-14 开始，阻塞：8848 承载在 preview/dev 间轮换且登录页间歇未挂载；下一步：8082 业务口与 8848 单实例稳定后复验底条/关键词/触发三项）
- 数据源管理台人眼级生产验收第二组（2026-12-14 开始，阻塞：8082 间歇 000、Obscura 跑 dist 未挂载；下一步：同一窗口内用已构建产物逐控件点击并断言请求+界面+业务状态，截图落 `D:\ch\验收报告\03-数据中心\数据源管理台生产验收\`）

## 6. 任务：未完成

- 同步日志失败重跑提交回读（原因：会生成新执行记录，需在可恢复数据集上补点；前置：统一承载后打开失败详情点“重新执行该任务”并回读新记录）
- 数据同步有任务时的行级验收（原因：当前真实库 0 任务；前置：有任务后验选中/展开/立即执行/编辑/删除取消）
- 数据源中心编辑/删除/连通测试写操作验收（原因：仅新增弹窗打开后取消；前置：用专用可恢复数据源补写后还原）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`src/views/ScDataSourceView.vue`、`src/views/sync/SyncTaskView.vue`、`src/views/sync/SyncTaskLogView.vue`、`src/api/syncTaskApi.ts`。
- 当前有效口径：同步日志底条绑筛选总数 `filteredTotal`，统计失败保留旧值并在健康区置过期提示；筛选/关键词必须 `nextTick` 后再 `reload()`。
- 易踩坑：8848 混载时动态 chunk（`ReTable-*.js`）会拉取失败造成表格空白；不要在混载实例上逐控件验收。
- 最近一次大任务结论：2026-12-13/14 三页生产级验收证据在 `D:\ch\验收报告\03-数据中心\数据中心V5三页生产级验收\`，P0 代码已修待同承载复验。
