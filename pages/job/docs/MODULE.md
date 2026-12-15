模块：@pages/job｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/job｜构建：package.json｜最后更新：2026-12-14

## 1. 模块说明

- 一句话定位：调度页面包（调度概览、调度作业台账、远程节点、作业日志），同一份页面被采集控制台与系统管理两个宿主复用。
- 依赖方向：上游依赖 `@repo/core`、`@repo/ui`、`@repo/config`、`@repo/utils`，并显式引入 `@pages/collect/src/styles/collect.css` 骨架样式；下游由 monitor 宿主经 `jobRoutes` 静态路由树挂载，system 宿主经后端菜单 `component` 字段 + `registerMenuViewModules` 本地视图映射解析。
- 边界：归本模块的是调度页面呈现与治理接口调用（任务台账、启停/派发、日志观测）；不归本模块的是采集业务与调度判定（选主、触发、执行归后端 job-starter）。见规则.md R1/R2：前端只调治理契约，不直连 `sys_job` 表、不实现调度规则。
- 装配入口：`src/index.ts`（样式自带 + 本地视图映射注册 + 导出 `jobRoutes`/`jobApi`）、`src/routes/index.ts`（`/grp-scheduler` 分组，四页 + 一条隐藏 ovx 沙箱路由）。
- 协作契约（与相邻模块）：后端出口前缀由宿主配置 `url.jobApi` 决定——采集控制台走 `/v2/scheduler/**`（控制台会话鉴权），系统管理走 `/v2/job/**`（平台认证），缺省回落 `/v2/scheduler`；跨页跳转经 `src/utils/hostPath.ts` 的 `resolveHostPath` 按宿主路由表择一映射，不得写死路径。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 调度概览（KPI、趋势、失败 Top、未注册处理器下钻） | 支持 | `src/views/JobOverviewView.vue` + `src/api/jobApi.ts` 的 `getSummary/getJobLogTrend/getJobFailureTop`；浏览器未实测 |
| 调度作业台账（分页、详情、保存、启停、单次派发、删除） | 支持 | `src/views/JobView.vue` + `pageJobs/getJob/saveJob/setJobStatus/triggerJob/deleteJob`；保存含脚本同步预编译等待上限 60 秒 |
| 远程节点（节点清单、处理器分布、跳转作业/日志） | 支持 | `src/views/RemoteNodeView.vue` + `listNodes/listExecutors` |
| 作业日志（分页、趋势/失败/耗时聚合、日志正文读取、清理预览与执行） | 支持 | `src/views/JobLogView.vue` + `pageJobLogs/readJobLogContent/cleanupJobLogs/previewCleanupJobLogs`；清理执行为写操作，浏览器未实测 |
| 脚本引擎枚举驱动「语言」下拉 | 支持 | `src/api/jobApi.ts` 的 `listGlueEngines`（SPI 运行时枚举，装新引擎自动出现） |
| 双宿主路径映射（collect 路由 ↔ system 宿主 `/job/**`） | 支持 | `src/utils/hostPath.ts` 路由表择一；系统宿主 `/job/index` 为按命名规律推断、未实测，回落原路径可能 404 |
| 概览方案沙箱（ovx 五变体对比） | 降级 | `src/views/ovx/` + 隐藏路由 `/collect/-ovx`（`showLink:false`）；路由注释标注「临时、选定后整目录删除」，概览页注释又称选定后恢复默认，二者口径不一致，待选型后收口 |
| 浏览器生产级验收 | 未实测 | 本轮未起宿主真点；矩阵依据均为源码静态核对 |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 本模块无 SPI 提供与消费 | - | - | @pages/job | 不支持 | 前端页面包无 `META-INF/extensions` 索引与 `@Spi` 实现；脚本引擎经后端治理接口 `/glue/engines` 运行时枚举，不在前端注册 SPI |

## 4. 任务：已完成

- ~~补实模块文档（功能矩阵/SPI 矩阵按源码扫描填充）~~（2026-12-14，证据：路由树 `src/routes/index.ts` 四页 + ovx 隐藏路由、`src/api/jobApi.ts` 全部出口、`src/index.ts` 本地视图映射逐项核对；编码无 BOM）

## 5. 任务：进行中

- 调度四页浏览器生产级验收（2026-12-14 开始）：待双宿主任一登录态就绪后逐页真点（概览下钻、作业保存/启停、日志清理确认框取消路径）并截图归档；当前阻塞为共享 8848 登录态与后端出口未在本轮核实，不新启进程。
- 调度总览卡片间距与任务类型增强（2026-12-15 开始）：总览卡行间距补齐；调度作业新增「任务类型」分发（调度任务=现有 cron/频率台账，派发任务=只投递一次的命令通道任务），scatter 节点在任务分发域可作执行节点、job 域仍走既有执行器长链。

## 6. 任务：未完成

- ovx 五变体选型收口（原因：路由注释与概览页注释对删除/恢复口径不一致；前置：用户选定概览方案后整目录删除或恢复默认）
- 系统宿主 `/job/index` 路径推断待实测（原因：按同组命名规律推断；前置：system 宿主菜单下发验证）
- 功能矩阵各行「支持」待浏览器证据升级（原因：本轮仅静态核对；前置：§5 验收完成后回写证据）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`src/index.ts`（本地视图映射 + 样式自带）、`src/routes/index.ts`（静态路由树）、`src/api/jobApi.ts`（唯一请求口，前缀走 `url.jobApi`）、`src/utils/hostPath.ts`（双宿主路径映射）、`src/views/JobView.vue`（作业台账主页面）。
- 当前有效口径：治理出口禁止写死前缀（写死 `/v2/scheduler` 曾在 system 宿主整页 404 且无反馈）；分页出参是 `PageResult` 本体（`data.data` 才是数组）；脚本保存走 60 秒等待且不自动重试；停用任务的「立即派发」在页面禁用。
- 易踩坑：`registerMenuViewModules` 的键必须是 core 实际查的 `views/{component}.vue` 形态，多写前缀/后缀即回落 404；宿主只引 `@pages/job` 时必须靠包内显式引入 `collect.css`，否则骨架类全失效（统计卡竖排、表格被顶出可视区）；`saveJob` 的 glueType 先转大写再判断 BEAN，改判断时勿动口径。
- 最近一次大任务结论：2026-12-14 仅补实模块文档（源码扫描填充矩阵），四页浏览器真链路仍为未实测，见 §5/§6。
