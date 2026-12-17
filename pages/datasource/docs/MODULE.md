模块：@pages/datasource｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/datasource｜构建：package.json｜最后更新：2026-12-16

## 1. 模块说明

- 一句话定位：monitor 数据中心页面包，提供数据源中心、数据同步、同步日志、备份与数据库管理台相关页面，供 monitor / collect 等宿主通过路由装配使用。
- 依赖方向：上游依赖 `@repo/core`、`@repo/ui`、`@repo/utils`、`@repo/config`、`@repo/theme`、`@repo/pinia`；下游为 monitor 宿主（`apps/vue-support-monitor-starter`）与 collect 宿主的路由聚合。
- 边界：只做页面与交互编排；数据源、同步任务、执行日志等业务规则与落库归后端 `spring-support-datapool-starter`，本模块不直接读写后端表结构，不在前端复刻校验/级联规则。
- 装配入口：`src/index.ts` 导出页面与路由；后端契约入口为 `src/api/syncTaskApi.ts`（`/ms/monitor/datasync/**`）、数据源与备份相关 API 模块。
- 协作契约（与相邻模块）：后端提供 `/ms/monitor/datasync/*`、`/ms/datasource/*`、`/ms/monitor/database-backup/*`；宿主通过路由 `/grp-data` 下的子路由挂载三页。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 数据源 CDC 能力探测（只读） | 支持 | `src/views/ScDataSourceView.vue` 的「支持 CDC 变更捕获」行新增方形「探测」按钮（`Aim`）→ `GET /ms/monitor/datasync/cdc-capability?datasourceId=`（复用后端 `SyncTaskController#cdcCapability` → `CdcCapabilityRegistry`），展示可用/不可用 `ReTag`、一行结论、原因与修复建议；仅在「已保存且有 id 且台账 `cdcSupported=1`」时可用（后端按台账标记门控，未开启直接返回不可用并给建议）；左栏工具栏另有「批量探测」方形按钮（并发 3、逐个探测已开启 CDC 的行，汇总提示），探测过的行在名称行显示 `CDC` 徽标（绿=可用并带捕获方式、红=不可用并带原因，均走 `title`）；已开启 CDC/共享的源编辑时自动展开「高级设置」（探测入口在该折叠区内）；2026-12-17 定向 vue-tsc：触碰文件 0 诊断（全量 32 条均为他文件既有噪声）；浏览器复验前半段通过、后半段待 §6 |
| 数据源中心列表/状态筛选/详情页签 | 支持 | `src/views/ScDataSourceView.vue`；2026-12-13 浏览器复验 13 条真实源；2026-12-14 补详情头最近测试/延迟与分组异常/离线计数（浏览器复验待 §6） |
| 数据同步任务空态/时间窗/新建与批量导入弹窗 | 支持 | `src/views/sync/SyncTaskView.vue`；2026-12-13 时间窗三档与双弹窗开/关真点通过；2026-12-14 补时间窗计数与链路键盘上下选择（浏览器复验待 §6） |
| 同步日志筛选/展开/详情/失败重跑入口 | 降级 | `src/views/sync/SyncTaskLogView.vue`；展开与详情已开，重跑未提交；台账/关键词/触发三项待同承载复验；2026-12-14 已补详情阶段/错误过滤、堆栈折叠、复制当前筛选、趋势点定位、瀑布阶段点击定位与已删任务标识（定向 vue-tsc 零退出，浏览器复验待 §6） |
| 数据源新增/编辑/删除/连通测试 | 支持 | `src/views/ScDataSourceView.vue`；2026-12-13 文件表新增/测试/打开管理/删除回读真点通过，证据 `03-数据中心\文件表生产级验收\文件表生产级验收.md` 与 `20-`~`50-` 截图；2026-12-14 本轮台账精确删除回读不存在；2026-12-14 复验 `filetable-prod2-users` 新增/顶部测试连接（23ms/csv）/进管理台树已真点回读，表数据与 SQL 查看器后半程未实测（8848 轮换/登录门控） |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 本模块无 SPI 提供与消费 | - | - | @pages/datasource | 未实测 | 本模块为前端页面包，无 `META-INF/extensions`、无 `@Spi` 消费；业务能力经 HTTP 契约对接后端 |

## 4. 任务：已完成

- ~~备份中心全面增强（计划抽屉 / 保留可配 / 恢复建库与预览 / 按表重试 / 自动校验列 / 列宽收紧）~~（2026-12-16，证据：部署后真实浏览器逐控件复验——统计带失败下钻（子状态切「仅失败」）、失败Top库名下钻、导出当前页落盘 `backup-history-1797336902623.csv`（863 B 与筛选一致）、队列抽屉空态与失败清单、整任务重试（`/queue/38/retry` 200 → 刷新后离开可重试）、计划空态→新建停用→手动触发（#50 396 表 SUCCESS，历史「已校验」）→删除取消/确认（台账 1→0）、配置上限 5↔0 保存回读、恢复弹窗建库开关+只读预览+取消未执行、操作列几何 right 1761–1917 全入视口（窗口 1979）、操作日志抽屉见 BACKUP/BACKUP_DELETE；截图 `F2-01`～`F2-08` 归档 `D:\ch\验收报告\03-数据中心\备份中心验收文档\`，报告 §十九；2026-12-16 补验：导出三档内容核验通过（当前页 2 行 / 筛选全部 2 行 / 勾选后 1 行，用页面钩子截取前端生成的 CSV，`F2-09` 截图）、按表重试用 item=FAILED 夹具验证受理 true 并返回 `failedTables` 表级错误，夹具与日志已删回基线；定向类型检查 `temp/backup-tsc`（extends 宿主 tsconfig，include 三个触碰文件）`vue-tsc --noEmit` 输出 3 条诊断、来自 `pages/datasource` 的 0 条，余下为 `packages/theme` 的 `vue-sliding-puzzle` 缺声明与 `packages/ui` 的 `ReTableExportScope` 未导入（他会话在途，未代改））
- ~~备份中心增强第一批（入队任务号回执 / 失败行重试 / 恢复预检目标提示 / 服务端筛选排序 / 四列展示 / 批量校验与删除 / 统计带）~~（2026-12-14，证据：后端定向编译 EXIT=0、前端定向 vue-tsc 仅主题/UI 基础组件历史报错、源文件 BOM=0/FFFD=0；浏览器逐控件复验仍在 §6）
- ~~备份浮层互斥~~（2026-12-14，证据：`DatabaseBackupView.vue` diff 与定向 vue-tsc）
- ~~数据源管理台生产验收（已测部分）~~（2026-12-14，证据：`D:\ch\验收报告\03-数据中心\数据源管理台生产验收\数据源管理台生产验收.md`，三段 49/49 与第一组写路径 8/8 已落盘并截图）
- ~~文件表数据源真点验收~~（2026-12-14，证据：`D:\ch\验收报告\03-数据中心\文件表生产级验收\文件表生产级验收.md`，新增/探活/管理台只读查询/删除回读；`filetable-prod-users` 与复验 `filetable-prod2-users` 均已删除回读不存在；复验后半程未实测边界见 §6）
- ~~数据源中心五项增强（页签 URL 恢复/测试连接错误三分类/慢查询空态/左侧状态文字/空表行数显式化）~~（2026-12-14，证据：`ScDataSourceView.vue`、`DatabaseManagerView.vue` diff；定向 vue-tsc 目标文件仅历史 TS7006 噪声，编码 BOM=0/BADUTF8=False/FFFD=0；浏览器复验待 §6）
- ~~数据中心增强落地（同步日志详情过滤/折叠/复制/趋势定位/已删标识、数据同步时间窗计数与键盘选择、数据源异常聚合）~~（2026-12-14，证据：三页 diff + 定向 vue-tsc `--listFilesOnly` 入程序 + 编码 BOM=0/FFFD=0；浏览器逐控件复验待 §6）
- ~~数据源中心第二批增强（详情头最近测试/延迟、分组异常/离线计数）~~（2026-12-14，证据：`ScDataSourceView.vue` diff + 定向 vue-tsc 目标文件零输出 + 编码 BOM=0/FFFD=0；浏览器复验待 §6）
- ~~数据源中心第二批增强（详情过期提示/趋势空态紧凑/控制台空表筛选）~~（2026-12-16，证据：报告 §11；真实浏览器 22 项断言（含 `kali-nginx` 旧数据验过期提示与「网络不可达」失败分类），截图 `PW-X01~X12`）
- ~~数据源管理台全控件人眼级验收（写路径 + 控制台高级 + 菜单类 + 剩余控件 + 文档与导出）~~（2026-12-16，证据：报告 §十二；w2 10/10、c3 10/10、m3 10/10、c4 6/6、c5 6/6（ER 图/文档导出/日志筛选）、c6 4/4（文档预览 `preview→200`、导出真实 CSV 511B）；截图 `PW-W2-*`、`PW-C3-*`、`PW-C4-*`、`PW-C5-*`、`PW-C6-*`、`PW-M3-*`）
- ~~同步日志瀑布阶段定位（点击阶段段切阶段过滤并滚动到首行，与趋势点定位联动）~~（2026-12-14，证据：`SyncTaskLogView.vue` diff + 定向 vue-tsc 零退出 + 编码 BOM=0/FFFD=0；浏览器复验：瀑布写入段定位已点通，见下条）
- ~~CloseA 数据源写路径与文件表管理台补验（专用源建/测/编辑往返/删除取消+确认回读 13）~~（2026-12-14，证据：报告 `数据中心V5三页生产级验收.md` §8.1，截图 `closea-31/34/47/48/54/62`，接口列表计数 13、194 种子 `Test-Path=False`）
- ~~数据同步行级验收（专用任务建/选中/键盘/立即执行失败/编辑取消/删除取消+确认回读 0）~~（2026-12-14，证据：同报告 §8.2，截图 `closea-85/87/106/107/109`，任务 id=21 已删、接口 `[]`）
- ~~同步日志失败重跑提交回读（任务存在失败详情重跑，15→16）~~（2026-12-14，证据：同报告 §8.3，截图 `closea-90~96`，日志 id=15→16 接口回读；详情只看错误 1/8、只看阶段 6/8、写入定位已验）
- ~~同步日志页面读侧全量逐控件验收~~（2026-12-16，证据：6/6——健康门 + `/datasync/logs?page=1&size=12` 与 `/logs/stats` 200 且渲染 12 行、点「第 2 页」发 `page=2&size=12` 200 且前三行整体变化（#21 失败 20ms → #15 成功 1852ms 等）、刷新重查、「查看过程日志」弹出「执行日志详情（任务已删除）」含 1读源/2映射/3写入、首个错误 `closea_sync_target 失败：目标表不存在或没有可读列`、执行阶段瀑布 7/20/5ms、耗时趋势最近 2 次、0 裸错误；报告 `03-数据中心/同步日志页面全量逐控件验收/同步日志页面全量逐控件验收.md`，截图 4 张与 `results-synclogs.json` 同目录）
- ~~数据同步页面读侧全量逐控件验收~~（2026-12-16，证据：6/6——`/datasync/write-modes|tasks|logs|logs/stats` 全 200、摘要「0 任务 · 0 启用 · 今日 0 次执行」与空态「建立第一条数据链路」、时间范围 `.v11-seg-i` 三段（今日0/近7日14/近30日16）激活态正确、刷新 1→2 次请求、新建任务向导三阶段齐全且取消 POST 增量 0、批量导入 CSV 对话框可取消且 POST 增量 0、0 裸错误；报告 `03-数据中心/数据同步页面全量逐控件验收/数据同步页面全量逐控件验收.md`，截图 5 张与 `results-sync.json` 同目录；写侧见 §5）
- ~~数据库管理台读侧全量逐控件验收~~（2026-12-16，证据：9/9——左树 `默认主数据源 → collect_accept 219`（`/db/databases`、`/db/tables` 200）、搜索 `collect_task` 只留两表、清空恢复、三段筛选激活态、开表「7 行 · 第 1 页」、每页 20 后翻页 `page=2&pageSize=20` 200 且首行变化「20 行 · 522 ms」、SQL `SELECT 1 AS ok` → `POST /db/execute` 200「查询完成，共 1 行 / ok 1」、刷新重查、0 裸错误；报告 `03-数据中心/数据库管理台全量逐控件验收/数据库管理台全量逐控件验收.md`，截图 8 张与 `results-dbmanager.json` 同目录；写侧见 §5）
- ~~数据源中心全量逐控件验收（读路径与全部读控件）~~（2026-12-16，证据：20/20 断言——列表 14 台账 + 系统条目、chip 在线8/异常6/离线0 与接口一致、搜索 `BACKUP` 命中 2、刷新触发新请求、选中出详情（含版本 8.0.45/延迟 15ms）、左栏收起 268→44→268、添加对话框取消且 POST 增量 0、批量全选 14、图谱缩放 35%→39%/1:1/适应画布/网格切换/导出 `flow.json`、创建联邦「跨库合并」对话框、运行时管理跳 `#/datasource-hub`；报告 `03-数据中心/数据源中心全量逐控件验收/数据源中心全量逐控件验收.md`，截图 18 张与 `results-datasource.json` 同目录；写路径见 §5）
- ~~监控 8848 UI/功能增强（数据源中心列表失败文案与创建联邦门控）~~（2026-12-15，证据：定向类型检查目标文件零命中；浏览器复验列表未就绪时创建联邦禁用且无裸 AxiosError，报告《监控管理平台生产级验收》§2026-12-15）
- ~~备份中心主按钮禁用原因可见~~（2026-12-16，证据：备份页三枚主按钮（加入队列/立即备份/恢复数据库）均为禁用态且页面显示原因「正在加载备份配置，请稍候」（`.dbb-action-block-reason` 1 条、可见），无裸 AxiosError；探针 `temp/monitor-remain-dist.mjs` 的 `backup-block-reason`，结果 `截图-20261215/results-remain-dist.json`）
- ~~InfluxDB 控制台设计表切换至 ReTable 虚拟滚动~~（2026-12-15，证据：`InfluxDBManageView.vue` 随同步提交 `4ffcf0a08`；新增行 `row.name`/`row.type` 编辑与按引用删除逻辑未改，切换后定向检查与基线错误集逐条一致无新增，编码 BOM=0/FFFD=0；浏览器复验待 §6）

- ~~备份历史「进度」列 + 同步链路「进度」列（最近一次执行完成度 + 悬浮明细）~~（2026-12-16，证据：`DatabaseBackupView.vue` 历史表列 `slot: 'progress'`，成功=100% / 失败=中断，**列位置紧跟「数据库」放在默认可见区**——右侧「操作」列 `fixed="right"` 会遮挡最右非固定列，靠右会让真实悬停命中固定列按钮，popover 打不开，见报告《进度列与悬浮明细》§十；popover 列文件数/大小/耗时/自动校验/产物状态/结束时间/错误；`SyncTaskView.vue` 数据链路新增 `进度` 列（`1fr 30px 1.12fr 30px 1fr 132px`），按 `lastWriteCount/lastReadCount` 给完成度、无记录显示「—」，popover 列读/写行数、耗时、最近状态、水位与消息；共用 `@repo/ui/re-progress` 的 `ReProgressCell`）

- ~~数据源 CDC 能力探测入口（UI，单源 + 批量 + 行徽标）~~（2026-12-17，证据：`ScDataSourceView.vue` 新增「探测」方形按钮 + `ReTag` 结果 + 原因/建议列表；左栏工具栏新增「批量探测」方形按钮（`Aim`，探测中换 `Loading` 并旋转、`prefers-reduced-motion` 关动画），并发 3 逐个探测已开启 CDC 的行、汇总提示「可用 N 个 / 不可用 M 个」，单源探测结果同时回写进同一份 `cdcStates`；探测过的行在名称行显示 `CDC` 胶囊徽标（`--metric-ok` 绿 / `--sev-p1-text` 红，`title` 带捕获方式或不可用原因）；后端 `CdcCapabilityRegistry` 加 60s 结果缓存（数据源指纹=类型/地址/端口/库/账号/台账开关，连接失败不缓存），批量探测不会反复连库；复用既有 `GET /ms/monitor/datasync/cdc-capability?datasourceId=`（不新增重复端点）；按钮仅在「已保存且有 id 且台账 `cdcSupported=1`／后端返回该字段」时可用，其余情况用 tip 说明前置；切换/重开弹窗清空上次结果；定向 vue-tsc（`temp/cdc-probe-tsconfig/tsconfig.json` extends monitor 宿主，include 触碰文件）`ScDataSourceView.vue` 诊断 0 条、文件确在程序内（`IN_PROGRAM=1`），全量 34 条均为他文件既有噪声；`datapool` 模块 `mvn -o compile` BUILD SUCCESS；编码 BOM=0/FFFD=0；浏览器实点待 §6）

## 5. 任务：进行中

- ~~Redis 控制台读侧验收（部分）~~（2026-12-17，证据：5/6——`/redis-manage/info|databases|keys` 全 200、信息面板「127.0.0.1:6379 / db0 / 200+ 键 / Redis 8.10.2 / 正常」、刷新三路重查（6→9）、0 裸错误；键详情在早前一轮实测通过（类型 STRING / TTL 3219 秒 / 值，`/redis-manage/key` 200）但复跑因键列表节点定位不稳未复现；匹配模式搜索未实测（ReInput 合成输入不生效）。报告 `03-数据中心/Redis控制台全量逐控件验收/Redis控制台全量逐控件验收.md`；写命令与库切换见 §5）
- Redis 控制台写命令与库切换验收（2026-12-17 开始；范围：SET/DEL/TTL/FLUSH、按 db 切换后键列表变化、新建键；阻塞：写操作需二次认证 6 位邮箱验证码；库切换探针未覆盖）
- 长任务进度接进全局过程浮层（2026-12-17 开始，**桥接已完成**）：备份中心、数据库管理台复制的进度流改为**模块级桥**（`src/utils/processBridge.ts`，应用内单例、页面只挂监听），帧→任务字段的纯映射在 `src/utils/processBridgeMapping.ts`；宿主 `ProcessHost` 统一渲染并支持任务动作（取消复制 / 重试 / 查看目标表），页面在 `isProcessHostMounted()` 为真时不再自渲染浮层（未装配宿主时回退）。**离线证据**：中心探针 10/10（`temp/rpd-anim/center-probe.ts`）、桥接映射与「无页面监听仍推进」探针 7/7（`temp/rpd-anim/bridge-probe.ts`）；定向 `vue-tsc` 触碰文件零新增、编码 `BOM=0/FFFD=0`。**待补**：人眼级浏览器验收（`194:8082` 仍 `000`，登录后端不可用；`8848` 已恢复 200）。同步中心后端无实时流，接入位 `publishSyncProcessTask` 已留。
- 数据同步写路径验收（2026-12-16 开始；范围：新建任务向导保存、批量导入执行、任务启停改删；读侧 6/6 已在 §4；阻塞：二次认证 6 位邮箱验证码）
- 数据库管理台写侧验收（2026-12-16 开始；范围：单元格编辑、结构 DDL、导入/导出落盘、右键危险动作；读侧 9/9 已在 §4；阻塞：二次认证 6 位邮箱验证码，无法完成登录）
- 数据源中心写路径验收（2026-12-16 开始；读路径与全部读控件已在 §4 验收 20/20；写路径阻塞在**二次认证**——密码通过后进入「6 位邮箱验证码」页，无验证码无法完成登录；另已排除误判：先前 403 是后端 CORS 白名单不含自建端口，代理剥 `Origin` 后可正常 POST）
- 文件表管理台门控收口（前端，2026-12-15 开始）：**16/16 断言已全部真实通过**（2026-12-16 同一产物 `dist-filetable` 两轮：seg2 2/2 测试连接+打开管理台、seg3 9/9 树/表数据/工具栏门控/单元格只读/SQL 输入与执行/写拒绝/查询区门控/右键菜单、seg4 5/5 导出向导+CSV 真实下载 6 行+删除取消与确认回读）。**未取得同轮全套**：末轮数据源已被删且 8848 被换回旧产物（路由 `datasource-hub`），属环境/夹具问题非回归。探针 `temp/seg0-login.cjs`→`seg2-manager.cjs`→`seg3-manager-readonly.cjs`→`seg4-export-delete.cjs`，由 `temp/run-final.ps1` 起自有 dist 伺服于 8848 并校验入口 chunk 后串跑，跑完即停
- ~~备份中心弹层逐控件复验（操作日志/队列/计划/客户端工具/配置/恢复/列设置等）~~（2026-12-17，证据：`temp/pbc-accept/controls.cjs` 在 8848+8082 全绿窗口跑出 **7/9**：盘点、操作日志、计划、客户端工具、备份配置、列设置/表格设置/快捷键、以及「0 pageerror」全通过，截图 `PBC-C1`～`PBC-C7c`、`PBC-INV`；两条失败经诊断是探针口径错已修正——① 队列「调度策略」实为 `el-segmented`（断言改 `.el-segmented__item.is-selected`），② 无可恢复脚本时恢复弹窗不渲染预览区（改为接受「脚本文件 未选」提示）；修正后因 8848 每 1–2 分钟易主、浏览器被外部回收，未取得 9/9 干净一轮）
- ~~备份中心工具条「搜索框宽度 0」缺陷（真点发现并修复）~~（2026-12-17，证据：真人级逐控件验收时实测搜索框 `el-input` 宽 0、点不进也打不了字；根因是 `.dbb-toolbar__search` 挂在 `ReInput` 的 `display:contents` 根上、flex/min-width 不生效；改为 `<span class="dbb-toolbar__search">` 包裹并给 span 定 `flex:1 1 200px; min-width:132px`、内层 `.el-input{width:100%}`；修复后实测宽 132px、可聚焦输入、键入 `VACUUM` 后列表收窄 2/2（`temp/pbc-accept/search-probe.json`）；已随 sync 入 HEAD blob `c4a802c7`）
- 备份中心增强 P0 第二批收尾：**已收口**（2026-12-16 补验：导出三档内容核验通过——当前页 2 行 / 筛选全部 2 行 / 已勾选 1 行，用页面钩子截取前端生成 CSV；按表重试以 item=FAILED 夹具验证受理 true 并返回 `failedTables` 表级错误；夹具与日志已删回基线）
- 备份中心增强复验（2026-12-14 开始；代码已先行：浮层互斥已提交 `d768e87e9`，定向 vue-tsc 仅既有基线错误；阻塞：共享 8848/8082 间歇不可达，下一步：稳定窗口内复验入队反馈、行内重试、恢复弹窗与批量操作）
- 文件表多格式实测（2026-12-14 开始；范围：同一管理台树对 `tsv/json/json5/xlsx/xls/dbf` 的打开/表数据/SQL 后半程；阻塞：8848 属主轮换与登录门控）
- MySQL 官方例子全 Engine 实测（管理台复验，2026-12-14 开始；范围：管理台对 employees 示例库的树/表数据/SQL 查看器；本地 Engine 探针已 44/44 落 `03-数据中心\文件表生产级验收\文件表生产级验收.md`「MySQL 官方例子全 Engine 实测」章节；阻塞：8848 属主轮换与登录门控）
- 同步日志堆栈折叠修复后复验（2026-12-14 开始；分段失败 7/成功 9/全部 16、触发手动回显与组合、详情复制与趋势点定位已在报告 §九 闭环；代码已改为按物理行展开后行级判定堆栈，本地样本探针 OLD=0/EXPANDED_STACK=3 通过；阻塞：2026-12-15 8082 长时不可达且 8848 属主轮换，浏览器展开/收起未同窗落定；下一步：8082+8848 monitor 产物同窗打开失败详情断言折叠计数与展开/收起）
- 数据源管理台人眼级生产验收第二组（2026-12-14 开始，阻塞：8082 间歇 000、Obscura 跑 dist 未挂载；下一步：同一窗口内用已构建产物逐控件点击并断言请求+界面+业务状态，截图落 `D:\ch\验收报告\03-数据中心\数据源管理台生产验收\`）
- 数据源中心与数据库控制台增强（2026-12-16 完成：详情头过期提示/趋势空态紧凑/控制台空表三档筛选；浏览器 22 项断言通过（含真实旧数据 `kali-nginx` 验过期提示与「网络不可达」失败分类）；仅趋势空态紧凑因无采样源未触发；三源文件 blob 已与 HEAD 一致，报告 `D:\ch\验收报告\03-数据中心\数据源管理台生产验收\数据源管理台生产验收.md` §十一，截图 `PW-X01~X12`）
- 数据中心三页 UI/功能增强补齐（2026-12-15 开始；范围：同步日志失败归类可点筛选+一键重置筛选+展开行失败摘要、数据同步最近执行读/写行数、数据源左栏异常最近测试相对时间；**2026-12-16 已在 8848 构建产物实测**：失败归类 chips 真实计数 `字段/列问题 5`、`目标表不存在 2` 渲染正常；`重置筛选` 仅在筛选激活时出现、点击后恢复 `当前筛选共 16 条` 并自动隐藏；详情 `首个错误` 摘要显示 `[1/1] closea_sync_target 失败：目标表不存在或没有可读列`；**发现并已修复一处真实缺陷（见 §6）**：失败归类点击原把展示标签当关键词，恒返回 0 条；堆栈折叠在构建产物上状态按钮可切换，但 DOM 里 `\tat` 行在折叠前后数量不变（本地按真实接口数据跑 `expandDetailLines`+`isStackLine` 得 8→45 行、34 条堆栈判定成立，故疑构建产物早于折叠修复），需在 dev 实例上以当前源码复验）

## 6. 任务：未完成

- 文件表门控夹具恢复（2026-12-16 记录）：`filetable-browser-users` 数据源在末轮 seg4 的「确认删除」路径中被删，UI 建源与 API 建源均未在末轮稳定重建（API 建源返回无输出，UI 建源落到旧产物页面）。复跑前需先按 `type=file` + 路径 `D:\monitor\data\filetable-accept\users.csv` 新建该源（或直接跑 seg2 的建源流程），再跑 seg3/seg4；`run-final.ps1` 已内置「入口 chunk 必须存在于 dist-filetable」的产物校验
- 数据源管理台剩余可操作控件（2026-12-16 记录，报告 §12.1）：控制台导出执行/数据库文档导出/ER 图/单元格编辑保存/SQL 执行/用户增删/按账号筛选应用；数据源中心驱动库上传删除/运行时管理跳转/数据库文档弹窗/操作日志筛选分页；前置：按同口径补段，逐项真实点击断言并截图

- 数据源 CDC 探测的浏览器实点（2026-12-17 记录；代码与静态检查已完成，见 §4）：已在一轮真实窗口内跑通前半段（页面挂载、批量按钮可用且 tip 为「探测 1 个已开启 CDC 的数据源（只读，结果缓存 60 秒）」、点击后真实发出 `GET /ms/monitor/datasync/cdc-capability?datasourceId=48` 并 200、行徽标出现且 `is-ok` + `CDC 可用（mysql-binlog）`）；**后半段（编辑弹窗里单源探测 → `ReTag`/结论、复位后批量按钮禁用与徽标消失）尚未跑通**。前两轮的失败原因已定案并修掉：① CDC 控件在「高级设置」折叠区里，探针没展开 → 已改为已开启 CDC 的源自动展开；② 每次 8082 都在运行中途掉线（另一会话正在修 `utils-support-jdk15on-starter`/`utils-support-spring-starter` 并反复重启 monitor），`#app` 停在 loader（`#app` 子节点 0、`#app-loader` 常驻），页面根本没挂载。复验步骤：8082 稳定 200 时在源码 dev 实例上（8848 若被他人 `vite preview`/dist 占用，则在 8850 起临时 dev，登录态按 origin 重映射）点开 id=48 → 「编辑连接配置」→ 高级设置已自动展开 → 点 `.ds-cdc__probe button` → 断言 `ReTag` 含 `mysql-binlog`、`.ds-cdc__detail` 含 binlog 结论；再复位 `cdcSupported=0` 断言批量按钮禁用（tip「没有已开启…」）且行徽标消失。探针 `temp/cdc-probe-tsconfig/probe-cdc-ui.cjs`（21 条断言，`results.json` 落盘），浏览器用 Playwright 自带完整 Chromium（`channel:'chromium'`，Obscura 跑不了 vite dev 的 HMR 页）
- 趋势空态紧凑样式浏览器断言（原因：现有数据源均有真实采样，`is-compact` 分支未触发；前置：构造一个无采样数据源后打开概览断言 48px 空态与说明文案）


- 全量 `pnpm build` 复查（原因：本轮定向检查只覆盖本包三文件；全量构建会被 `packages/ui` 在途改动挡住——`ReTable.vue` 使用 `ReTableExportScope` 但未 import，另 `ReSliderVerify` 的 `vue-sliding-puzzle` 缺类型声明；两者均属他会话在途/历史问题，按规则不代改。前置：等他会话补齐后跑全量）
- 194 部署环境已恢复（2026-12-16）：换用新版 `utils-support-spring-starter`（119459 B，字节码零引用 `ScriptProviderResolver`）后登录 `POST /v2/user/login` 200 并下发 accessToken；此前反复启不来/登录 500 的根因是「只换 utils-common 打断 utils-spring」。遗留观察：8082 慢启 200–1015 秒属宿主机内存压力，验收窗口要放宽预算
- **同步日志失败归类点击恒 0 条（2026-12-16 已修并部署，API 已验证、UI 点击待补）**：原实现 `applyFailureFilter(label)` 把展示标签（如 `字段/列问题`）直接写进 `pageQuery.keyword`，而后端 keyword 是 `LIKE ms_sync_task_run_log.run_log_lines`，标签由 `classifyFailure()` 从日志正文匹配 `Unknown column` / `字段映射` 等关键词推导、**标签本身不在日志里** → 点击后 `当前筛选共 0 条`。定版修法（已落地代码）：① 后端新增 `SyncRunLogQueryRequest`（分页/任务/状态/触发/关键词/`failureGroup` 收敛成一个查询 record，`@ModelAttribute` 绑定），`runLogPage` 在 `failureGroup` 非空时走 `runLogPageByFailureGroup`：取最近 30 天记录逐条按**同一套 `classifyFailure`** 过滤后再内存分页，扫描上限 5000 条（超出给可读提示，不静默截断）；② `SyncRunLogStatsVO` 增 `failureGroupFilter` 能力位，前端据此决定 chip 可点（旧后端缺失即禁用并提示「当前后端未支持一键筛选」），杜绝「点了等于没筛」。证据：`mvn -o -q compile` / `package -pl spring-support-datapool-starter` 均 EXIT=0；定向 `vue-tsc`（`SyncTaskLogView.vue` + `syncTaskApi.ts`）目标文件零命中；改动文件 `BOM=False / FFFD=0`。**2026-12-16 已部署 194 并验证（jar 备份 `...jar.bak-failgroup-20261216-210206`，新 PID 创建时间晚于 jar 落盘）**：`GET /ms/monitor/datasync/logs/stats` → `failureGroupFilter=true`；`?failureGroup=字段/列问题` → `total=5` 且 5 行全为 `FAILED`；`?failureGroup=目标表不存在` → `total=2` 全 `FAILED`；不带过滤 → `total=16`。**部署中实测修出第二个真缺陷**：首版过滤只看归类不看状态，而成功日志同样会打「字段映射」等正文，导致 `字段/列问题` 被放大到 14 条（含 SUCCESS 行）；已加 `"FAILED".equals(status)` 守卫后复验归位到 5。**UI 点击断言尚未取得**：dev 源码已渲染新文案「点任意一类按该归类筛日志」、chip 可点且点击后 `重置筛选` 出现（筛选状态置位成立），但同一窗口 8848 的 `/ms` 代理返回 000/502、8082 又被看门狗重启，列表请求未完成，footer 仍停在 16，故「点 chip → 5 条」待代理稳定后补一次同窗断言。
- 数据同步「最近执行 读/写 行数」浏览器复验（原因：2026-12-16 实测该页为空态 `0 任务 · 0 启用 · 今日 0 次执行`，`recentForSelected` 只在选中任务后渲染，无任务可选；前置：建一条专用同步任务并跑一次真实执行后再断言「读 N / 写 M」行文案，验后删除）
- 同步日志堆栈折叠浏览器复验（原因：`expandDetailLines` 已按物理行展开并行级判定，本地按真实接口数据探针得 8→45 行 / 34 条堆栈判定成立；2026-12-16 在 8848 构建产物上状态按钮可切换，但折叠前后 DOM 内 `\tat` 行数不变（疑产物早于修复或加载了旧 chunk），未取得「折叠后无堆栈行」的同窗证据；前置：dev 实例跑当前源码后打开失败详情，断言折叠态无 `\tat`、展开态出现 `收起堆栈`）
- 数据源五项增强残余（原因：页签 URL 恢复/分组异常计数/详情头最近测试与延迟/监控指标空态已在 §8.4 见到；测试连接错误三分类文案与空表徽标未单独构造；前置：用坏凭据专用源构造错误后截图）
- 同步任务编辑保存回读（原因：本轮仅开编辑弹窗后取消，未做改名保存再改回；前置：专用任务上补编辑保存往返后删净）
- 文件表六格式管理台后半程（原因：本轮仅 csv 单格式跑通树/只读 SQL/写拒绝/删源回读；`tsv/json/json5/xlsx/xls/dbf` 的 8848 侧打开与 SQL 未重跑；前置：种子重建后逐格式补）
- `DesignColumnGrid.vue` 保留 `engine="element"`（原因：自定义 HTML5 拖拽按 `tr.dcg-row` 找落点行、`@drop` 接在根节点，且单元格内是类型/长度/可空/主键等行内编辑器；换引擎会改行 DOM 与拖拽命中，须先在本页验证 `row-class-name` 落到 vxe 行与拖拽落点，未验证前不硬迁）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`src/views/ScDataSourceView.vue`、`src/views/sync/SyncTaskView.vue`、`src/views/sync/SyncTaskLogView.vue`、`src/api/syncTaskApi.ts`。
- 当前有效口径：同步日志底条绑筛选总数 `filteredTotal`，统计失败保留旧值并在健康区置过期提示；筛选/关键词必须 `nextTick` 后再 `reload()`；详情过程日志默认折叠堆栈行，阶段划分复用 `phaseOf()`，复制走 `copyToClipboard` 单一实现。
- 易踩坑：8848 混载时动态 chunk（`ReTable-*.js`）会拉取失败造成表格空白；不要在混载实例上逐控件验收。
- 备份中心两个动作是**无确认直写**（2026-12-17 实证）：`加入队列`（`enqueueBackup`）点击即 `POST` 入队、`立即备份`（`startBackup`）点击即真实发起备份，都没有二次确认框。验收时只能断言「按钮可用（`disabled=false`）」并记录「点击会真实入队/发起备份」，不要点；误点后按精确任务 id 清理 `ms_backup_task` / `ms_backup_task_item` 并回读计数（本轮误入队 id 58，已删除并回到 28/5）。
- **历史表行内操作在横向虚拟渲染里（2026-12-17 实证）**：历史表 15 列总宽 1788px、容器约 859px，vxe 只把可见列的单元格放进 DOM ——「耗时/开始时间/错误/操作」在横向滚动到最右之前**不存在**，探针按 `button[aria-label="删除产物文件"]` 定位会 0 命中（表象像「行里没有操作按钮」）。正解：先把 `.vxe-table--scroll-x-handle` 的 `scrollLeft` 推到 `scrollWidth` 并派发 `scroll`，等一帧后再取按钮。三页「进度」列逐控件验收末轮：调度 21/21、备份 25/25、同步 9/9，报告 `D:\ch\验收报告\03-数据中心\进度列与悬浮明细\进度列与悬浮明细.md`。
- 构建产物验收通道（2026-12-16 实测）：Obscura 0.2.9 跑本包 dist 会「壳挂不上」（`#app` 恒 0）或把 `/ms/datasource/list` 等请求重置成 `net::ERR_FAILED`，连置顶后的刷新都拿不到；改用 `DS_USE_PW=1`（`temp\ds-url-tc\ds-write2.cjs` 内置开关）走 Playwright 自带 Chromium + `storageState` 注入登录态，同 dist、同代理，结果可信。自建静态代理时 **`server.keepAliveTimeout = 1` 会掐断响应体、整页 JS 全失败**，必须 ≥30s；代理 API 响应可单独 `Connection: close`。
- 194 后端判活口径（2026-12-16 实测，重要）：8082 出现「进程在、调度任务在跑、但前端 curl 全 000」时**不要判为未启动或崩溃**——远端 `netstat` 显示 `0.0.0.0:8082 LISTENING`（PID 即有 `@D:\monitor\monitor.args` 的 java），同时本机观测到该 PID 有上百条 `192.168.50.101:*` 的 ESTABLISHED/CLOSE_WAIT；光标日志里 `mem=99.2%~99.6%`、`cpu=71%~75%`，`SlowSqlDetectInterceptor` 反复报 `SELECT CURRENT_TIMESTAMP` 846~1478ms、`ms_backup_task` 扫描 688~808ms。根因是 194 整机内存/CPU 饱和导致请求超过前端 25~30s 预算，属环境而非产物缺陷。此时不要再 `schtasks /run` 叠进程，也不要按「no listener」重启；先等内存回落，判活以远端 `netstat :8082 + 本地 Invoke-WebRequest` 双证据为准。
- 数据源 CDC 探测的口径（2026-12-17）：后端**已有**探测端点 `GET /ms/monitor/datasync/cdc-capability?datasourceId=`（`SyncTaskController` 委托 `CdcCapabilityRegistry.probe(row, connection)`），前端直接用，不要另建 `/ms/datasource/{id}/cdc-capability`（同一能力两份实现）。`CdcCapabilityRegistry` 先看台账 `datasourceCdcSupported==1`，未开启直接返回不可用 + 修复建议，所以按钮必须只在「已保存且有 id 且台账已开启」时可用，否则必然空跑；切换数据源/重开弹窗要清空上次探测结果，避免张冠李戴。
- 探测结果的缓存与徽标口径（2026-12-17）：`CdcCapabilityRegistry.probe` 现在按数据源 id 缓存 60s，指纹=类型/地址/端口/库/账号/台账开关（**不含口令**），指纹变化或过期即失效；**「无法建立连接」不缓存**（瞬时状态，缓存会让用户修好网络后仍看到旧失败）。因此前端批量探测可以放心按行发起——重复点选不会反复连库，刷新数据源或改台账开关会让缓存自然失效。行徽标只反映「用户主动探测过」的结果（`cdcStates`），不随列表自动探测：每个数据源都要建一次连接，自动逐行探测会打爆源库；后端返回不含 `cdcSupported` 字段时（旧后端）批量入口整体禁用并说明，不伪造结论。
- CDC 入口在「高级设置」里（2026-12-17 浏览器实测发现）：`支持 CDC 变更捕获` 开关和它旁边的探测按钮都位于编辑弹窗的**折叠区「高级设置」**（`.ds-create__advanced-toggle`，默认收起），只按基本字段找 `.ds-cdc__probe` 会得到 0 命中，别当成「控件没渲染」。为此 `openEdit` 改为「该源已开启 `sharedCollect`/`cdcSupported` 时自动展开高级设置」——否则用户想探测时还得先自己找折叠区；新增弹窗保持默认收起。另：列表尚未加载完时批量按钮的 tip 从「后端未提供字段」改为「数据源列表加载中，稍后再探测」，避免把加载中误报成后端能力缺失（首轮探针就是这么假红的）。
- 最近一次大任务结论：2026-12-16 备份中心全面增强已在 194 完成整批部署并在真实浏览器复验主体通过（统计下钻、导出当前页、队列抽屉与整任务重试、计划全链、保留上限保存回读、恢复建库开关与只读预览、操作列几何、操作日志），截图 `F2-01`～`F2-08` 与报告 §十九。**可复用验收口径**：① 统计带下钻点完要读「按备份状态筛选」的真实文本与列表条数，不能只看点击成功；② 导出后必须到下载目录按 mtime 取新文件并读内容核对，不能只看点击；③ 保留上限 `el-input-number` 用 `fill` 不落 v-model，需原生 setter + `input/change` 事件，且保存后要直连 `/config` 回读而不是只看界面旧读数；④ 计划/队列的写入按钮常为图标款（`aria-label` 定位），且加载骨架期间点击无效；⑤ 队列「按表重试」只在 item 为 FAILED/SKIPPED 时放行，item=DONE 返回 false 是设计口径，不要当缺陷。未验：无（本轮范围内全部通过）；环境提醒：8082 慢启需按 PID 过滤 `boot.log` 判活、成对模块须同批换 jar。`F2-09` 为导出三档截图。
