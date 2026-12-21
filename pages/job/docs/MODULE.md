模块：@pages/job｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/job｜构建：package.json｜最后更新：2026-12-14

## 1. 模块说明

- 一句话定位：调度页面包（调度概览、调度作业台账、远程节点、作业日志），同一份页面被采集控制台与系统管理两个宿主复用。
- 依赖方向：上游依赖 `@repo/core`、`@repo/ui`、`@repo/config`、`@repo/utils`、`@repo/theme`，并显式引入 `@pages/collect/src/styles/collect.css` 骨架样式；调度中心视觉基线由 `@repo/theme/styles/scheduler.css` 提供，task/job 两包共用；下游由 monitor 宿主经 `jobRoutes` 静态路由树挂载，system 宿主经后端菜单 `component` 字段 + `registerMenuViewModules` 本地视图映射解析。
- 边界：归本模块的是调度页面呈现与治理接口调用（任务台账、启停/派发、日志观测）；不归本模块的是采集业务与调度判定（选主、触发、执行归后端 job-starter）。见规则.md R1/R2：前端只调治理契约，不直连 `sys_job` 表、不实现调度规则。
- 装配入口：`src/index.ts`（样式自带 + 本地视图映射注册 + 导出 `jobRoutes`/`jobApi`）、`src/routes/index.ts`（`/grp-scheduler` 分组，四页 + 一条隐藏 ovx 沙箱路由）。
- 协作契约（与相邻模块）：后端出口前缀由宿主配置 `url.jobApi` 决定——采集控制台走 `/v2/scheduler/**`（控制台会话鉴权），系统管理走 `/v2/job/**`（平台认证），缺省回落 `/v2/scheduler`；跨页跳转经 `src/utils/hostPath.ts` 的 `resolveHostPath` 按宿主路由表择一映射，不得写死路径。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 调度概览（KPI、趋势、失败 Top、未注册处理器下钻） | 支持 | `src/views/JobOverviewView.vue` + `src/api/jobApi.ts` 的 `getSummary/getJobLogTrend/getJobFailureTop`；浏览器未实测 |
| 调度作业台账（分页、详情、保存、启停、单次派发、删除） | 支持 | `src/views/JobView.vue` + `pageJobs/getJob/saveJob/setJobStatus/triggerJob/deleteJob`；保存含脚本同步预编译等待上限 60 秒 |
| 任务类型：调度任务（cron/频率自动调度）与派发任务（登记停用行后立即投递一次） | 支持 | 新建弹层顶部任务类型卡：派发任务走 `scheduleType=NONE + enabled=false` 登记后立即 `triggerJob`，不进自动调度序列；编辑仍按调度任务口径。浏览器未实测 |
| 调度总览卡片间距 | 支持 | `JobOverviewView.vue` 的 `.ov-body` 纵向 flex + `--sched-gap` 统一页头/KPI/事实卡/面板行间距（HEAD 已含，`ov-body` 800/1169 行）；栅格横向 gap 原已存在。浏览器未实测 |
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
- ~~调度总览卡片间距核对（源码）~~（2026-12-15，证据：HEAD 已含 `.ov-body` 纵向间距；任务类型常量已入库，弹层接线未落，见 §5）

- ~~调度任务列表「进度」列（最近一次执行完成度 + 悬浮明细）~~（2026-12-16，证据：`JobView.vue` 新增列 `prop: "progress"` 与 `#progress` 插槽，按 `lastExecuteCode` 映射 成功=100% / 失败=中断 / 跳过=50% / 未执行「—」，popover 列最近执行、上下次触发、重试与超时、告警目标；复用 `@repo/ui/re-progress` 的 `ReProgressCell`。**列位置必须在默认可见区（紧跟「状态开关」）**：表格总宽超视口且「操作」列 `fixed="right"` 会盖住最右非固定列，靠右放会让真实悬停命中固定列的「更多」按钮、popover 打不开；验收见报告《进度列与悬浮明细》§十）

## 5. 任务：进行中

- 调度四页浏览器生产级验收（2026-12-14 开始）：待双宿主任一登录态就绪后逐页真点（概览下钻、作业保存/启停、日志清理确认框取消路径）并截图归档；当前阻塞为共享 8848 登录态与后端出口未在本轮核实，不新启进程。
- 派发任务弹层接线浏览器复验（2026-12-15 开始）：源码已落（任务类型卡、`NONE+停用` 登记后立即触发、调度配置区派发隐藏）；待共享 8848 稳定登录态真点新建派发任务（选处理器→保存投递→作业日志回读）与总览间距截图，再回写 §4 证据。
- 调度增强前端补强（2026-12-15 开始）：台账类型列、停用派发行立即触发放行、远程节点处理器方形按钮+来源预填、日志触发方式筛选已落，派发提交已改走后端免登记入口（`dispatchOnce`+幂等键）；浏览器真点待稳定登录态。**本轮环境定因**：194 本机回环 `127.0.0.1:8082/ms/server/host` = 200，194 本机局域网 IP `172.16.9.194:8082` = 000，本机 TCP 连 `194:8082` 被主动拒绝，而 194 Windows 防火墙 Domain/Private/Public 三个 profile 全 Disabled、ping 与 SSH 正常 → 194 上存在第三方安全软件截断 8082 外部访问（非产品缺陷，需用户侧放行）；登录页本身已水合且无滑块入口，`POST /v2/user/login` 经 8848 代理回 502 即由此引起。
- 任务类型过滤 + 执行类型列 + 空值原因文案（2026-12-18 开始，2026-12-19 代码完成、待浏览器复验）：① 工具栏新增 `任务类型` 分段（全部类型/调度任务/派发任务），**默认 `调度任务`**；过滤走服务端（`JobQuery.taskType` + `MybatisJobRepository.page` SQL 与 `InMemoryJobRepository.page` 内存两条实现，口径 = `scheduleType=NONE 且停用` 才算派发任务，与 `JobRuntimeVO.taskTypeOf` 一致），导出 CSV 同筛选；② 新增 `执行类型` 列（`任务 · Bean` / `脚本 · <引擎>` / `片段 · <引擎>`，Bean 行不再被 `glueKindLabel` 误标成脚本）；③ `下次触发` 与 `触发轨迹` 的空值改为显式原因（`已停用` / `未计算`+tooltip 区分处理器未注册与调度器未计算 / `不自动调度` / `无法解析`）。**证据**：后端 `mvn -o -q compile -pl spring-support-job-starter -DskipTests` EXIT=0；`@vue/compiler-sfc` 解析+模板+脚本编译全 OK；5 个改动文件 BOM=0/U+FFFD=0；新 jar 已部署 194（备份 `spring-support-job-starter-4.0.0.51.jar.bak-jobtype-20261218-160959`）并重启 8082。**当前阻塞**：monitor 整包 `vite build` 被他会话在途改动挡死（`pages/monitor/src/views/WorkbenchView.vue:218` 从 `@pages/server/src/api/serviceManage` 导入 `serverNodeSummary` / `ServerNodeSummary`，该文件两者都不导出 → `MISSING_EXPORT`），故浏览器逐控件复验与截图未完成，不得标已验收。

## 6. 任务：未完成

- ovx 五变体选型收口（原因：路由注释与概览页注释对删除/恢复口径不一致；前置：用户选定概览方案后整目录删除或恢复默认）
- 系统宿主 `/job/index` 路径推断待实测（原因：按同组命名规律推断；前置：system 宿主菜单下发验证）
- 功能矩阵各行「支持」待浏览器证据升级（原因：本轮仅静态核对；前置：§5 验收完成后回写证据）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`src/index.ts`（本地视图映射 + 样式自带）、`src/routes/index.ts`（静态路由树）、`src/api/jobApi.ts`（唯一请求口，前缀走 `url.jobApi`）、`src/utils/hostPath.ts`（双宿主路径映射）、`src/views/JobView.vue`（作业台账主页面）。
- 当前有效口径：治理出口禁止写死前缀（写死 `/v2/scheduler` 曾在 system 宿主整页 404 且无反馈）；分页出参是 `PageResult` 本体（`data.data` 才是数组）；脚本保存走 60 秒等待且不自动重试；停用任务的「立即派发」在页面禁用。
- 易踩坑：`registerMenuViewModules` 的键必须是 core 实际查的 `views/{component}.vue` 形态，多写前缀/后缀即回落 404；宿主只引 `@pages/job` 时必须靠包内显式引入 `collect.css`，否则骨架类全失效（统计卡竖排、表格被顶出可视区）；`saveJob` 的 glueType 先转大写再判断 BEAN，改判断时勿动口径。**验收坑（2026-12-17 实证）**：① ReTable 是 vxe，列宽总和超过容器时右侧列走**横向虚拟渲染**——`操作` 列的行内按钮在横向滚动到最右之前根本不在 DOM，探针直接 `button[aria-label=…]` 恒 0 命中；先 `document.querySelector('.vxe-table--scroll-x-handle').scrollLeft = scrollWidth` 并派发 `scroll` 再找。② 行「更多」菜单首帧未渲染，固定 `sleep(1500)` 会读到 0 项，必须轮询等菜单项出现。③ 启停分段还原后按「选中项回读等于原值」判定，不要只等写请求（重渲染后旧句柄失效、无请求发出仍可能是已还原）。
- 最近一次大任务结论：2026-12-17 三处「进度」列与悬浮明细生产级逐控件验收收口，调度任务 **21/21** PASS（`D:\ch\验收报告\03-数据中心\进度列与悬浮明细\进度列与悬浮明细.md` §十）；进度列已从「最近触发」后移到「状态开关」后，避免被 `fixed="right"` 操作列遮挡。
