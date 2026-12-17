模块：@pages/task｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/task｜构建：package.json｜最后更新：2026-12-15

## 1. 模块说明

- 一句话定位：@pages/task 模块（vue-support-parent-starter/pages/task，json 构建）
- 依赖方向：上游（本模块依赖）／下游（依赖本模块）
- 边界：归属本模块的业务／不归属（见规则.md R1/R2）
- 装配入口：包入口 src/index.ts；exports：.、./*
- 协作契约：提供 SPI：无；消费 SPI：无（ServiceProvider.of 命中 0 处）
- 协作契约（与相邻模块）：

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 页面/视图 vue-support-parent-starter/pages/task/src/api/taskApi.ts | 支持 | vue-support-parent-starter/pages/task/src/api/taskApi.ts |
| 页面/视图 vue-support-parent-starter/pages/task/src/api/types.ts | 支持 | vue-support-parent-starter/pages/task/src/api/types.ts |
| 页面/视图 vue-support-parent-starter/pages/task/src/commands.ts | 支持 | vue-support-parent-starter/pages/task/src/commands.ts |
| 页面/视图 vue-support-parent-starter/pages/task/src/index.ts | 支持 | vue-support-parent-starter/pages/task/src/index.ts |
| 页面/视图 vue-support-parent-starter/pages/task/src/routes/index.ts | 支持 | vue-support-parent-starter/pages/task/src/routes/index.ts |
| 页面/视图 vue-support-parent-starter/pages/task/src/views/DispatchManage.vue | 支持 | vue-support-parent-starter/pages/task/src/views/DispatchManage.vue |
| 页面/视图 vue-support-parent-starter/pages/task/src/views/AsyncTaskMonitor.vue | 支持 | vue-support-parent-starter/pages/task/src/views/AsyncTaskMonitor.vue |
| 异步任务监控页（`/task/async`）：6 张引擎统计卡 / 处理器指标表 / 状态分段与处理器下拉与关键词筛选 / 最近条数下拉 / 详情抽屉与复制任务 ID / 取消（确认框取消与确认双路径）/ 指标刷新 / 暗色 | 支持 | 生产级浏览器验收 24/24，`D:\ch\验收报告\02-监控\异步任务监控\异步任务监控.md`（16 张断言截图 + `results.json`）；探针 `temp/asy-accept/accept.mjs` |
| 异步任务实时流（`/v2/asynctask/stream` 原始 `SseEmitter`） | 不支持（浏览器） | 该端点鉴权走请求头，浏览器 `EventSource` 无法带 Bearer；页面按「活跃任务 3s 轮询 + 手动刷新 + 界面标注」实现，不伪造实时 |
| 列表（服务端 `createdAt` 倒序）/8 项状态筛选与计数/关键词/空态与失败重试/节点卡刷新与心跳相对时间 | 支持 | 报告「功能增强轮」49/49；`temp/task-page-probe/probe-prod.mjs` |
| 详情抽屉（打开/内容/关闭；含载荷、失败原因、工作端、耗时） | 支持 | `detail-drawer-shown` / `detail-content` 断言；`06-detail-drawer.png` |
| 详情抽屉非终态 5 秒自动刷新 | 未实测 | 需可暂停执行的工作端；单机无执行器时 `PENDING` 只有毫秒级，浏览器点不到 |
| 批量取消 / 批量删除（前端串行调单任务端点，汇总成功/失败数） | 支持 | 2026-12-16 实测（`batch-03`~`batch-08`、`batch-run-log.txt`）：取消 2×POST /cancel 且终态恒失败汇总「成功 0/失败 2」；删除 2×DELETE 200 + 行消失 + 列表归零 |
| 新建派发弹窗（执行器类型取 `/meta`，payload/超时/重试/优先级/策略/目标节点/远端/标签/traceId/幂等键） | 支持 | `POST /v2/taskdistribution/task/create` 返回 `code=00000 + data.taskId`，`create-row-visible` 服务端回读，验后界面删除还原 |
| 前端分页（筛选后切页，10/20/50/100） | 未实测（浏览器待稳定窗口复验） | 页面已从全量渲染改为 `pagedTasks` + `el-pagination`；`vue-tsc` 无 `pages/task` 错误 |
| 详情状态时间线（后端 `history`） | 未实测（浏览器待稳定窗口复验） | 后端 `/task/{id}` 返回 `history`（status+at），前端 `el-timeline` 渲染；旧后端无 history 时回落单条当前状态 |
| 详情「执行结果」JSON 查看与复制 | 未实测（浏览器待稳定窗口复验） | 抽屉新增格式化 JSON 区块 +「复制 JSON」；数据来自 `result`（含 `data`） |
| 实时任务列表（全局 socket + 本模块 SSE 双通道） | 未实测（浏览器复验中） | `composables/useTaskRealtime.ts`：**始终**建立本模块 SSE(`/v2/taskdistribution/stream`)，全局 socket 存在时**一并**订阅；`taskdistribution/task-changed` 与 `task-completed` 300ms 防抖后静默重查；在线时页头显示「实时」，轮询降为 30s 兜底，未连上保持 5s。**单靠全局 socket 收不到本模块事件**（后端只做 SSE 广播），故不得只订阅 socket |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | @pages/task | 不支持 | 扫描依据：前端包源码 6 个文件内 @Spi/ServiceProvider 命中 0 处、无 META-INF/extensions 索引；本模块无 SPI 提供与消费 |

## 4. 任务：已完成

- ~~异步任务监控页：`/task/async` 快照列表 + 引擎统计 + 处理器指标 + 取消/详情~~（2026-12-17，证据：新增 `AsyncTaskMonitor.vue`/`asyncTaskApi.ts`、`task` 路由与菜单补子项（父组改名「任务中心」）；数据全部走 `/v2/asynctask/**`，活跃任务 3s 轮询（SSE 需 Bearer 头，浏览器 EventSource 不可用，界面如实标注））
- ~~异步任务监控页生产级逐控件浏览器验收（54/54）~~（2026-12-18，证据：`D:\ch\验收报告\02-监控\异步任务监控\异步任务监控.md` + 同目录 51 张断言截图与 `results.json`；覆盖 7 段状态、处理器下拉、关键词、条数 4 档、详情抽屉/复制/Esc/X、详情失败态重试、取消双路径、指标刷新、两张表的列设置/表格设置/快捷键帮助（含隐藏列、重置、斑马纹/紧凑/边框/恢复默认）、明暗主题；探针 `temp/asy-accept/fast.mjs` + 驱动 `fast-run.ps1`，194 已部署 asynctask 新 jar（spring `8539E1C1…`/85712B + utils `0C45A925…`/101632B））
- ~~本轮修出的三处真实缺陷：后端 `/v2/asynctask` 404（自动配置未注册控制器）/ `Task` 直出序列化为 `{}`（改 `TaskSnapshot`）/ 条数下拉切换不重新取数（补 `watch(limit)`）~~（2026-12-17，证据：同报告「本轮发现并修复的缺陷」节；`AsyncTaskConfiguration`、`AsyncTaskController#toSnapshot`、`AsyncTaskMonitor.vue` watch，`vite build` EXIT=0 后 A14 复跑 200）

- ~~功能矩阵与 SPI 矩阵扫描填充~~（2026-12-14，证据：源码扫描 SPI 索引/@Spi/端点/依赖，汇总 temp/module-fill-report.txt；gen-module-docs -Verify）
- ~~任务派发页筛选/计数/详情抽屉/自动刷新/节点空态说明落地并截图复验~~（2026-12-14，证据：`D:\ch\验收报告\02-监控\任务派发页生产级验收\任务派发页生产级验收.md` 增强复验补充节 + `04-detail-drawer.png`/`03-seed-row.png`；探针 `temp/task-page-probe/probe-prod.mjs`）
- ~~任务派发页筛选真点/关键词/暗色双验补测（34/35，业务全过）~~（2026-12-14，证据：同报告筛选/关键词/暗色补测节 + `04-filter-failed.png`/`05-keyword-empty.png`/`12-dark.png`/`result.json`，种子 `monitor-1797256843877-3`；探针 `temp/task-page-probe/probe-prod.mjs`）。
- ~~路径穿透全量误杀修复后复跑（34/35，业务全过）~~（2026-12-15，证据：报告 2026-12-15 节 + spring 提交 `45e4f85c5`；种子 `monitor-1797264015027-1`；截图 `01-home.png`…`13-deleted.png` + `result.json`）。
- ~~任务派发页干净进程全过复跑（34/34）~~（2026-12-15，证据：同报告干净进程全过复跑节 + `result.json` 34/34，种子 `monitor-1797291687201-1`；探针退出码 0）。
- ~~任务派发页测试复跑（34/35，业务全过）~~（2026-12-15，证据：同报告测试复跑节 + `result.json` 34/35，种子 `monitor-1797295694463-3`；前两轮 vite 提前停/DELETE 抖动定性为非产品问题）。
- ~~任务派发页增强（新建派发弹窗 / 成功与超时筛选 / 批量条 / 详情抽屉 / 节点刷新）落地并生产级复验~~（2026-12-15，证据：报告「功能增强轮」节 49/49 + 截图 `13-filter-success.png`/`14-batch-bar.png`/`15-create-dialog.png`/`16-create-submitted.png`/`17-create-row.png`/`18-create-cleanup.png` + `result.json`，种子 `monitor-1797348594202-1`；探针退出码 0；前端 sync `d149c64e4`、后端 sync `ba0e5a3b4`）。
- ~~新建派发链路两个真实缺陷修复：`http().post(url, body)` 未发请求体（改 `.data(body)`）；`/task/create` 返回 `ResponseEntity` 绕过统一信封（改 `Map` 返回）~~（2026-12-15，证据：同报告「本轮发现并修复的两个真实缺陷」+ `api-create-ok` 断言（`code=00000`/`data.success=true`）+ `create-row-visible` 服务端回读；194 单类热补备份 `*.bak-taskcreate-20261215-232122`，class SHA `640041E6…` 双端一致）。
- ~~批量操作「确认执行」分支实测（批量取消逐条 POST /cancel + 失败汇总；批量删除逐条 DELETE 200 + 行消失 + 列表归零）~~（2026-12-16，证据：报告「批量操作确认执行分支实测」节 + `batch-03`~`batch-08` 截图 + `result-batch.json`（18/19，业务 18/18）+ `batch-run-log.txt`，种子 `monitor-1797398871765-5`/`-6`；探针 `temp/task-page-probe/probe-batch.mjs`）。

- ~~增强轮 2026-12-16 复验（48/49；新建派发链路在 194 jar 变动后仍通）~~（2026-12-16，证据：报告「增强轮复验」节 + `recheck-20261216-run-log.txt`，种子 `monitor-1797399384371-7`；唯一失败为 `DELETE` 请求无响应/传输层断连，同路径在 12-15 与批量删除中均 200）。

- ~~UI 增强第一批：前端分页 + 详情状态时间线 + 执行结果 JSON 查看/复制~~（2026-12-17，证据：页面 `pagedTasks`/`el-pagination`、抽屉 `el-timeline` 与 `task-detail__json` + 复制；后端 `/task/{id}` 增 `history`；`vue-tsc` 定向检查无 `pages/task` 错误（仅 `packages/ui` 既有错误）；**浏览器复验未完成**——194 处于重启/登录修复窗口、共享 8848 多次易主，需稳定窗口补跑 `temp/task-page-probe/probe-prod.mjs` 并补断言分页/时间线/结果 JSON）

- ~~实时任务列表：全局 socket 优先 / 全局 SSE 回落~~（2026-12-17，证据：新增 `composables/useTaskRealtime.ts`，`DispatchManage` 订阅并防抖重查、页头「实时」标记、轮询降为 30s 兜底；后端 `GET|POST /v2/taskdistribution/stream` 推送 `task-changed`/`task-completed`；`vue-tsc` 无 `pages/task` 错误；**浏览器断言待 194 部署新后端后补**）

## 5. 任务：进行中

- 无。

## 6. 任务：未完成

- 详情抽屉 5 秒自动刷新未在非终态窗口实测（单机无执行器时 `PENDING` 只有毫秒级）；`PENDING` 暂停→恢复全链路、scatter 真实集群发现、跨机远端派发未实测（均需工作端/集群配合，见验收报告「仍未实测」）。
- **2026-12-17 UI 增强（分页/时间线/结果 JSON）浏览器复验待补**：需 194 与共享 8848 同时稳定；补跑后把 §2 三行从「未实测」改为「支持」，并在验收报告补断言。
- 版本治理（节点/执行器上报版本、页面显示与筛选、黑/白名单闸门）尚未实现，仅完成方案分析。
- 实时推送的浏览器断言待补：需 194 部署含 `/v2/taskdistribution/stream` 的新 jar；未部署前页面保持 5s 轮询兜底、不显示「实时」。

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`src/api/taskApi.ts`（全部 `/v2/taskdistribution` 调用）、`src/api/types.ts`（`DispatchMeta`/`DispatchCreateRequest`）、`src/views/DispatchManage.vue`（唯一页面：列表 + 新建派发弹窗 + 详情抽屉 + 节点卡 + 批量条）。
- 当前有效口径：
  - 列表按服务端 `createdAt` 倒序；状态筛选（8 项含成功/超时）、计数与关键词为**前端过滤**，点选不重发请求。
  - 动作矩阵按状态渲染：终态（`SUCCESS/FAILED/CANCELLED/TIMEOUT`）只留详情+删除；`PAUSED` 恢复/取消/删除；`PENDING` 暂停/取消/删除；其它取消/删除。
  - 批量取消/删除是**前端串行**调既有单任务端点并汇总成功/失败数，后端无批量端点；终态任务批量取消恒失败（后端 `cancel` 返回 false），批量删除对任意状态可用。2026-12-16 已实测两条执行分支。
  - 批量结束后 `selectedTasks` 被清空并重查列表，但 **vxe 内部选中模型可能仍保留旧行**——此时直接再点行内勾选框会变成「取消选中」，可靠做法是重进页面（或整页重载）后重新勾选。
  - 详情抽屉非终态每 5 秒静默刷新，终态或关闭即停。
  - 无「重试」按钮：`TaskManager.getRetryableTasks()` 只累加 `retryCount`，不重新派发。
- 易踩坑：
  - **`@repo/utils` 的链式 `http().post(url)` 只接收 URL**，请求体必须 `.data(body)`；写成 `post(url, body)` 会静默丢弃请求体（本轮真实缺陷，后端回 400「请求体不能为空」）。
  - 后端若返回 `ResponseEntity`，`ApiUniformResponseBodyAdvice` 原样透传、**不套 `{code,data}` 信封**，前端按信封读 `res.data` 会恒 undefined（本轮 `/task/create` 真实缺陷）。同控制器端点统一返回 `Map`/`List` 才能拿到信封。
  - vxe 固定列会克隆行，行内方形按钮必须按「行内 `button[aria-label]`」定位；勾选框是 `span.vxe-checkbox--icon` 而非 input。
- 最近一次大任务结论：2026-12-15 功能增强轮 49/49 全过（新建派发→列表回读→界面删除还原、批量条取消零请求、成功/超时筛选、详情抽屉、暗色变量、窄屏无溢出），并修掉上述两个真实缺陷；证据 `D:\ch\验收报告\02-监控\任务派发页生产级验收\任务派发页生产级验收.md`。
