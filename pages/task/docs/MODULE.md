模块：@pages/task｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/task｜构建：package.json｜最后更新：2026-12-21

## 1. 模块说明

- 一句话定位：任务中心前端包，只承载异步任务监控页 `/task/async`（数据全部来自 `/v2/asynctask/**`）。
- 依赖方向：上游 `@repo/core`、`@repo/utils`、`@repo/pinia`、`@repo/ui`、`@repo/theme`（命令面板契约）；下游为宿主应用（monitor / system）经 `taskRoutes` / `taskMenus` 与 `@pages/task` 包入口装配。
- 边界：归属本模块的只有异步任务监控的展示与交互；定时调度（cron / 选主 / misfire）归 `@pages/job`，任务执行语义归后端 asynctask 底座。**任务派发的人机管理面已于 2026-12-18 退役**，本包不再持有派发页面、派发 API 与派发类型。
- 装配入口：包入口 `src/index.ts`（`registerMenuViewModules` + 导出 `taskRoutes`/`taskMenus`/类型/API）。
- 协作契约：提供 SPI：无；消费 SPI：无（前端包，`ServiceProvider` 命中 0 处）。
- 协作契约（与相邻模块）：`/v2/asynctask/**` 归 `spring-support-asynctask-starter`；`@pages/job` 负责调度域页面。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 异步任务监控页（`/task/async`）：6 张引擎统计卡 / 处理器指标表 / 状态分段与处理器下拉与关键词筛选 / 最近条数下拉 / 详情抽屉与复制任务 ID / 取消（确认框取消与确认双路径）/ 指标刷新 / 暗色 | 支持 | 原始验收 54/54；2026-12-21 复验 54/54，42 张新截图与 `results-replay-20261221T105551Z.json`；报告 `D:\ch\验收报告\02-监控\异步任务监控\异步任务监控.md` |
| 异步任务实时流（`/v2/asynctask/stream` 原始 `SseEmitter`） | 不支持（浏览器） | 该端点鉴权走请求头，浏览器 `EventSource` 无法带 Bearer；页面按「活跃任务 3s 轮询 + 手动刷新 + 界面标注」实现，不伪造实时 |
| 任务中心菜单与路由（`/task` 分组 → `/task/async` 叶子；`redirect` 指异步任务） | 支持 | `src/routes/index.ts` 的 `taskRoutes`/`taskMenus`；monitor 与 system 宿主均经 `@pages/task` 安装 |
| F2 页面命令（命令面板「任务中心 → 异步任务」） | 支持 | `src/commands.ts`（`matchPaths: ["/task"]`，path `/task/async`） |
| 任务派发管理页（`/task/dispatch`）、派发/节点/元信息 API、派发实时 SSE | 不支持（2026-12-18 已退役） | 后端 `/v2/taskdistribution` 只保留 submit/status/cancel/result 四个机器端点；页面、`api/taskApi.ts`、`composables/useTaskRealtime.ts`、派发类型已删除 |

| 异步任务页 UI 与调度中心统一（`.sched-center` + `.sc-head` + `.collect-stats`/`ReStatCard` + `.sc-card` + 胶囊 CTA） | 支持 | 2026-12-19 重构：根容器 `sched-center at-page`、页头 `sc-head__title`（46×5 主色标尺）、6 张 `ReStatCard`、筛选/列表/指标三张 `sc-card`；共享基线来自 `@repo/theme/styles/scheduler.css`，task/job 两包同源；`vue-tsc` 定向检查 `pages/task` 0 错误（仅 `packages/ui` 既有 1 条）；报告 `D:\ch\验收报告\02-监控\异步任务页UI重构\` |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | @pages/task | 不支持 | 前端包，源码内 `@Spi`/`ServiceProvider` 命中 0 处、无 `META-INF/extensions` 索引；本模块无 SPI 提供与消费 |

## 4. 任务：已完成

- ~~任务派发人机面退役（前端侧）~~（2026-12-19，证据：删除 `views/DispatchManage.vue`、`api/taskApi.ts`、`composables/useTaskRealtime.ts`；`api/types.ts` 去掉 `DispatchTask/DispatchTaskDetail/DispatchMeta/DispatchNode/DispatchCreateRequest`；`routes/index.ts` 只留 `/task/async` 且 `redirect` 改指异步任务；`index.ts` 去掉 `views/task/dispatch` 菜单映射与 `taskApi` 导出；`commands.ts` 命令改「异步任务」；`apps/vue-support-monitor-starter` 的 vite/tsconfig/router 三处注释同步；全仓 grep `DispatchManage|taskApi|useTaskRealtime|DispatchTask|/task/dispatch` 在源码内为 0（仅保留退役说明注释））
- ~~异步任务监控页生产级逐控件浏览器验收（54/54）~~（2026-12-18，证据：`D:\ch\验收报告\02-监控\异步任务监控\异步任务监控.md` + 同目录 51 张断言截图与 `results.json`；探针 `temp/asy-accept/fast.mjs` + 驱动 `fast-run.ps1`）
- ~~异步任务监控页真实浏览器完整复验（54/54）~~（2026-12-21，证据：同一报告 §七、42 张 `复验-20261221T105551Z-*` 截图及 `results-replay-20261221T105551Z.json`；真实 GROOVY 成功、dispatch 无执行器失败、排队/取消状态与四任务终态清理均已回读）
- ~~异步任务监控页：`/task/async` 快照列表 + 引擎统计 + 处理器指标 + 取消/详情~~（2026-12-17，证据：新增 `AsyncTaskMonitor.vue`/`asyncTaskApi.ts`、`task` 路由与菜单补子项；数据全部走 `/v2/asynctask/**`，活跃任务 3s 轮询）
- ~~本轮修出的三处真实缺陷：后端 `/v2/asynctask` 404（自动配置未注册控制器）/ `Task` 直出序列化为 `{}`（改 `TaskSnapshot`）/ 条数下拉切换不重新取数（补 `watch(limit)`）~~（2026-12-17，证据：同报告「本轮发现并修复的缺陷」节）
- ~~任务派发页历史验收（2026-12-14~16：筛选/计数/详情抽屉/新建派发/批量条/实时 SSE，34/34、49/49、18/19 等轮次）~~（历史证据保留在 `D:\ch\验收报告\02-监控\任务派发页生产级验收\`；页面已于 2026-12-18 退役，不再维护）
- ~~功能矩阵与 SPI 矩阵扫描填充~~（2026-12-14，证据：源码扫描 SPI 索引/@Spi/端点/依赖，`gen-module-docs -Verify`）

- ~~异步任务页按「调度管理」设计语言重构~~（2026-12-19，证据：根容器改 `.sched-center.at-page`（渐变底/大圆角/纵向滚动）、页头换 `.sc-head` 大标题 + 46×5 主色标尺 + 胶囊 CTA（`.sc-cta`）、统计带改 `.collect-stats` + `ReStatCard` 六卡、筛选条与列表/指标两张卡统一 `.sc-card`（替代 `el-card`）、删除旧 `.at-page__header/__title/__stat` 视觉；同时修 `src/index.ts` 的菜单映射导入路径（`./AsyncTaskMonitor.vue` → `./views/AsyncTaskMonitor.vue`，原路径不存在会导致该菜单懒加载 404）；`vue-tsc` 定向检查 `pages/task` 0 错误（仅 `packages/ui` 既有 1 条））

## 5. 任务：进行中

- 无。

## 6. 任务：未完成

- 浏览器复验：退役后需要在宿主（monitor 8848 / system 8096）里确认「任务中心」只剩「异步任务」一项、直接访问 `#/task/dispatch` 走路由兜底而非白屏。当前未跑（共享 8848 属主易主 + 后端未部署本次改动）。
- 异步任务 SSE 的浏览器侧仍不支持（Bearer 头限制），如需实时化要后端提供 Cookie/查询参数鉴权或前端网关代理，未排期。

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`src/views/AsyncTaskMonitor.vue`（唯一页面）、`src/api/asyncTaskApi.ts`（全部 `/v2/asynctask` 调用）、`src/api/types.ts`（`AsyncTaskSnapshot`/`AsyncTaskStats`/`AsyncTaskHandlerMetric`）、`src/routes/index.ts`（`/task/async`）、`src/index.ts`（菜单映射与导出）、`src/commands.ts`（F2 命令）。
- 当前有效口径：
  - 任务中心只有一个叶子页「异步任务」；`/task` 的 `redirect` 指向 `/task/async`，不再有 `/task/dispatch`。
  - 数据口径全部是 `/v2/asynctask/**`：统计/指标/最近/详情/取消；活跃任务 3s 轮询，SSE 仅作后端能力保留，浏览器不用。
  - 菜单映射键必须与后端菜单 `component` 一致（`views/task/async/index.vue`）；派发页的映射键已删除，若某库 `sys_menu` 仍留 `views/task/dispatch/index.vue` 行会解析不到组件，需清理数据侧菜单行。
- 易踩坑：
  - **`@repo/utils` 链式 `http().post(url)` 只接 URL**，请求体必须 `.data(body)`（历史事故，写 `post(url, body)` 会静默丢体）。
  - 后端返回 `ResponseEntity` 时不会套 `{code,data}` 信封；本包只读 asynctask 的 `Map`/record 端点，均已按 `res.data` 读取。
  - ReTable 勾选模型与 `selectedTasks` 不同步：批量操作后要重进页面再勾选（历史实测）。
- 最近一次大任务结论：2026-12-21 复验 `/task/async` 全部 54 项通过。真实 GROOVY 脚本成功；dispatch 真实失败与排队/取消状态均有后端回读；4 条夹具收尾全部为终态。报告及本轮 42 张截图见 `D:\ch\验收报告\02-监控\异步任务监控\异步任务监控.md` §七。此前 2026-12-19 的派发人机面退役结论仍有效，后端 `TaskDistributionController` 只保留 4 个机器端点。
