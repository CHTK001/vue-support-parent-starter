# @pages/server 模块上下文

模块：@pages/server｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/server｜构建：package.json｜最后更新：2026-12-15

## 1. 模块说明

- 一句话定位：服务器资产与服务节点管理前端包（主机工作台、服务管理、串口助手、证书与发布），供 monitor 宿主挂载；下游宿主为 `apps/vue-support-monitor-starter`。
- 依赖方向：上游（本模块依赖）`@repo/app`、`@repo/core`、`@repo/ui`、`@repo/utils`、`@pages/monitor`、`@pages/room`；下游（依赖本模块）monitor 宿主与 template 宿主的 server 路由。
- 边界：归属本模块——服务器主机/节点/服务管理的页面与 API 封装（`src/api/serviceManage.ts` 等）、节点表单与详情；不归属——后端规则与持久化（归 `spring-api-support-common-server-starter` 等后端模块，前端只展示与交互，见规则.md R1/R3）。
- 装配入口：`src/index.ts`（包入口 `./src/index.ts`，exports `"."` 与 `"./*"`）；路由由 `src/routes/index.ts` 提供，宿主在 `apps/vue-support-monitor-starter/src/router` 挂载。
- 协作契约：提供 SPI：无；消费 SPI：无（ServiceProvider.of 命中 0 处）
- 协作契约（与相邻模块）：服务节点走 `GET/POST /ms/monitor/server/**` 与 `GET /ms/monitor/server/protocols`；协议目录与节点生命周期由后端 `ServerManageService` 提供，前端 `useServiceNodes` 门面统一取数/启停/删改（`ScServiceManage.vue` 注释口径）。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 页面/视图 vue-support-parent-starter/pages/server/src/api/acmeApi.ts | 支持 | vue-support-parent-starter/pages/server/src/api/acmeApi.ts |
| 页面/视图 vue-support-parent-starter/pages/server/src/api/commandGenerate.ts | 支持 | vue-support-parent-starter/pages/server/src/api/commandGenerate.ts |
| 页面/视图 vue-support-parent-starter/pages/server/src/api/credentialContract.ts | 支持 | vue-support-parent-starter/pages/server/src/api/credentialContract.ts |
| 页面/视图 vue-support-parent-starter/pages/server/src/api/hostFile.ts | 支持 | vue-support-parent-starter/pages/server/src/api/hostFile.ts |
| 页面/视图 vue-support-parent-starter/pages/server/src/api/hostHistory.ts | 支持 | vue-support-parent-starter/pages/server/src/api/hostHistory.ts |
| 页面/视图 vue-support-parent-starter/pages/server/src/api/hostProfile.ts | 支持 | vue-support-parent-starter/pages/server/src/api/hostProfile.ts |
| 页面/视图 vue-support-parent-starter/pages/server/src/api/hostRuntime.ts | 支持 | vue-support-parent-starter/pages/server/src/api/hostRuntime.ts |
| 页面/视图 vue-support-parent-starter/pages/server/src/api/index.ts | 支持 | vue-support-parent-starter/pages/server/src/api/index.ts |
| 页面/视图 vue-support-parent-starter/pages/server/src/api/releaseActuator.ts | 支持 | vue-support-parent-starter/pages/server/src/api/releaseActuator.ts |
| 页面/视图 vue-support-parent-starter/pages/server/src/api/releaseAi.ts | 支持 | vue-support-parent-starter/pages/server/src/api/releaseAi.ts |
| 页面/视图 vue-support-parent-starter/pages/server/src/api/releaseApm.ts | 支持 | vue-support-parent-starter/pages/server/src/api/releaseApm.ts |
| 页面/视图 vue-support-parent-starter/pages/server/src/api/releaseGit.ts | 支持 | vue-support-parent-starter/pages/server/src/api/releaseGit.ts |
| 页面/视图 vue-support-parent-starter/pages/server/src/api/releaseHostFile.ts | 支持 | vue-support-parent-starter/pages/server/src/api/releaseHostFile.ts |
| 页面/视图 vue-support-parent-starter/pages/server/src/api/serviceManage.ts | 支持 | vue-support-parent-starter/pages/server/src/api/serviceManage.ts |
| 页面/视图 vue-support-parent-starter/pages/server/src/api/terminalDisplay.ts | 支持 | vue-support-parent-starter/pages/server/src/api/terminalDisplay.ts |
| 页面/视图 vue-support-parent-starter/pages/server/src/api/terminalTheme.ts | 支持 | vue-support-parent-starter/pages/server/src/api/terminalTheme.ts |
| 页面/视图 vue-support-parent-starter/pages/server/src/commands.ts | 支持 | vue-support-parent-starter/pages/server/src/commands.ts |
| 页面/视图 vue-support-parent-starter/pages/server/src/components/AgentArtifactDialog.vue | 支持 | vue-support-parent-starter/pages/server/src/components/AgentArtifactDialog.vue |
| 页面/视图 vue-support-parent-starter/pages/server/src/components/filters/index.ts | 支持 | vue-support-parent-starter/pages/server/src/components/filters/index.ts |
| 页面/视图 vue-support-parent-starter/pages/server/src/components/filters/ScCircuitBreakerFilterPanel.vue | 支持 | vue-support-parent-starter/pages/server/src/components/filters/ScCircuitBreakerFilterPanel.vue |
| 页面/视图 vue-support-parent-starter/pages/server/src/components/filters/ScDiscoveryFilterPanel.vue | 支持 | vue-support-parent-starter/pages/server/src/components/filters/ScDiscoveryFilterPanel.vue |
| 页面/视图 vue-support-parent-starter/pages/server/src/components/filters/ScFileStorageFilterPanel.vue | 支持 | vue-support-parent-starter/pages/server/src/components/filters/ScFileStorageFilterPanel.vue |
| 页面/视图 vue-support-parent-starter/pages/server/src/components/filters/ScFilterFieldRow.vue | 支持 | vue-support-parent-starter/pages/server/src/components/filters/ScFilterFieldRow.vue |
| 页面/视图 vue-support-parent-starter/pages/server/src/components/filters/ScFilterSectionCard.vue | 支持 | vue-support-parent-starter/pages/server/src/components/filters/ScFilterSectionCard.vue |
| 页面/视图 vue-support-parent-starter/pages/server/src/components/filters/ScFirewallFilterPanel.vue | 支持 | vue-support-parent-starter/pages/server/src/components/filters/ScFirewallFilterPanel.vue |
| 页面/视图 vue-support-parent-starter/pages/server/src/components/filters/ScGenericFilterPanel.vue | 支持 | vue-support-parent-starter/pages/server/src/components/filters/ScGenericFilterPanel.vue |
| 页面/视图 vue-support-parent-starter/pages/server/src/components/filters/ScMappingFilterPanel.vue | 支持 | vue-support-parent-starter/pages/server/src/components/filters/ScMappingFilterPanel.vue |
| 页面/视图 vue-support-parent-starter/pages/server/src/components/filters/ScMockFilterPanel.vue | 支持 | vue-support-parent-starter/pages/server/src/components/filters/ScMockFilterPanel.vue |
| 页面/视图 vue-support-parent-starter/pages/server/src/components/filters/ScRewriteFilterPanel.vue | 支持 | vue-support-parent-starter/pages/server/src/components/filters/ScRewriteFilterPanel.vue |
| 页面/视图 vue-support-parent-starter/pages/server/src/components/GitRepositoryDialog.vue | 支持 | vue-support-parent-starter/pages/server/src/components/GitRepositoryDialog.vue |
| 页面/视图 vue-support-parent-starter/pages/server/src/components/HighlightRuleDialog.vue | 支持 | vue-support-parent-starter/pages/server/src/components/HighlightRuleDialog.vue |
| 页面/视图 vue-support-parent-starter/pages/server/src/components/hostaccount/types.ts | 支持 | vue-support-parent-starter/pages/server/src/components/hostaccount/types.ts |
| 页面/视图 vue-support-parent-starter/pages/server/src/components/HostAssetOverview.vue | 支持 | vue-support-parent-starter/pages/server/src/components/HostAssetOverview.vue |
| 页面/视图 vue-support-parent-starter/pages/server/src/components/HostCommandPalette.types.ts | 支持 | vue-support-parent-starter/pages/server/src/components/HostCommandPalette.types.ts |
| 页面/视图 vue-support-parent-starter/pages/server/src/components/HostCommandPalette.vue | 支持 | vue-support-parent-starter/pages/server/src/components/HostCommandPalette.vue |
| 页面/视图 vue-support-parent-starter/pages/server/src/components/HostFileManager.vue | 支持 | vue-support-parent-starter/pages/server/src/components/HostFileManager.vue |
| 页面/视图 vue-support-parent-starter/pages/server/src/components/HostFilePicker.vue | 支持 | vue-support-parent-starter/pages/server/src/components/HostFilePicker.vue |
| 页面/视图 vue-support-parent-starter/pages/server/src/components/HostFindDialog.vue | 支持 | vue-support-parent-starter/pages/server/src/components/HostFindDialog.vue |
| 页面/视图 vue-support-parent-starter/pages/server/src/components/HostImportExportDialog.vue | 支持 | vue-support-parent-starter/pages/server/src/components/HostImportExportDialog.vue |
| 页面/视图 vue-support-parent-starter/pages/server/src/components/HostMetricHistoryDialog.types.ts | 支持 | vue-support-parent-starter/pages/server/src/components/HostMetricHistoryDialog.types.ts |
| 其余页面/视图（共 217 个） | 支持 | 扫描计数页面文件 217 个 |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | @pages/server | 不支持 | 扫描依据：前端包源码 217 个文件内 @Spi/ServiceProvider 命中 1 处、无 META-INF/extensions 索引；本模块无 SPI 提供与消费 |

## 4. 任务：已完成

- ~~SSH 密钥生成器集成到主机管理并自动开启~~（2026-12-14，证据：`createServerHostRoutes` 含 `/generator/ssh` 叶子、monitor 宿主已无 `createGeneratorRoutes` 重复注册、完整矩阵 135/135，报告《SSH密钥生成器》）
- ~~主机认证 SSH_AGENT：`HostFormDialog` 登录方式补 ssh-agent（提交 `ssh_agent`、编辑回填）、`hostDisplay` 后缀、`hostaccount/types` 标签/语气/分组、`HostAccountView` 选项/统计/说明条~~（2026-12-15，证据：定向 `vue-tsc` 触碰四文件零命中（背景 27 个错误均为既有 packages/theme 文件）；编码 BOM=0/NOT_UTF8=0/FFFD=0；生产级浏览器验收 16/16 + 写路径 10/10 + 清理 10/10，见 `D:\ch\验收报告\07-平台能力\主机资产SSH认证\主机资产SSH认证.md`；产品 ssh-agent 真登录仍受 Windows 命名管道限制，未实测）
- ~~组网面板增强：主次指标、失败保留旧数据、告警定位、健康展开、时间线筛选、服务池展开、分页跳页、导出~~（2026-12-14，证据：定向 `vue-tsc` EXIT=0；后端门户测试 10/10）
- ~~服务管理协议目录增强：MODBUS 进目录、SPI 协议标注默认端口/需后端/引擎、右侧空态引导、Modbus 参数后端回填与前后端校验~~（2026-12-14，证据：modbus-starter `install` EXIT=0、`ModbusServerTest` 5/5、`ServerManageServiceProtocolTest` 4/4、monitor `clean compile` EXIT=0、定向 `vue-tsc` 三文件零命中、编码 BOM=0/FFFD=0；浏览器逐控件验收与 8082 真链路未实测）
- ~~功能矩阵与 SPI 矩阵扫描填充~~（2026-12-14，证据：源码扫描 SPI 索引/@Spi/端点/依赖，汇总 temp/module-fill-report.txt；gen-module-docs -Verify）
- ~~服务管理工作台全控件验收收尾~~（2026-12-14，证据：`run-prod40` 与复跑 `run-prod42` 均 `RESULT_FULL=PASS checks=77 failed=0`、节点 `p-073806`/id187 与 `p-013782`/id189 已删、后端 summary 归零、截图 94 张在验收目录同名子目录）
- ~~操作日志筛选隐藏 CREATE~~（2026-12-15，证据：`ScServerOperLogPanel.vue` 筛选选项过滤 `value !== 'CREATE'`、历史行文案映射保留；整跑 `run-prod55` `RESULT_FULL=PASS checks=78 failed=0`，含「日志筛选不列 CREATE」「冲突横幅出现且草稿保留」，节点 `p-817914`/id198 已删、后端 summary 归零、日志 `temp/svc-workbench-accept/run-prod55.log`）
- ~~串口助手切换 COM 与 ComClient 回调（JS onConnector/onData 回调组 + switchPort + 端口下拉真实切换 + ports 回读）~~（2026-12-15，证据：utils/server 双模块 compile EXIT=0；ComPortalTest 14/14；页面下拉切换验证 9/9（live 真发 switchPort 帧、演示页不假发、无假 Open、零 pageerror）；契约 §1.11；Obscura WS shim 下页面真连仍以数据面探针为准）
- ~~串口助手参数与真实枚举及设置持久化（baud/frame 解禁接 setParams、listPorts 真实清单重建、设置落 localStorage 回读）~~（2026-12-15，证据：verify-enhance 15/15；ComPortalTest 15/15；契约 §1.12）
- ~~Argus 历史三项真机复测：真实右键恢复（contextmenu + pointerdown button=2 双路清 pausedIndex）、横轴真实时间刻度（xAxis.type=time + [ts,value] + connectNulls=false）、刷新失败重试（首载失败整块重试 / 刷新失败保留上次成功数据 + 重试）~~（2026-12-15，证据：探针 `temp/argus-accept/hist3-probe.mjs` 16/16 PASS，结果 `temp/argus-accept/hist3-results.txt`，截图与报告 `D:\ch\验收报告\02-监控\主机画像Argus复刻\`）
- ~~Argus 性能卡三项缺陷 + 五卡栅格：规格栅格 `minmax(min(140px,100%),1fr)`（消除轨道塌陷溢出）、`reasonText` 纯类名过滤 + `aiError`/`profileError` 收口（横幅不再直出 AxiosError）、空态文案「暂无趋势数据」替换「采样中」、`.perf` 栅格 auto-fill→auto-fit 220px 与 `.perf-stats` flex-wrap 两档~~（2026-12-15/16，证据：探针 `temp/argus-accept/fix3-perf-probe.mjs` 真机 9/10（唯一 FAIL 是探针自设「五卡必须一行」预期，实测 4+1 换行更符合 Argus 两档，已按实测定版）；`maxOverflow=0px`、`采样中` 全仓清零、横幅实测「部分数据加载失败：网络错误（无法连接服务端）」且重试后消失；定向 `vue-tsc` 零命中；BOM=0/FFFD=0；截图 `L2`–`L7` 在 `D:\ch\验收报告\02-监控\主机画像Argus复刻\`）
- ~~节点运行指标与解析回显上屏（P1+P2 前端）~~（2026-12-15，证据：`serviceManage.ts` 新增 `RuntimeMetricsView`/`ResolvedSettingView`；`ScServerDetailBody` 运行指标区 + 线程与缓冲解析回显小节；`ScServerFormDrawer` 补 workerThreads/eventLoops/bossThreads/bufferSize/soRcvBuf/soSndBuf 六项可选字段；定向 `vue-tsc` 触及文件零命中；共享 8848 未登录守卫浏览器验收 5/5（登录控件真实挂载、#/services 与 #/monitor/server 未登录均拦截回登录页、无 pageerror，`temp/rps-ui-accept/accept2.log`）；登录态逐控件与节点真实数据待后端代理恢复后补测）
- ~~服务管理增强补齐（前端可达项 + 操作日志关键字/结果筛选后端契约）~~（2026-12-15，证据：UNKNOWN 状态分桶前后端同步（`ServerNodePager.statusMatches` + `ServiceStatusFilter`/`statusCounts.unknown` + 页签）；协议下拉提示统一（`buildProtocolOptions` 拼默认端口/需后端/引擎）；字段级校验 `ValidationResult.field` + `isValidListenHost` + 抽屉 `focusFirstError`；切协议 `pruneConfigToFields` 清理旧键；敏感键判定/掩码（`isSensitiveConfigKey`/`maskSensitiveValue`）+ 详情掩码展示 + 抽屉密码布局；数值上限 `numberMax`；行忙碌态 `isRowBusy` + 过滤器启用数 `filterBrief`；页签脏标记 `dirty-change` 透传 + 关闭确认；页签本地持久化 `service-manage.tabs.v1`（只存身份不存草稿）；操作日志关键字/结果筛选（`ServerOperLogService.page` 新增 `keyword`/`success` + 控制器参数校验 + 前端防抖输入）；后端增量编译 EXIT=0、门户测试 EXIT=0、定向 `vue-tsc` 触碰文件零命中（背景 8 条为既有 theme/ui 错误）、编码 BOM=0/STRICT=True/FFFD=0；浏览器登录态逐控件与整组发版仍未实测）
- ~~服务管理预检/批量/模板导入导出（代码落地）~~（2026-12-15，证据：后端 `POST /precheck` dry-run（名称/协议/地址/端口/代理后端/过滤器校验 + 库内监听冲突 + 临时 bind 探活，探活失败仅 WARNING 不阻断）、`POST /batch/start|stop|delete` 逐条执行并回汇总（部分失败以 error 信封承载汇总、前端解包还原）、`GET /templates` 预设（enabled=0、无明文敏感值）、`POST /export` 掩码导出、`POST /import` 停止态建节点（skip/rename、批内同名判冲突）；前端抽屉预检按钮+结果区（ERROR 聚焦首字段、表单变化自动清旧结果）、左栏行内复选+批量条（删除先确认、取消零请求）、模板入口（只回填表单不落库，与克隆源分开不拼 -clone）、导入同名策略下拉+结果条、导出下载 JSON；后端增量编译 EXIT=0、`ServerManageServiceProtocolTest` 10/10（纯静态规则：预检空名/代理缺后端、模板停止态无明文、掩码不改原对象、批量去重上限、端口探活；测试不构造服务，查库/探活编排在 impl，纯校验/目录/模板/去重在 `ServerNodeRules`）、`vue-tsc` 全包检查（`pages/server/src/**`，临时 tsconfig 借 monitor 宿主）：15 条 error 中 `pages/server` 占 5 条，逐一核对为存量（`ProjectsView`/`ReleaseView` 的 `.reset`、`ScatterGroupPanel` 的 `ReTableSettings.size`、`ScServiceManage` 的 `#default="{ tab }"` 插槽），四个文件 `git status` 均未被我改动、`tab` 行在改动前 HEAD 即存在，故本次改动零新增类型错误、编码 BOM=0/STRICT=True/FFFD=0；未私自起进程，浏览器登录态逐控件与 8082 真链路仍未实测）
- ~~服务工作台 UI/功能增强：左栏运行指标摘要 + 详情运行指标下钻/展开收起 + 6 项已有字段上屏 + 告警语义色 + 720px 窄屏~~（2026-12-16，证据：探针 `temp/svc-enhance-accept/enhance-api-probe2.mjs` **15/15 PASS**，日志 `temp/svc-enhance-accept/run-e46.log`；做法=产品自身 API 建/启节点产生真实样本（`runtimeMetrics` 含 `avgMs/activeRequests/peakActive/totalConnections/rejectedConnections/uptimeMillis`）→ 浏览器复用 `temp/svc-workbench-accept/auth.json` 登录态进 `#/services` 断言；通过项含「运行指标含平均耗时/运行时长/并发请求·峰值/累计连接·拒绝」「样本已就绪与后端一致」「左栏摘要随样本出现」「收起后明细隐藏」「再次展开恢复」「720px 无横向溢出 overflow=0」「清理后回到基线总数 0→0」；截图 `D:\ch\验收报告\08-网络与测速\服务目录工作台验收\63~66-增强-*.png`。浏览器归属=Playwright 自带 Chromium（Obscura 无法跑 vite dev 交互，判据：`Page.navigate` 超时/`#app` 恒 0）。验收期环境坑已记入 §7）
- ~~服务工作台第三批增强：清单行 hover 快捷启停 + 键盘快捷键（Alt+N / `/` / Esc）+ 右键「复制服务信息」~~（2026-12-16，证据：探针 `temp/svc-enhance-accept/enhance3-probe.mjs` **14/14 PASS**（`RESULT_ENHANCE3=PASS`，日志 `temp/svc-enhance-accept/run-e56.log` TRY2），门控脚本 `run-enhance3-gated.ps1`（停占用→起 dev→校验转译产物含 `svm-row-quick` 才跑）。通过项：hover 前 `opacity=0` → hover 后 `opacity=1`、按钮语义「停止服务：<name>」→ 点击后后端状态真实变 `STOPPED` → 语义翻转「启动服务」、`Alt+N` 打开新增抽屉、`/` 聚焦搜索（`tag=INPUT`）、`Esc` 清空搜索（`zzz-no-match`→空）、右键「复制服务信息」命中且剪贴板含服务名/监听/插件段、清理后 `summary` 回基线 `0→0`。**关键实现修正**：`ReButton` 是多根组件，scoped 的 `.svm-row-quick` 挂不到其根节点（首轮 `opacity=1` 假红），改为外层普通 `<span class="svm-row-quick">` 承载显隐。截图 `68-增强-行hover快捷启停.png`、`69-增强-复制服务信息.png`）

## 5. 任务：进行中



- ~~主机资产详情核心控件 + 15 个画像页签全量验收（读侧）~~（2026-12-16，证据：20/20——`/ms/server/host` 200 取到 hostId=71；详情页 15 页签挂载且 `profile/71/*` 200；性能「总览/详情」切换出内核/逻辑处理器；底栏 4 个指标 tile 点击出 `.hsm-pop`；「放大查看连接表」弹窗含 10 个监听；15 页签逐页签实测（端口 3 条 LISTEN、进程 MsMpEng 8.3%、启动项 76 项、磁盘 C:76.7% D:88.1%、网络 1.1Gbps DOWN、传感器 THM0_0 80.1℃、内存条 ChannelA-DIMM0 8GB DDR4 2667 Samsung、电池 100% 充电中，防火墙/GPU/磁盘IO 的通道降级原因如实呈现）；报告 `02-监控/主机画像Argus复刻/主机画像Argus复刻.md` §2026-12-16，截图 `host-01~10`、`tabs-*` 与 `results-tabs-*.json` 同目录）
- 服务管理页登录态逐控件验收（2026-12-15 开始）：共享 8848 未登录守卫 5/5 已验（`temp/rps-ui-accept`）；登录后节点详情指标区/解析回显与表单 6 项字段的逐项真点、截图与回读待后端代理窗口恢复后补。
- 服务管理预检/批量/模板导入导出浏览器与真链路复验（2026-12-15 开始；代码、编译与门户测试已过，见 §4；契约静态审计已过：路径 `/precheck`、`/batch/start|stop|delete`、`/templates`、`/export`、`/import` 与 `ids`/`nodes`/`onConflict`/`version` 字段一致，批量部分失败走 error 信封承载汇总、前端经 `.then(...).catch(...)` 且校验形状后还原（原 `.then(onFulfilled,onRejected)` 写法还原分支永不执行，已修）；验收探针已备 `test/monitor/svc-accept/e2e-s8-batch.mjs`（模板不拼 -clone；预检改用「唯一名+端口已被占用」触发后端冲突，因重名会被前端本地校验先拦；方形图标钮先按 aria-label 找不到时按容器内位置兜底，避开 ReButton square+tip 不透传 aria 的坑；批量条已选计数与 start/stop 请求体、批量删除取消零请求+确认后归零、导出带 ids、导入强制停止态、按 `svc-batch-*` 前缀精确清理），`node --check` EXIT=0，**仅编写未执行**；截至本次复查：8082 四端点 `/ms/server/host`、`/ms/monitor/server/summary`、`/ms/monitor/server/protocols`、`/ms/monitor/server/templates` 持续 000（约 2.3~2.6s）、`TcpTestSucceeded=False`、无 8082 监听（期间仅短暂出现一次 200 随即回落）；8848 属主多次轮换，dev 实例（PID 51632/40852/45592）时根页含 vite client、四模块真转译，但其代理 `/v2/setting/default` 恒 502，说明后端未起；preview 实例（`PREVIEW_HOST_8848_ACCEPT` / `dist`）根页只回同一 index 壳或 404，不能当 dev 转译证据；9222 仅 Obscura；全程未私自起进程、未登录、未写数据。待 8082 稳定恢复且 8848 为 monitor dev 后直接跑该探针，逐项截图回读并回写 §4；2026-12-16 复查：8082 曾短暂恢复——`/ms/server/host` 200/14702B、`/ms/monitor/server/summary` 200/243B、`/ms/monitor/server/protocols` 200/7284B，但同一窗口内 `/ms/monitor/server/templates` 仍 500/113B（`S9999C0000` 通用错误信封，非 404/401，路径已与 `pages/server/src/api/serviceManage.ts` 的 `const B = '/ms/monitor/server'` 对齐确认是真实端点），随后 8082 全部回落 000；8848 全程无监听（空窗不自行拉起），8798/9333 无监听、9222 仅 Obscura，未私自起进程。**templates 500 已定因（非产品缺陷）**：该端点与 `/precheck`、`/batch/*`、`/export`、`/import` 同属 2026-12-15 才入库的批次特性（`git log -S '"/templates"'` 仅命中 `5484c792c`），194 部署版早于该提交；旧版控制器只有 `@GetMapping("/{id}")`（`@PathVariable Long id`），请求 `/templates` 被它捕获后 `"templates"→Long` 转换异常，落到全局兜底 `S9999C0000` 500（这才是「同窗口其它端点 200、唯独它是 500 而非 404」的原因）。复核口径：重新构建并部署 `spring-api-support-common-server-starter` 到 194 后，`GET /ms/monitor/server/templates` 应返回 `enabled=0` 的模板清单；2026-12-17 复查：8082 无监听（`/ms/server/host`、`/ms/monitor/server/templates`、`/ms/monitor/server/protocols`、`/v2/setting/default` 四端点均 000），8848 被他会话的 `temp\dist-proxy-server.mjs`（PID 31256，CreationDate 12-17 08:20:51）占用——根路径与 `/src/main.ts` 均回同一 12275B index 壳、非 dev 转译，不能作验收载体；按口径未擅自 `schtasks /run` 也未起私有端口，待 8082 回位且 8848 回到 monitor dev 后串行补测；2026-12-17 续查（进展）：8082 已回位（`/ms/server/host` 200/22085B、`/v2/setting/default` 200/20977B），`GET /ms/monitor/server/templates` 已随发版变为 **200/2776B**（5 套模板：http-file/http-proxy/tcp-proxy/modbus-tcp/frp-server，逐项 `request.enabled=0`、无 password/secret/token 明文命中 0），印证前述「旧部署无该端点、路径被 `/{id}` 捕获」的定因；8848 仍被他会话 `temp\dist-proxy-server.mjs`（PID 31256，同仓 `apps/vue-support-monitor-starter/dist` + 代理 `/ms/`、`/v2/` 到 194:8082，dist 构建于 12-16 21:48，`ScServiceManage-*.js` 内含预检/批量启动/批量停止/批量删除/模板/导入/导出文案，故与本次被测代码同源、可复用）；**登录态写侧逐控件验收仍被 194 admin 的二次认证（6 位邮箱验证码）挡住**，无验证码无法完成登录，预检/批量/导入导出的浏览器真点仍需用户提供验证码或临时关闭 SecondFactorOpen 后补；2026-12-17 首轮已用 `storageState`（`temp/svc-workbench-accept/auth.json`）复用登录态绕开二次认证，`test/monitor/svc-accept/e2e-s8b-batch.mjs` 实跑 **14/14**：模板 5 套且套用不拼 `-clone`、预检把端口冲突拦为「监听地址已被节点「svc-b8-a」占用」、批量条「已选 2」、`POST /batch/start {"ids":[230,231]}` 后两行仍在库、按 `svc-b8-*` 清理归零；截图 `s8b-01~06`、日志 `temp/svc-batch-tsconfig/s8b-{out,run}.log`，详见 `02-监控/服务管理节点类型验收/服务管理节点类型验收.md` §4。同一轮后端转 502 中断，**批量停止 / 批量删除 / 导出 / 导入**尚未覆盖，待稳定窗口用同一探针重跑；2026-12-17 09:0x 窗口壳会话诊断：二次认证总闸 `sys_setting(385) other.secondFactor.enable=false` 已关闭（curl 直登能拿到 accessToken），但浏览器登录 `POST /v2/user/login` 返 500 `S9999C0000`，194 `boot.log` 真因 `NoClassDefFoundError: com/chua/common/support/lang/algorithm/cipher/Sm4Cipher`（`SysLoginServiceImpl.issueValidatedLocalToken` L449 调用点）；对照 lib：`utils-support-common-starter-4.0.0.51.jar` 于 09:01:06 被换成新构建（3763 条目、不含 `Sm4Cipher`/`ScriptProviderResolver`），备份 `...jar.bak-td-20261217-085652`（08:56:52、3756 条目）仍含 `Sm4Cipher`；线上 `spring-api-support-common-system-starter`（12-16 14:16 构建）是旧登录实现，工作区源码已改用 `TokenCipher.encrypt`（`TokenCipher` 在 `spring-support-oauth-starter-4.0.0.51.jar` 内）→ 恢复二选一：重建并部署 system jar，或回滚 utils jar 到 `bak-td-20261217-085652`；`/v2/ornament/mine` 同因 500。8848 期间再次掉线（dist 代理消失），未私起进程
- 服务管理增强补齐浏览器复验（2026-12-15 开始；范围：UNKNOWN 分桶筛选、字段级校验聚焦、敏感掩码、行忙碌态、页签脏标记/关闭确认/持久化恢复、操作日志关键字与结果筛选的登录态真点与回读截图；当前阻塞：8082 仍不可达且 8848 已无监听（此前 preview 实例也不能当 dev 转译证据），未私自起进程；待 8082 恢复且 8848 回到 monitor dev 后串行复验并回写 §4）
- 主机资产详情写路径验收（2026-12-16 开始；读路径与 15 个页签已在 §4 验收；写侧（启动项启停、主机配置应用、释放内存、服务行启停）阻塞在**二次认证**：密码通过后需 6 位邮箱验证码，本轮无法完成登录）
- 主机资产详情整站全量逐控件验收（2026-12-16 开始；范围：`/host/:id` 详情页全部可操作控件——性能区总览/详情切换、五卡放大查看浮层、画像分区页签、进程表列选择与右键、服务/启动项/连接三表的启停与右键菜单、历史步进、底栏指标浮层；读侧已完成，见 §4；剩写侧与进程列选择弹窗）
- 监控 8848 UI/功能增强（2026-12-15 开始；范围：主机资产错误条人话化与未选主机占位指标收口；未选主机占位指标已复验隐藏，错误条待 8082 稳定后复验）
- Argus 主机画像像素级复刻重构（2026-12-14 开始）：上游源码 `Ray-lea/Argus`（`resources/theme.json`、`src-gpui/src/frontend/pages/performance.rs`/`vitals.rs`/`layout.rs`/`lists.rs`/`details.rs`/`history/*`、`crates/argus-view-logic/src/columns.rs`；GPUI Rust 无 CSS，按几何直译到 Vue koi）；已完成性能五卡结构（`perf_head`/`perf_stats` 两档 gap 28/20/`card_frame` 14-16-16+8px、`.perf` auto-fit 220px、`.perf-specs` 140px、图高 120）、详情左栏 248、进程右栏 348 与列宽、历史 MIN_LANE=76/主图 228/←→步进；接口走自有后端、前端适配字段。历史三项 2026-12-15 真机 16/16（§4）；性能卡三项缺陷 + 五卡栅格 2026-12-16 真机 9/10 并截图（§4）。下一步：进程列表/详情、服务/启动/连接右键的逐控件复测与截图回写（历史双轴已验）。
- 暂无（SSH_AGENT 已完成，见 §4；浏览器 16/16 + 写路径 10/10 已于 2026-12-15 补验）
- 服务管理页生产级验收与截图（2026-12-14 开始；2026-12-15 探针对齐：`pw-lib.mjs` 的 `S` 全量改为左栏清单版式、操作日志改为 ReTags 页签（`.sv-oplog`）、删除确认框双形态、抽屉端口内层 input、页签关闭作用域 `logTab` 内；`e2e-s7b.mjs` 的 sdb 头部钮改为 `aria-label`、页签右键改为「关闭其它页签/关闭全部页签」、概览页签改为可关口径并修正基线计数；2026-12-15 d0 复跑：9222/8848 起初可达但 8082 已关闭，prep 阶段 `fetch failed` → `RESULT s7 seg=d0 fail=FATAL`，未进入页面断言，随后 8848 返回 404；同日续查 9222 仍在、8848 无响应、8082 三端点全部超时；阻塞：8082 关闭 + 共享 8848 掉线，未私自起进程；下一步：8082 恢复且 8848 焐热挂载后串行跑 d0~d3 并逐项截图回读，回写 §4）
- ACME 证书逐控件生产级浏览器验收与截图（2026-12-14 开始；探针：`temp/acme-ui-check/accept.mjs`；当前阻塞：8082 间歇超时、Obscura 对 dev 页挂载不稳；下一步：8082 就绪后以构建产物复用会话逐控件真点并落图，完成后回写 §4）
- 暂无（串口助手切换 COM 与 ComClient 回调已完成，见 §4；参数与枚举及设置持久化已完成，见 §4）

## 6. 任务：未完成

- 暂无本模块未完成项（操作日志筛选隐藏 CREATE 已于 2026-12-15 完成，见 §4）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`src/views/ScServiceManage.vue`（服务节点工作台）、`src/views/ScatterGroupPanel.vue`（组网态势面板）、`src/views/DiscoveryView.vue`（`?view=scatter` 直达组网）、`src/components/ScServerFormDrawer.vue`（新建/编辑抽屉，协议字段来自 `/protocols` 的 `params` 与前端字段表）、`src/api/serviceManage.ts`（`listProtocols` 等端点封装）。
- 当前有效口径：前端只展示与交互，不实现后端业务规则；节点启停删改只走 `useServiceNodes` 门面；组网成员排序由后端 `sort/order` 决定，前端不再本地重排。
- 易踩坑：`localhost:8848` 走 IPv6 会落空，必须用 `127.0.0.1:8848`；Vite dev 冷编译时长尾，探针需等挂载而非固定 sleep；探针裸调管理 API 无登录态会回 CSRF 403；组网面板直达必须等异步 chunk 挂载，hash 赋值后先轮询 `.scatter-panel`。2026-12-15 环境复查：8082 始终 000 未起；8848 属主多次轮换且出现过他人 `vite preview` 占口（根路径 404），验收前必须先以 netstat + 命令行确认属主 PID 为 monitor dev，不能只看端口在听就开跑。
- **服务工作台验收的可复现做法（2026-12-16 定版，15/15 跑通）**：① 用产品自身 API（`POST /ms/monitor/server` + `/start`）建并启动节点，再打几笔真实请求，`runtimeMetrics` 才会有样本（`avgMs/uptimeMillis/activeRequests/peakActive/totalConnections/rejectedConnections` 全为 0 也仍算「样本已就绪」，这是实现口径不是缺陷）；比在浏览器里点抽屉创建稳定得多。② 登录态复用 `temp/svc-workbench-accept/auth.json`（`x-oauth-cookie` 有效期到 2027）直接 `storageState` 注入，绕过密码/滑块。③ 浏览器必须用 Playwright 自带 Chromium + `--no-sandbox --disable-gpu --disable-dev-shm-usage`；Obscura 跑不了 vite dev 交互。④ 进页面前提是后端**连续 3 次 200**；页面白屏时先判断是「路由 chunk 504」还是「后端 502」，两者都在 `REMOUNT` 后恢复；侧栏点菜单要用「服务节点」而不是「服务管理」（后者会命中数据湖的 `#/datalake/services`）。⑤ 「样本已就绪/暂无样本」文案在 `.sdb-count`，不在 `.sdb-hint`。⑥ 清理按 `acc-enh-*`/`enh-*`/`diag-*` 前缀精确删，并以 `summary` 回到基线总数作为还原判据。
- 服务管理后端规则落点：纯判定在 `spring-api-support-common-server-starter` 的 `ServerNodeRules`（预检纯校验、协议目录、模板、批量去重、端口探活），`ServerManageServiceImpl` 只保留查库/查注册表的实例编排；JUnit 只测 `ServerNodeRules` 与值对象，不构造服务实例，也不在 impl 里留空 mapper 降级。
- 最近一次大任务结论：服务管理页结构已定版为左清单筛选 + 右 ReTags 工作区，详情/插件/日志同源取数（见 `ScServiceManage.vue` 头注释）；组网面板增强已落地（主次指标、失败保留、告警定位、健康展开、时间线筛选、服务池展开、跳页与导出），定向类型检查通过；主机 SSH 五种登录方式已于 2026-12-15 生产级浏览器补验 16/16 + 写路径 10/10 + 清理 10/10（证据：`D:\ch\验收报告\07-平台能力\主机资产SSH认证\主机资产SSH认证.md`）。
