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
- ~~节点运行指标与解析回显上屏（P1+P2 前端）~~（2026-12-15，证据：`serviceManage.ts` 新增 `RuntimeMetricsView`/`ResolvedSettingView`；`ScServerDetailBody` 运行指标区 + 线程与缓冲解析回显小节；`ScServerFormDrawer` 补 workerThreads/eventLoops/bossThreads/bufferSize/soRcvBuf/soSndBuf 六项可选字段；定向 `vue-tsc` 触及文件零命中；共享 8848 未登录守卫浏览器验收 5/5（登录控件真实挂载、#/services 与 #/monitor/server 未登录均拦截回登录页、无 pageerror，`temp/rps-ui-accept/accept2.log`）；登录态逐控件与节点真实数据待后端代理恢复后补测）
- ~~服务管理增强补齐（前端可达项 + 操作日志关键字/结果筛选后端契约）~~（2026-12-15，证据：UNKNOWN 状态分桶前后端同步（`ServerNodePager.statusMatches` + `ServiceStatusFilter`/`statusCounts.unknown` + 页签）；协议下拉提示统一（`buildProtocolOptions` 拼默认端口/需后端/引擎）；字段级校验 `ValidationResult.field` + `isValidListenHost` + 抽屉 `focusFirstError`；切协议 `pruneConfigToFields` 清理旧键；敏感键判定/掩码（`isSensitiveConfigKey`/`maskSensitiveValue`）+ 详情掩码展示 + 抽屉密码布局；数值上限 `numberMax`；行忙碌态 `isRowBusy` + 过滤器启用数 `filterBrief`；页签脏标记 `dirty-change` 透传 + 关闭确认；页签本地持久化 `service-manage.tabs.v1`（只存身份不存草稿）；操作日志关键字/结果筛选（`ServerOperLogService.page` 新增 `keyword`/`success` + 控制器参数校验 + 前端防抖输入）；后端增量编译 EXIT=0、门户测试 EXIT=0、定向 `vue-tsc` 触碰文件零命中（背景 8 条为既有 theme/ui 错误）、编码 BOM=0/STRICT=True/FFFD=0；浏览器登录态逐控件与整组发版仍未实测）
- ~~服务管理预检/批量/模板导入导出（代码落地）~~（2026-12-15，证据：后端 `POST /precheck` dry-run（名称/协议/地址/端口/代理后端/过滤器校验 + 库内监听冲突 + 临时 bind 探活，探活失败仅 WARNING 不阻断）、`POST /batch/start|stop|delete` 逐条执行并回汇总（部分失败以 error 信封承载汇总、前端解包还原）、`GET /templates` 预设（enabled=0、无明文敏感值）、`POST /export` 掩码导出、`POST /import` 停止态建节点（skip/rename、批内同名判冲突）；前端抽屉预检按钮+结果区（ERROR 聚焦首字段、表单变化自动清旧结果）、左栏行内复选+批量条（删除先确认、取消零请求）、模板入口（只回填表单不落库，与克隆源分开不拼 -clone）、导入同名策略下拉+结果条、导出下载 JSON；后端增量编译 EXIT=0、`ServerManageServiceProtocolTest` 10/10（纯静态规则：预检空名/代理缺后端、模板停止态无明文、掩码不改原对象、批量去重上限、端口探活；测试不构造服务，查库/探活编排在 impl，纯校验/目录/模板/去重在 `ServerNodeRules`）、定向 `vue-tsc` 触碰文件仅剩 `ScServiceManage.vue:1059` 一处 HEAD 存量插槽类型错误（其余为 theme/ui 背景错误）、编码 BOM=0/STRICT=True/FFFD=0；未私自起进程，浏览器登录态逐控件与 8082 真链路仍未实测）

## 5. 任务：进行中

- 服务管理页登录态逐控件验收（2026-12-15 开始）：共享 8848 未登录守卫 5/5 已验（`temp/rps-ui-accept`）；登录后节点详情指标区/解析回显与表单 6 项字段的逐项真点、截图与回读待后端代理窗口恢复后补。
- 服务管理预检/批量/模板导入导出浏览器与真链路复验（2026-12-15 开始；代码与编译/门户测试/类型检查已过，见 §4；2026-12-15 六轮续查均未私自起进程：8082 四端点 `/ms/server/host`、`/ms/monitor/server/summary`、`/ms/monitor/server/protocols`、`/ms/monitor/server/templates` 始终为 000（2.1~2.6s）且 TcpTestSucceeded=False、无 8082 监听；8848 属主多次轮换——51632/40852 monitor dev 时根路径 200 且四模块转译 200、批量/模板/导入标记在转译产物内，27272 为他人 `vite preview --outDir PREVIEW_HOST_8848_ACCEPT` 且根路径/`/src/main.ts` 均 404，15456 为 `vite preview --outDir apps/vue-support-monitor-starter/dist` 且根路径 200 但三探针均回同一 index 壳（12275B）非 dev 转译，9222 仅 Obscura 空白页；Obscura fetch vite dev 页 30s deadline 超时属已知工具坑不判页面坏；前后端契约静态审计已过（路径 `/precheck`、`/batch/start|stop|delete`、`/templates`、`/export`、`/import` 及 `ids`/`nodes`/`onConflict`/`version` 字段、批量部分失败走 error 信封承载汇总与前端解包还原一致；2026-12-15 已收紧解包并修正 Promise 链：仅当汇总形状完整且经 `.then(...).catch(...)` 才还原，网络/系统错误照常抛出，原 `.then(onFulfilled, onRejected)` 写法的还原分支永不执行已修）；待 8082 恢复且 8848 回到 monitor dev 后串行验预检冲突/探活、批量部分成功、模板套用不落库、导出掩码下载、导入停止态与同名策略，并截图回读回写 §4；2026-12-15 续查（窗口壳会话）：`172.16.9.194:8082/ms/server/host` 仍无法连接，`127.0.0.1:8848/` 亦无法连接，8848/8082/8798/9333 四端口均无监听，未私自起进程；同日后续复查：8082 仍 000、8848 已无监听（此前 preview 属主已消失），仅 9222 Obscura 在跑；2026-12-15 窗口壳会话再查：8082 四端点（host/summary/protocols/templates）仍无法连接，8848 根路径与 `/src/main.ts` 均无法连接，8848/8082/8798/9333 四端口仍无监听，未私自起进程；同日最新复查：8082 仍 000，8848 已由他人以 `vite preview --outDir apps/vue-support-monitor-starter/dist` 重新占用（PID 56904，根路径 200 但探针均回同一 12275B index 壳、非 dev 转译），未私自起进程；其后复查：8082 仍 000，8848 已无监听（仅 9222 Obscura 在跑），未私自起进程；2026-12-15 窗口壳会话续探：8082 四端点仍无法连接，8848 根路径与 `/src/main.ts` 仍无法连接，8848/8082/8798/9333 均无监听（9222 仅 Obscura），未私自起进程；2026-12-15 窗口壳会话再续探：8082 四端点仍无法连接，8848 根路径与 `/src/main.ts` 仍无法连接，8848/8082/8798/9333 仍无监听（9222 仅 Obscura PID 22968），未私自起进程；2026-12-15 窗口壳会话本轮复查：8082 四端点仍无法连接，8848 根路径与 `/src/main.ts` 仍无法连接，8848/8082/8798/9333 仍无监听，未私自起进程；最新复查：8082 仍 000、8848 仍无监听，仅 9222 Obscura 在跑，未私自起进程；其后复查：8082 仍 000，8848 已由他人以 preview 模式重新占用（PID 30372，根路径 200 但四探针均回同一 12275B index 壳、无 vite client、非 dev 转译），未私自起进程；2026-12-15 窗口壳会话直连复查：8082 四端点（host/summary/protocols/templates）起初 000，随后短暂 200（host 14697B、summary 243B、protocols 7559B、templates 500/113B），紧接着再探四端点均回 000，未私自起进程；8848 属主随后回 monitor dev（PID 45592），仍待 8082 稳定恢复后串行补测；2026-12-15 窗口壳会话本轮三轮直连复查（`curl --noproxy '*'`）：8082 四端点三轮均 000（host/summary/protocols/templates 均 0 字节，约 2.3~2.6s），8848 属主仍为 monitor dev（PID 45592，根页 200/3186B、`/src/main.ts` 200/49403B），9222 仅 Obscura，未私自起进程；2026-12-15 窗口壳会话本轮直连复查：8082 四端点仍 000，8848 根路径与 `/src/main.ts` 亦 000，8848/8082/8798/9333 均无监听（9222 仅 Obscura PID 22968），未私自起进程；2026-12-15 窗口壳会话续直连复查：8082 四端点仍 000，8848 根路径、`/src/main.ts` 与 `/v2/setting/default` 亦 000，8848/8082/8798/9333 均无监听（9222 仅 Obscura PID 22968），未私自起进程）
- 服务管理增强补齐浏览器复验（2026-12-15 开始；范围：UNKNOWN 分桶筛选、字段级校验聚焦、敏感掩码、行忙碌态、页签脏标记/关闭确认/持久化恢复、操作日志关键字与结果筛选的登录态真点与回读截图；当前阻塞：8082 仍不可达且 8848 已无监听（此前 preview 实例也不能当 dev 转译证据），未私自起进程；待 8082 恢复且 8848 回到 monitor dev 后串行复验并回写 §4）
- 服务工作台 UI/功能增强（2026-12-15 开始；范围：左栏运行指标摘要、详情性能下钻展开/收起、720px 与键盘可达终验；待定向类型检查与浏览器验收）
- 监控 8848 UI/功能增强（2026-12-15 开始；范围：主机资产错误条人话化与未选主机占位指标收口；待定向类型检查与浏览器验收）
- Argus 主机画像像素级复刻重构（2026-12-14 开始）：上游源码 `Ray-lea/Argus`（`resources/theme.json`、`src-gpui/src/frontend/pages/performance.rs`/`vitals.rs`/`layout.rs`/`lists.rs`/`details.rs`/`history/*`、`crates/argus-view-logic/src/columns.rs`；GPUI Rust 无 CSS，按几何直译到 Vue koi）；已按源码直译性能页结构（`perf_head` 26px 标题+右侧型号基线、`stat` 20px 大数+12px note、`perf_stats` 双栏 gap 28/堆叠 20、`card_frame` 14/16/16+8px 圆角；栅格 auto-fill minmax(120px,1fr)、gap 20×14、图高 120/80/64）、详情左栏 248、进程右栏 348、进程列宽（名称 220/CPU 70/内存 96/磁盘 104/IO 92/GPU 70/网络 92/线程 76/句柄 86/路径 300）、历史 MIN_LANE=76→主图 228 与 ←/→ 步进；接口走自有后端、前端适配字段；历史三项已于 2026-12-15 真机复测 16/16（见 §4）；当前阻塞：性能卡子卡溢出、详情失败横幅文案、采样中口径三项存量缺陷与进程观察后端存储缺口（见报告「存量缺陷」）；下一步：修三项缺陷并继续进程列表/详情、服务/启动/连接右键与历史双轴的逐控件复测并截图回写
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
- 服务管理后端规则落点：纯判定在 `spring-api-support-common-server-starter` 的 `ServerNodeRules`（预检纯校验、协议目录、模板、批量去重、端口探活），`ServerManageServiceImpl` 只保留查库/查注册表的实例编排；JUnit 只测 `ServerNodeRules` 与值对象，不构造服务实例，也不在 impl 里留空 mapper 降级。
- 最近一次大任务结论：服务管理页结构已定版为左清单筛选 + 右 ReTags 工作区，详情/插件/日志同源取数（见 `ScServiceManage.vue` 头注释）；组网面板增强已落地（主次指标、失败保留、告警定位、健康展开、时间线筛选、服务池展开、跳页与导出），定向类型检查通过；主机 SSH 五种登录方式已于 2026-12-15 生产级浏览器补验 16/16 + 写路径 10/10 + 清理 10/10（证据：`D:\ch\验收报告\07-平台能力\主机资产SSH认证\主机资产SSH认证.md`）。
