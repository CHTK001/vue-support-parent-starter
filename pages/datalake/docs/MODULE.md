模块：@pages/datalake｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/datalake｜构建：package.json｜最后更新：2026-12-22

## 1. 模块说明

- 一句话定位：数据湖控制台页面包（驾驶舱、服务管理/配置、订阅管理、编排管理、Sink 管理、数据历史、时间回溯、全局数据），后端为独立部署壳 `spring-api-support-datalake-starter`（默认 18196），前端经宿主 vite 代理同源访问。
- 依赖方向：上游依赖 `@repo/core`、`@repo/ui`、`@repo/utils`；下游由 monitor 宿主经 `datalakeRoutes` 挂载。与采集（collect）分进程：抓取侧只经 `datalake` 输出节点投递，本包不依赖 collect 进程状态。
- 边界：归本模块的是管线/服务/订阅/历史的呈现与管理调用；不归本模块的是编排执行、采集实例生命周期判定与落库（归后端 datalake starter）。见规则.md R1/R2：前端只调 `/v2/datalake/**` 契约，不直连数据湖表、不在前端重算管线状态。
- 装配入口：`src/routes/index.ts`（`datalakeRoutes`，含隐藏服务配置页 `/datalake/services/:id` 与旧投递配置页 `/datalake/console`）、`src/api/datalakeApi.ts`（唯一请求口）。
- 协作契约（与相邻模块）：端点仅在宿主 `datalake.enabled=true` 时装配，未启用整体 404，页面据 `DatalakeError.status === 404` 呈现「数据中台未启用」空态；鉴权走宿主统一 Bearer（`Authorization` + 同源），无免鉴权白名单；实时计数双通道同快照：落库口径 `/v2/datalake/stream`（SSE 命名帧 `services`）与 socket SSE `POST /sse/connect`（`subscribe("datalake","services")`），任一断开不打断页面、轮询兜底。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 总览（服务全景图 + SSE 实时计数） | 支持 | `src/views/OverviewView.vue`（`EventSource /v2/datalake/stream`，连线动画按计数增长点亮）；浏览器未实测 |
| 服务管理（ReTable layout="view" 一行一个服务、新建/启停/删除/状态） | 支持 | `src/views/ServiceManageView.vue`；2026-12-22 8848 实测 2 行（含 DEBEZIUM 被动采集服务运行读数），过滤栏搜索框吃满剩余宽度 |
| 服务配置（采集器卡片：被动 HTTP/DEBEZIUM、主动 script·glue、SPI 枚举、编排与 Sink、保存并启动） | 支持 | `src/views/ServiceConfigView.vue`；2026-12-22 实测 CDC 服务配置展示 `被动 DEBEZIUM` + 运行中 + history 节点 |
| 订阅管理（禁用/启用、位点重放含区间弹窗、删除） | 支持 | `src/views/SubscriptionView.vue`；区间重放调 `replaySubscriber(from,to)`，筛选走路由 query |
| 编排管理（管线表、展开图、模板/克隆/导入导出） | 支持 | `src/views/PipelineManageView.vue` 复用 `PipelineEditor`；展开行走 ReFlowGraph；2026-12-22 过滤栏过滤输入占满 |
| Sink 管理（ReTable layout="view" 一行一个 Sink、注册与引用概览） | 支持 | `src/views/SinkManageView.vue`；2026-12-22 8848 实测 5 行（log/realtime/statistic/history/jdbc），history 说明含 CDC 被动采集事件 |
| 时间回溯（统计卡、趋势/分布图、差异台账、只读回滚预览） | 支持 | `src/views/TravelView.vue`；2026-12-22 200.200 真实 PostgreSQL CDC 数据展示 14 行（含 7 条 db-change 字段级前后像） |
| 数据历史（后端分页、翻页、CSV 导出、分片展示） | 支持 | `src/views/HistoryView.vue` 接 `/range-page`、`/export`、`/shards`（2026-12-14 已完成行见 §4） |
| 旧投递配置页 | 降级 | `src/views/DatalakeView.vue` 经隐藏路由 `/datalake/console`（`showLink:false`）保留，菜单不暴露 |
| 端到端真链路（入站→四段编排→落库/webhook） | 未实测 | 本轮未起后端；阻塞见 §5（数据源已归 192.168.200.200 Docker，验证码 KV 落点与整包部署待核实） |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 本模块无 SPI 提供与消费 | - | - | @pages/datalake | 不支持 | 前端页面包无 `META-INF/extensions` 索引与 `@Spi` 实现；后端 `StageProcessor`/`ActiveCollector` SPI 经 `GET /v2/datalake/spi?kind=...` 目录接口枚举（别名大写归一），前端不注册 SPI |

## 4. 任务：已完成

- ~~数据湖生产级浏览器验收五段复跑~~（2026-12-14，证据：`results2-service/subscription/pipeline/overview/live.json` 全过（12/9/6/6/9 项断言），截图在 `D:\ch\验收报告\03-数据中心\数据湖\生产级浏览器验收-证据\shots\`，验后接口无 `acc-*` 残留）
- ~~历史页增强（后端分页、前台一页翻页、真实 CSV 导出、日期时间选择器、分片行数/跨度展示、筛选入 URL）~~（2026-12-14，证据：`HistoryView.vue` 接 `/range-page`、`/export`、`/shards`；定向 vue-tsc 仅余既有基线噪声）
- ~~订阅区间回放弹窗 + 筛选入 URL~~（2026-12-14，证据：`SubscriptionView.vue` 区间重放调 `replaySubscriber(from,to)`；筛选走路由 query）
- ~~服务卡事件总数兜底展示~~（2026-12-14，证据：`ServiceManageView.vue` 在收/投外增事件总数）
- ~~历史三口径+默认分页+导出、订阅启停/删除取消、区间回放后端闭环 生产级真点~~（2026-12-14，证据：验收报告《数据湖四页面验收》§8.2/§8.4，截图 `07*-生产级.png`/`08*-生产级.png`，结果 `09-生产级复跑-result.json`；一次性对象按精确 ID 删除并回读归零）
- ~~历史页 pageSize 未入 URL 缺陷二次修复（源码）~~（2026-12-14，证据：`HistoryView.vue` 查询不再改写 URL、仅挂载时恢复一次并去掉下拉双写，路由补 `reuseOnQueryChange`，编码 `BOM=0 FFFD=0`）
- ~~历史页每页 10 分页与订阅回放弹窗确认 生产级真点闭环~~（2026-12-15，证据：验收报告《数据湖四页面验收》§8.4 第 1、2 点，截图 `07k-数据历史-每页10第二页-最终构建.png`、`08*-最终.png`，webhook 日志 `08-webhook-replay-final.log`；订阅验后精确删除并回读归零）
- ~~socket 实时推送前端同源订阅~~（2026-12-15，证据：总览/服务管理经 `createSseService` 订阅 `("datalake","services")`，经 8848 代理 POST `/sse/connect` 实测 `connected`+`message` 两帧，截图 `10-总览-socket复验.png`）
- ~~服务配置补 TCP/UDP/KCP/EIP 结构化字段~~（2026-12-15，证据：`ServiceConfigView` 网络子表单 host/port/间隔/超时/请求 + KCP 主题/客户端标识 + EIP 服务码/CIP 路径，定向 vue-tsc 本文件 0 新增错误；18196 SPI 目录已列 KCP/EIP）

- ~~六页浏览器页面级真点（总览/数据历史/服务管理/服务配置/编排管理/订阅管理）~~（2026-12-15，证据：验收报告《数据湖四页面验收》§8.9 十六项断言 P1–P16 全部真点并留截图 `20b`/`21`/`22`/`23b`/`24`/`26`/`27`/`28`/`29`/`30`/`32`/`33`/`34`/`35`/`36`/`38`/`39`/`40`；总览 KPI 8 项与 `metrics` 一致、历史三口径 total 3/9/35 与后端一致、服务管理筛选入加密 URL `?keyword=enc1~…`、订阅空态与新建弹窗取消零写入）

- ~~编排「决策段」结构化配置页面取证（部分）~~（2026-12-16，证据：新建编排 → 添加决策问题，页面渲染名称/类型（是非 noul、多选一 choice、分级 score 三型可枚举）/题面/输出字段/丢弃值/true 说明/false 说明，关闭后后端 `pipelines` 仍只有 `ui-wpipe`；报告 §8.9 P17，截图 `52`/`53`/`54`。choice.criteria 与 score.levels 因类型分段控件在滚动容器外 bounds=0×0 未切换，标未实测）

- ~~UI/功能增强批三：服务管理方形按钮 + 命中计数 + 总览 KPI 下钻~~（2026-12-16，证据：`ServiceManageView.vue` 卡片三枚操作改 `ReButton layout="square"`（配置/启停/删除，均带 `tip` + `aria-label`）、工具栏补「命中 X / 总数」；`OverviewView.vue` 的 `降级/失败/队列深度` KPI 可点下钻（`aria-pressed` + 筛选条「当前显示 N / M」+ 清除 + 无匹配空态）。真浏览器 9/9 全过：`E01` 挂载、`E02 cards=2 每卡 3 枚 rs-btn`、`E03 aria-label 3/3,3/3`、`E04 命中 2/2`、`E06` 总览挂载、`E07 失败 KPI 可点（失败7）`、`E08 点击收窄 2→1 且 pressed=true`、`E09 清除恢复 2 张卡`、`E10 夹具清理 0/0`；结果 `results-enhance.json`、截图 `E0*-*.png`（同名证据目录）。定向 vue-tsc 两文件 0 新增错误）

- ~~编排「决策段」结构化配置：choice.criteria / score.levels 全量真点~~（2026-12-17，证据：`temp/dl-decision-selfhost.mjs` 自托管 8848 + 真实登录后 8/8 全过——`D01` 编排页挂载、`D02` 添加决策问题、`D03` choice 填 A/B 后 `saveEnabled=true`、`D04` score 填 低/中/高 后 `saveEnabled=true`、`D05` 清空一个等级后 `saveEnabled=false`（保存被拦）、`D06` 取消后 `#pipeline-id` 不可见、`D07` 后端 `pipelines` 无 `acc-decision-probe`（未落库）、`D08` 夹具清理 `pipeline=0`；结果 `results-decision.json`、截图 `D0*-*.png` 在同名证据目录。定向 vue-tsc 本文件 0 新增错误）
- ~~编排页展示处理段可用性（`/stages` 的 `available`）~~（2026-12-18，证据：`types/datalake.ts` 的 `DatalakeStage.available`；`PipelineEditor.vue` 下拉项按 `available===false` 置灰并标「当前不可用」，`stageWarning` 区分「未注册」与「已注册但不可用」；`node vue-tsc -p pages/datalake/tsconfig.json --noEmit` EXIT=0；编码 BOM=0/U+FFFD=0）
- ~~数据湖页面段间距修复与骨架/菜单口径修正~~（2026-12-22，证据：`console.css` 恢复 `gap: var(--dl-section-gap)` 并去掉外层白底边框/圆角/阴影；8848 浏览器实测 7 页 `.dl-page` 计算 `gap=12px`、`background=transparent`、`border=0px`；服务管理/订阅注册表/全局数据/Sink 管理/数据历史/时间回溯/编排管理均可由菜单直达且各自渲染；截图 `final5-overview/services/pipelines/history/subscriptions/sinks/travel.png`）
- ~~服务管理与 Sink 管理改 ReTable `layout="view"`、过滤栏吃满宽度~~（2026-12-22，证据：`ServiceManageView.vue` 与 `SinkManageView.vue` 一行一个服务/Sink，`:config="{ selection: { enable: false } }"`；8848 实测服务行 2、Sink 行 5，过滤栏宽度 1430/1430、搜索框 944/746 随剩余空间伸展；编排/订阅/时间回溯过滤搜索同样吃满；截图 `final5-services.png`、`final5-sinks.png`、`final5-travel-ledger.png`）
- ~~服务配置支持 DEBEZIUM 被动采集并接入时间回溯真实 CDC~~（2026-12-22，证据：200.200 `datalake-200200` 真实 PostgreSQL 16 容器 + Debezium 3.6.3，服务 `acc-travel-cdc-svc` 收到 7 条 DML 并全部投递；`/v2/travel/changes?kind=db-change` 落 7 条 `public.travel_cdc_demo` 变更，UPDATE 差异精确为 `amount,name`、INSERT/UPDATE 共享 `pkHash=5b9d7395dcfeed8413a99f68556ce933`、版本链 `INSERT,UPDATE`、回滚预览含 `versions/operations`；24 项只读校验全过；截图 `final5-service-config.png`、`final5-travel-ledger.png`。验后服务/编排/临时 PG 容器与 14 条测试记录全部清理，`/v2/travel/overview` total=0）
- ~~时间回溯查看页 UI 重构与差异台账宽度收口~~（2026-12-22，证据：`ReStatsCard`/`ReEcharts`/`ReInput`/`ReSegmented`/`ReButton`/`ReTextarea`；`TravelView` 过滤栏搜索经 `.dl-tv-searchbox` + `.re-input__history-anchor` 撑满，8848 实测搜索宽 467px、台账 14 行正常展示，截图 `final5-travel-ledger.png`）

## 5. 任务：进行中

- 服务/Sink 列表收尾复核（2026-12-22）：排查服务摘要卡被剩余高度拉伸的问题，补查过滤栏、行内确认取消与明暗主题；复用共享 8848，完成后将本轮断言、截图和未覆盖项追加到《数据湖》主报告。
- 间距系统收口（2026-12-21）：最外层页面容器和 hero 不叠加 padding，数据湖页面内部统一使用 `--dl-space-*` 间距变量；主要页面、旧兼容控制台、历史样式、编排编辑器与流程图组件均已接入。`vue-tsc` EXIT=0，编码与 `git diff --check` 通过。
- UI/功能增强批次（2026-12-15 开始）：① 服务配置页补全局采集器绑定/解绑/重新发现（承接旧控制台独有能力）；② 编排删除时提示引用该管线的服务名；③ 保存并启动后回读运行态确认；④ 服务配置页按钮口径收敛到 square。**源码全部在位**：`ServiceConfigView` 的全局采集器卡片（重新发现/绑定/解绑二次确认）+ `save()` 的运行态回读、`PipelineManageView.remove()` 的引用提示；④ 本轮把卡片头的「被动/主动/去编排管理/重新发现」统一换成 `ReButton`（`show-text` + `tip`，图标走字符串名），行内与解绑按钮本就是 square，页面级工具栏按钮按规范保留文字。**验证脚本已就绪**：`temp/dl-batch-selfhost.mjs`（B01–B13，自建夹具自清理）。**当前阻塞**：194 monitor（8082）本夜反复崩溃，日志显示 `CannotGetJdbcConnectionException` 与 jar 发版窗口交织（09:38 起来、09:53 又 000、10:00 再起后又 000），前端出现「登录未返回有效令牌」（登录 API 本身已回 200）。2026-12-17 下午续跑：脚本已加固（用 dist `main-*.js` 判属主、每轮换新 page 预热、vxe 行/按钮按可见矩形点击、等表格出行），实测能接管 8848 并跑到 **B01 编排页挂载 PASS**，但登录被后端拒（前端提示「登录失败，请检查账号或密码」），随后 8082 再次 `000`；B13 夹具清理始终 0/0。下一步：8082 连续稳定后复跑 `node temp\dl-batch-selfhost.mjs`，拿到 B01–B13 后划完成。
- UI/功能增强 P0 四项（2026-12-16 开始）：DlFlowGraph 帧守卫（拓扑签名不变不 refit，长链横滚不被 SSE 帧打回）、服务管理断流「重连」清退避重建双通道、总览 KPI 带增「事件总数」统一口径（脚本采集器不再收/投恒 0 自相矛盾）、服务配置单个采集器运行态状态结构化渲染（替 JSON.stringify 裸露）。待定向 vue-tsc + 编码检查 + 共享 8848 真点后划完成。
- UI/功能增强批二（2026-12-15 开始）：`DlFlowGraph` 出图骨架（`@ready` 前不留裸空框）、总览工具栏实时徽标（实时/轮询/待连接）+ 断开改「重连」、卡片脚恒显事件总数。下一步：定向 vue-tsc + 共享 8848 真浏览器点验截图后回写 §4/§7。
- ~~UI/功能增强批二源码落地~~（2026-12-15，证据：`DlFlowGraph.vue` `@ready` 前同盒骨架（koi 令牌、reduced-motion 关动画）、`OverviewView.vue` 实时徽标＋断开「重连」替换「刷新」＋卡片脚恒显事件总数、编排表修改时间列可排序＋工具栏排序提示；定向 vue-tsc 三文件零新增错误（`sortOrders` 已删）、四文件 BOM=0/FFFD=0；浏览器真点待 8848/9222 稳定后按 §5 复跑）

## 6. 任务：未完成

- 功能矩阵各行「支持」待浏览器证据升级（原因：本轮仅按路由/API 源码扫描填充；前置：§5 验收完成后回写证据）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`src/api/datalakeApi.ts`（唯一请求口与信封剥壳）、`src/routes/index.ts`（七条路由）、`src/views/OverviewView.vue`/`ServiceManageView.vue`（SSE 实时）、`ServiceConfigView.vue`（SPI 枚举建采集器）、`PipelineManageView.vue`（编排表+展开图）。
- 当前有效口径：后端未启用时端点整体 404，页面必须呈现「未启用」空态而非空表冒充无数据；脚本引擎名一律小写比较（后端目录返回大写如 `GROOVY`，原样落库会解析不到）；服务保存启动失败后端回 `data.error`，前端必须检查并报错。
- 处理段可用性（2026-12-18）：`GET /v2/datalake/stages` 每项带 `available`，缺省 true；`*-ai` 段在宿主未装配 `ChatClient` 时为 false。编排页据此把该实现置灰并标「当前不可用」，`stageWarning` 同时区分「未注册」与「已注册但不可用」——后端对这两类都是 fail-closed（丢数据并写 trace），页面必须提前提示而不是保存后静默丢数据。
- 易踩坑：隐藏路由（服务配置页/旧 console）必须保留在路由表只控菜单显隐，宿主按 `showLink` 过滤时曾把服务配置页整条删掉导致新建服务 404；ReFlowGraph 必须显式传 `node-types` 且等容器出图后再断言；SSE 长连接会占满同域连接池，验收探针需屏蔽 `/stream` 或单独处理。
- 最近一次大任务结论：2026-12-15 socket 双通道已接（SSE `/stream` 与 socket SSE `/sse/connect` 同快照），数据源随宿主迁往 192.168.200.200 MariaDB 后历史页与总览接口回读正常；六页页面级真点已完成（报告 §8.9，P1–P16）。
- 验收链路依赖（2026-12-15 实证）：数据湖页面在 8848 上依赖宿主 8082（登录/菜单/引导）——8848 只代理数据湖接口到 18196。本轮 8082 长期不监听的根因是 lib 里旧 `utils-support-spring-starter` 仍注册已删除的 `ScriptProviderSpringRegistrar`（`ClassNotFoundException: ScriptProviderResolver`），以及 `utils-support-common-starter` 缺 `Sm4Cipher` 导致登录 500；两包修复后 8082 监听、登录回 `00000`。复跑前先确认 `172.16.9.194:8082/v2/setting/default` 为 200。
- 验收探针必读：本仓库页面的输入框在自动化里必须「先 click 聚焦再 type」，只 type 不触发 Vue v-model（表现为表单提示「用户名不能为空」、点登录无请求）；ElDatePicker 需 type 后按 Enter 落值。服务配置页的采集器类型下拉含多个同构弹层，按 `:has-text` 点选可能命中隐藏弹层，切换引擎要以卡片内 `aria-label`（如「KCP 主题」）出现为准。
- 8848 验收实例与缓存（2026-12-16 实证）：共享 `.vite-cache` 在多少话并发下会整片失效——页面 `#app` 恒空、`el-input__inner=0`，`page.on('requestfailed')` 全是 `.vite-cache/deps/*` 的 `net::ERR_FAILED`；判据先看这条，不要怀疑登录组件。修法是给验收实例私有预构建目录（`vite.config.ts` 支持 `VITE_CACHE_DIR`，启动前 `$env:VITE_CACHE_DIR=<temp 目录>` 再起 node 即可），私有目录预热后登录页立即正常。另：探针必须与 vite 同生命周期——脚本 `finally` 里停掉 vite 后，后续路由首访需要现场编译的 `/@fs/**` 会全线 `ERR_FAILED`（表现为页面永不挂载）。长时间验收用「常驻 Chromium + CDP 9222 分段」：浏览器存活、每段 node 进程几十秒内结束（`temp/dl-cdp-login3.mjs` 登录、`temp/dl-cdp-decision.mjs` 决策控件）。
- 8848 属主与代理同源判据（2026-12-16 补）：多会话会轮流把 8848 换成 `vite preview`，而**旧 preview 的 `preview.proxy` 是启动时的快照**——`/v2/datalake` 会落到 `/v2` 的 `apiTarget`（8082）从而回 `404 S0503C0000 资源不存在`，页面因此显示「数据湖服务未启用」。判定顺序：① `curl 127.0.0.1:8848/v2/datalake/services` 必须 200（只看首页 200 不够）；② 首页 HTML 含 `/@vite/client` 才是 dev（否则是 dist）；③ 两个条件都不满足就是他人实例，别在该实例上判产品缺陷。本页验收脚本 `temp/dl-verify-selfhost.mjs` 会自接管端口（停旧主 → 起 preview → 等代理 200 → 真点 → 清理夹具），但在他人脚本高频抢端口时仍可能中途换主。
- 数据湖后端没有看门狗，且可能被别会话停用（2026-12-16 实证）：`BackendWatchdog194` 只监控 `MonitorBackend`（8082），18170 条目已禁用，`DatalakeBackend`（18196）无人守护。两种表现都要分辨：① 任务 `Ready` 但 `NO_DATALAKE_JAVA` → 崩溃后不自愈，`schtasks /Run /TN DatalakeBackend` 约 20~30 秒回 200；② 任务 `Disabled` → 是他会话主动停用，`/Run` 对禁用任务无效，须 `/Change /ENABLE` 后再 `/Run`（本轮即此情形，启用后 5 次轮询内回 200）。
- 8082「有监听但整机卡死」的判据与恢复（2026-12-17 实证）：远端 `netstat` 见 `:::8082 LISTENING <pid>`、进程也在，但**194 回环 `Invoke-WebRequest http://127.0.0.1:8082/ms/server/host` 直接连不上**，本机侧表现为 TCP 被拒/`000`——这是 JVM 假死，不是网络问题。恢复顺序：① 按 `monitor.args` 精确匹配到 PID 后 `taskkill /PID <pid> /F`；② 等 3~5 秒让 8082 释放；③ `schtasks /Run /TN MonitorBackend`；④ 轮询到 200（本轮约 3 分 20 秒）。**别用 `Get-NetTCPConnection` 判活**（194 上偶发返回空，会把在跑的实例误判成未监听）。
- 部署的 oauth jar 比源码旧会让登录 500（2026-12-17 实证）：现象是 `/v2/user/login` 回 `500 S9999C0000 系统繁忙`，`boot.log` 里真实异常是 `NoClassDefFoundError: com/chua/common/support/lang/algorithm/cipher/Sm4Cipher`。根因是 194 lib 里的 `spring-support-oauth-starter-4.0.0.51.jar` 仍是旧构建，其 `TokenCipher.class` 引用已改名的 `Sm4Cipher`，而当前 `utils-support-common-starter` 只提供 `Sm4SymmetricCipher`。修法：用本地仓新构建（`D:\maven-repo\com\chua\spring-support-oauth-starter\4.0.0.51`，`TokenCipher` 已零引用 `Sm4Cipher`）备份后替换 194 lib 同名 jar 并重启 monitor。**注意**：替换后登录 API 恢复 200，但前端仍可能报「登录未返回有效令牌」——那是另一层（codec/响应解密或 DTO 字段）的事，别回过头再换 jar；回滚点 `...jar.bak-sm4-20261217`。

## 8. 2026-12-19 UI 深度美化与洞察/趋势增强（本轮）

- **统一设计语言**：新增 `src/styles/console.css`（`dl-hero` 主视觉、`dl-tile` 指标块、`dl-card` 卡片、`dl-pill`/`dl-chip`、`dl-empty` 空态、`dl-skel` 骨架、`dl-op` 徽标），全部取 koi 语义令牌（明暗自动跟随、`prefers-reduced-motion` 降级），类名统一 `dl-` 前缀不污染宿主。总览 / 服务管理 / 订阅管理 / 编排管理 / 数据历史 / 服务配置 / 时间回溯七页统一接入。
- **时间回溯（TravelView + travel.css 重写）**：主视觉（引擎/分片/更新时刻/累计变更/最大位点/待清理）+ 操作构成环 + 4 块读数；变更日历支持近 7 / 30 / 90 天切换与侧栏 24 小时落库分布；新增「热点表 / 热点行」洞察卡，点击即按 `database/table/pkHash` 下钻台账并可单独移除过滤胶囊；台账保留字段级前后对比并支持 >3 处差异折叠展开；详情/版本链/回滚（复制全部 + 导出 .sql）/分片/清理/捕获抽屉重排，捕获抽屉新增真实「启动捕获」表单（`POST /v2/travel/captures/{name}/start`，受原访问闸门保护）；未启用空态改为设计化说明面板。
- **后端新增**：`TravelController` 增 `GET /v2/travel/insights?days=&limit=`（热点表、热点行、24 小时分布，与 `/stats` 同窗口与扫描上限，`truncated` 不伪造全量）；`DlServiceController` 增 `GET /v2/datalake/metrics/history?minutes=`（每次生成快照时按 ≥1s 间隔记录全域聚合采样点，环形缓冲最多 1800 点，返回降采样到 ≤120 点）。
- **宿主接线**：`spring-api-support-datalake-starter` 引入 `spring-support-travel-starter`（API 根 POM 补 DM），使数据湖壳同时暴露 `/v2/travel/**` 与 `/v2/delta-history/**`；`apps/vue-support-monitor-starter/vite.config.ts` 的 dev 与 preview 代理补 `/v2/travel`（与 `/v2/datalake`、`/v2/delta-history` 同指向 `DATALAKE_API_TARGET`，默认 `http://192.168.200.200:18196`）。
- **验证证据（2026-12-19）**：`mvn -o test -pl spring-support-travel-starter -Dtest=TravelAutoConfigurationTest` **8/8**（含新增 insights 聚合断言）；`mvn -o test -pl spring-support-datalake-starter -Dtest=DlServiceRuntimePortalTest,HttpInboundCollectorPortalTest` **5/5**；定向 `vue-tsc` 对本包 0 新增错误；浏览器探针 `temp/travel-ui-host/{accept-travel.cjs,accept-datalake.cjs}` —— 时间回溯 **36/36**（真实 travel-starter + H2 种子宿主 `temp/travel-ui-host` 经真实 HTTP 提供 `/v2/travel/**`，含日历/区间/热点下钻/筛选/空态/各抽屉/暗色）、数据湖五页 **21/21**（代理直连 192.168.200.200:18196，全程只读、0 pageerror）。**注意**：截至验收时 192.168.200.200:18196 仍是旧构建（`/v2/travel/overview` 与 `/v2/datalake/metrics/history` 均 404），总览趋势卡在旧后端下显示「当前后端尚未提供趋势端点…」说明；重新打包部署数据湖壳后刷新即出现趋势图与完整时间回溯页。
- **过滤栏与 ReTable view（2026-12-22）**：服务管理与 Sink 管理使用 `ReTable layout="view"` 一行一个对象，`config.selection.enable=false` 关闭勾选；过滤搜索框 `flex: 1 1 ...` 吃满剩余宽度，操作按钮靠右。`ReInput` 的根是 `.re-input { display: contents; }`，内部还有 `.re-input__history-anchor` 包裹层——**只给 `.dl-tv-search2` 写 `flex:1` 或裸 `width:100%` 都不会生效**（scoped 的 class 也因 `class` 透传到内部 ElInput 而不命中），必须用真实容器（如 `.dl-tv-searchbox`）作为 flex 子项，并给 `.re-input__history-anchor` 设 `flex:1 1 auto; width:100%; min-width:0`。本次 8848 实测服务搜索 944px、编排 952px、订阅 997px、Sink 746px、时间回溯 467px，均在各自过滤栏内吃满。
- **CDC 被动采集 → 时间回溯（2026-12-22）**：服务配置的采集器下拉经 `/v2/datalake/spi?kind=collector` 枚举，`DebeziumPassiveCollector` 已实现 `ConfigurableCollector`（无参构造 + `configure(Map)`），所以页面可直接选 `DEBEZIUM`（被动）。200.200 真实链路：`DlServiceRuntime` 按 `public.travel_cdc_demo` 映射到 `acc-travel-cdc-pipe`，`TravelHistorySink` 将 `_cdc_*` 信封写为 `kind=db-change`；同时 `recordHistory` 仍按既有订阅回放口径保留 `datalake-event`，因此时间回溯页会同时看到事件与 db-change 两类记录（7+7）。验收生成并已于收尾清理的临时服务 `acc-travel-cdc-svc`、编排 `acc-travel-cdc-pipe`、测试行与 PG 容器均不在 200.200 留存；`ui-wsvc`/`ui-wpipe` 未改动。
