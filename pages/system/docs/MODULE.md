模块：@pages/system｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/system｜构建：package.json｜最后更新：2026-12-15

## 1. 模块说明

- 一句话定位：系统管理页面包（用户/角色/菜单/字典/日志/公告/反馈/参数配置/在线用户/个人中心 + monitor 子页），供 system 壳（8096）与 monitor 宿主共享路由。
- 依赖方向：上游依赖 `@repo/core`、`@repo/ui`、`@repo/theme`、`@repo/utils` 与同仓 `pages/*`；下游由 `apps/vue-support-system-starter` 与 `apps/vue-support-monitor-starter` 挂载。
- 边界：归本模块的是系统管理页面与交互（权限/菜单/参数的呈现与提交）；不归本模块的是后端业务规则、权限判定与数据持久化（归 spring 侧 system/common 模块）。见规则.md R1/R2：前端只调后端契约，不实现后端规则。
- 装配入口：`src/index.ts` 与各页面 `views/*.vue` 路由工厂；宿主通过 `@pages/system` 引入。
- 协作契约（与相邻模块）：只调用后端 `/v2/**` 既有契约；按钮统一 `ReButton`（操作列 square），开关统一 `ReSegmented`，输入提示放 suffix（AGENTS §十三定版）。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 角色管理（权限树展开/收起、全选/反选、清空） | 支持 | `src/views/RoleManage.vue`（2026-12-14：原 `el-button-group` 两组改原生 `<div role="group">` + 拼接样式，按钮本就是 `ReButton`） |
| 策略中心页签（模块台账/分模块配置/保存回执） | 支持 | 已独立成包 `@pages/policy`（`src/views/policy/tabs/PolicyCenterTab.vue`；`/v2/policy-center/**` 调用仍登记在本包 `systemApi.ts`，由 policy 包再导出）（2026-12-17 迁出） |
| 消息模板管理（富文本工具栏加粗/斜体/下划线/列表/对齐） | 支持 | `src/views/MessageManage.vue`（2026-12-14：三组 `el-button-group` 改原生组容器，样式 `rich-editor__group` 同步） |
| 服务器监控大盘（KPI/趋势/内存池/磁盘网络/JVM 详情） | 支持 | `src/views/monitor/ServerMonitor.vue`（2026-12-14：页头图标按钮、卡片 chip、JVM 展开/复制全部迁 `ReButton`；同轮 monitor 其余页面普通动作按钮继续收口，结构页签/分段控件保留原生按钮） |
| 在线用户（统计/搜索/强制下线） | 支持 | `src/views/OnlineUserManage.vue` + `src/views/components/OnlineUserStats.vue`；三段 43/43 + 头像复制 8/8 + 增强 15/15（`results-enhance.json`，2026-12-15） |
| 其余系统页（用户/菜单/字典/参数/公告等） | 未实测 | 待逐页浏览器复验后填依据；本轮未逐页真点 |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 本模块无 SPI 提供与消费 | - | - | @pages/system | 不支持 | 前端页面包无 `META-INF/extensions` 索引与 `@Spi` 实现；后端能力一律走 HTTP 契约调用 |

## 4. 任务：已完成

- ~~审计中心（三页签）+ 异常日志清理 + 二次验证接入~~（2026-12-17，证据：`views/AuditCenterView.vue` 统一入口（操作/登录/异常，按需加载 + `v-show` 保活）；`views/ErrorLogManage.vue` 列表/详情/按天清理；`systemApi.ts` 新增 `getStepUpStatus/requestStepUp`、`cleanErrorLog(days, token?)` 带 `X-Step-Up-Token`；清理前按 TOTP 绑定态取二次验证令牌（未启用/旧后端自动降级）；`vue-tsc` 触及文件零错误；`vite build` built in 8m 8s EXIT=0；运行态未实测）

- ~~ServerMonitor RESTful 口径切换 RPS~~（2026-12-15，证据：`ServerMonitor.vue` 模式值 `qps`→`rps`（旧值归一化兼容）、变量 `restfulRpsTrend/restfulRpsNow`、文案「窗口 RPS」；`types.ts` 新增 `windowRps/rps` 与历史 `windowQps/qps` 双读；Top 接口增失败率派生（success/fail 已有字段）；定向 `vue-tsc` 基线对照 11=11 零新增（背景均为 ReInput/ReTable/ReButtonGroup 既有错误）；四文件 BOM=0/U+FFFD=0；浏览器逐控件验收受 8848 代理 502 未实测）

- ~~在线用户统计与表格生产级浏览器验收~~（2026-12-14，证据：报告 `04-系统/在线用户/在线用户.md`，三段 43/43——chart 14/14（柱 7 根、峰值 50 次、指标切换与 hover/click）、table 14/14（展开搜索→无命中归 0→重置恢复→刷新）、batch 15/15（真实勾选→确认框→取消零 kick、单行确认框→取消零 kick）；同目录 13 张断言截图 + `results-*.json`）
- ~~顶栏头像「复制个人信息」真实链路验收~~（2026-12-14，证据：同报告 avatar-copy 段 8/8（真实登录→下拉→真实点击→真实剪贴板读回且无令牌/内部标识泄漏→键盘聚焦环 `solid/2px`→应用主题链切暗色），`20/21/22-*.png` + `results-avatar-copy.json`（落盘脱敏）；同轮发现并修复 system 壳工具栏未声明 `user` 条目致头像不渲染，见应用壳 `docs/MODULE.md` §4）
- ~~`RoleManage`/`MessageManage` 的 `el-button-group` 收敛~~（2026-12-14，证据：`rg "<el-button"` 在 `pages/system/src` 归零（`el-button-group` 已删）；`vue-tsc` 触及文件 0 新增错误）
- ~~`ServerMonitor` 页头/卡片/JVM 弹窗 24 处裸 `<button>` 迁 `ReButton`~~（2026-12-14，证据：`rg "<button" ServerMonitor.vue` 归零；`layout="square" + icon + tip`，chip/primary 语义保留）
- ~~monitor 子页普通动作裸按钮收口~~（2026-12-14，证据：`ServerDiagnosis`/`CacheMonitor`/`MonitorCardHost`/`MonitorCardCanvas`/`MonitorCardBoard`/`MonitorCardLibrary`/`CardBody`/`CustomDataCard`/`MonitorCardSettings` 的刷新、设置、移除、重试、去设置、组件目录、收起、复制、保存/取消已迁 `ReButton`；定向 `vue-tsc -p apps/vue-support-template-starter/tsconfig.json --noEmit` 无输出通过；monitor 目录剩余 15 处原生按钮均为页签导航、策略指标/流水线节点、分段选择等结构控件）
- ~~参数配置页脚本缓存面板接入~~（2026-12-14，证据：`src/views/SettingManage.vue` 右栏已接入统计/列表/单条刷新/单条删除/清空；核心真实链路 13/13 验收见 `07-平台能力/远程脚本存储缓存/01-增强落地生产级验收.png`）
- ~~传输加密 UI/功能增强（系统配置/配置管理/用户列表）~~（2026-12-15，证据：系统配置失败态与过期提示、搜索面包屑与定位高亮、字段校验行内错误、敏感三态、传输健康行；浏览器实测徽章同步与过期态、分区搜索 6 条定位、密钥已设置与三态、响应依赖拦截未发请求、配置管理 `CodecType` 两项下拉与布尔开关弹窗取消未落库、用户列表 2 条真实数据与快捷搜索生效条清除恢复、批量删除预检拦截当前账号且无删除请求、模板与导出真实下载且导出随快捷条件收窄、导入弹窗取消未提交、用户列表加载失败提示与统计不可用；报告 `07-平台能力/传输加密与嗅探/前端验收测试报告.md` §十二，截图 32-45；8848 与分页大页单列 §5）
- ~~系统配置搜索键盘导航、真实总数、排序键盘路径与保存条摘要~~（2026-12-16，证据：`searchAllHits/searchTotal/searchTruncated` 按未截断匹配计数 + `↑/↓` 移动（`.search-row.is-active` + `aria-current`）+ `Enter` 定位 + `Esc` 回清空；`swapSettingSort` 抽公共逻辑、拖拽手柄 `↑/↓` 走 `moveSetting`、`.sort-live` 播报、失败回滚原序；`dirtySummary` 显示「将更新：…」并在 `saveAll` 后复拉 codec 回执。浏览器实测：搜「传输」共 6 条、`↓` 落到 `ApiSignOpen`→`CodecType`、`Esc` 退回模块视图；`CodecTraceOpen` 手柄 `↓` 移动后保存失败自动回基线并播报「已恢复原顺序」；脏态底栏「有 1 项未保存；将更新：浏览器挑战」、放弃后回读基线；截图 `48/49/50-*.png`，报告 §十四）
- ~~算法管理筛选维度与预检下一步文案（已实现，筛选未实测）~~（2026-12-16，证据：新增方向/口径/特性/当前算法四项筛选，关键词扩展匹配说明、密钥形状、帧前缀；预检结果与失败补 `codec-precheck__next` 下一步文案并明确「不落库、不切换默认算法」；定向 `vue-tsc` 该文件 0 新增错误；**本环境 18170 未部署 `/v2/codec/capabilities`（404）**，清单为空，页面正确显示「算法清单加载失败 / Request failed with status code 404 / 重新加载」，筛选交互待后端具备该端点后补测，截图 `51-codec-filters-error.png`）

- ~~在线用户 UI/功能增强~~（2026-12-15，证据：后端按 `sys_log_login_type` 拆日聚合（空归 `UNKNOWN`，四件套热补备份 `.bak-onlineenh-20261215-135720`、新哈希 `D3EC0417…5900`）；前端补全 `AuthType` 映射、同账号多类型按会话真实类型分组、柱图/趋势下钻写筛选并高亮、按会话/按账号聚合切换、按近 30 天登录量排序、稀疏条可读摘要、抽屉成功/失败过滤与踢人入口、行内 IP 方形复制钮；隔离构建（临时摘 `@pages/job`，已恢复，入口与 HEAD 一致）重建 dist；浏览器 enhance 15/15 + chart 14/14 + table 14/14 + batch 15/15、`pageErrors=0`，报告 `04-系统/在线用户/在线用户.md`）

- ~~在线用户真实踢人成功路径~~（2026-12-15，证据：`temp/online-stats-accept/probe-kick.mjs` 双上下文——专用账号 `probe_kick_*` 独立上下文真实表单登录后由管理员真点行内「强制下线」→ 确认框 → `DELETE /v2/online/kick/9` 200 → 被踢令牌 `/v2/user/me` 401 → 在线列表移除 → 删除账号并独立回读仅剩 admin/ops；`results-kick.json` 15/15，截图 `28a/28/29/30/31`）

- ~~在线统计门户单测（多类型分组与下钻汇总）~~（2026-12-16，证据：新增 `src/utils/onlineStats.test.ts`，`node --experimental-strip-types` 跑 `==== RESULT 35/35 ====`、EXIT=0——12 种 `AuthType` 映射、未知回落「未返回登录方式」、`wechat-mini`→`WECHAT_MINI`、聚合键 userId 优先、同账号 WEB+GITEE 分组与日聚合取最大值、按类型日汇总（GITEE 3/2/1、缺失类型归零）、行级 `loginType` 优先于会话类型、同名不同 userId 不合并）

- ~~导入成功判定修复（信封 `code:"00000"`）~~（2026-12-17，证据：`UserManage.confirmImport` 原判 `res.code === 200`，平台统一信封是 `code:"00000"+success:true` → 服务端成功却走失败分支，弹窗停在「正在导入，请稍候...」并遮挡整页、列表不刷新；改为 `success===true || code==='00000' || code===200 || status===200`，`vite build` 重建 dist 后实测：导入后弹窗自动关闭、列表自动刷新、toast 显示「导入完成！成功: N 条，失败: M 条 …」；截图 `07-平台能力/传输加密与嗅探/human-accept/prod-8096/130-import-fixed-dialog-closed.png`）

- ~~配置页枚举值写库前校验~~（2026-12-17，后端 `SysSettingServiceImpl.validateEnumSetting` 在 `update/updateBatch` 写库前校验 `CodecType ∈ {keylog,aes}`；实测保存 `des` 返回 `S0503C0000` 且库未写入，toast 直接显示业务文案；截图 `127-codectype-save-blocked.png`。前端侧未做下拉收敛，仍为文本输入）

- ~~登录时间轴抽屉失败态修复~~（2026-12-16，证据：`OnlineUserManage.vue` 抽出 `loadHistory` + `historyError`，失败渲染 `ReErrorState`（「加载登录时间轴失败」+「重新加载」），空态仅在 `!historyError` 时出现；真实路由 abort 探针 `temp/online-stats-accept/probe-fault.mjs` 10/10——中断时不再显示「没有记录」，放开后重试回 365/364 成功/1 失败；在线列表中断时统计区「在线统计加载失败」且无 KPI 0 值，恢复后真实读数，`results-fault.json` 与 `32`~`35-*.png`）

- ~~系统配置「接口强制签名」自锁缺陷定位与环境还原~~（2026-12-16，证据：连接配置把 `ApiSignOpen` 拨到开后自动保存成功，随后后端对 `/v2/setting/list|page|updateBatch` 全部 403「接口已开启强制签名校验，请求缺少签名头」，UI 无法回退；根因两条——前端签名要求 `config.http.sign + signSecret`（本部署未配，见 `packages/config/src/shared.ts` 默认 false/""），后端 `NonceXhrFilter#isApiSignOpen()` 读 `GlobalSettingFactory` 运行态缓存且不豁免 `/v2/setting/**`；已用 194 本机 MySQL `UPDATE sys_setting SET sys_setting_value='false' WHERE sys_setting_id=158` 还原并回读 `ApiSignOpen=false`，其余 codec 行与基线一致；报告 `07-平台能力/传输加密与嗅探/前端验收测试报告.md` §十七。修复建议未实施：二次确认 / 对设置端点豁免 / 前端无密钥时拒绝置 true）

- ~~系统配置四模块逐控件与 `CodecType` 校验缺陷~~（2026-12-16，证据：dist 实例真实登录态——连接配置 17 行清单、**响应体加密依赖门控**只开响应加密点保存被拦且未发请求（「响应体加密依赖请求体加密：请先开启「请求体加密」…」）、放弃更改复原；**三方登录 21 开关 21/21 翻转**且暂存 21 项后放弃全部回原值；用户协议 10 行、5 个长文本弹窗（「使用范围」40 字）取消无脏；邮件服务「发送测试邮件→邮件连接正常」「同步模板→未配置可用的邮件账号…」、短信服务「未配置可用的短信账号…」、两账号下拉空态「无数据」；算法管理 `/v2/codec/capabilities` 仍 404、页面失败态正确。**同轮发现真实缺陷：`CodecType` 输入非法值 `des` 保存返回 200 且已落库，再改回 `keylog` 被 400 `C0400S0000` 拒绝——校验在注册运行态而非写库前，形成死锁**；已用 MySQL 改回 `keylog` 并回读，全组与基线一致。截图 `human-accept/prod-8096/96-109-*.png`；报告 §十六、§十八）

- ~~系统配置页 + 配置管理页 + 用户管理页逐控件扫描与「配置编码 undefined」修复~~（2026-12-16，证据：8096 真实登录态——系统配置 6 模块导航、就绪度「就绪 4/6」、**33 个开关逐点两次全部翻转并回原值 33/33**、**19 个文本输入输入后逐行回读原值 19/19**、3 个数字 ↑/↓ 回原值 3/3、颜色面板开/关、`smtp/sms` 账号下拉空态、`CodecRequestKey` 三态弹窗取消未改、5 个长文本弹窗取消未改、测试邮件/邮件与短信同步模板均为后端真实文案；配置管理检查器、分组搜索 30→1、变更历史抽屉、脚本缓存统计/刷新/删除/清空取消、删除配置取消（DELETE 0 次）、新增弹窗取消。**用户管理（`/manage/user`）**：列表 2 行 + 4 张指标卡真实值、编辑弹窗字段齐全且内置 admin 角色下拉 disabled、`用户画像` 弹窗、`成员档案` 抽屉（含 2FA/密码最后修改/同部门成员）、`重置密码` 弹窗（自动/手动两模式，取消零写入）、更多菜单恰为 详情/编辑/重置密码、快捷搜索横幅 + 导出带 `sysUserName=admin`、部门筛选请求 `sysDeptId=1` 且重置回全量、上/下一页 disabled（共 2 条）、列设置/表格设置/快捷键帮助三浮层、下载模板与导出真实 xlsx、导入弹窗取消、批量删除两步式被「不允许删除当前登录账号」拦截（DELETE 0 次）。**修复：`SettingManage.vue` 变更历史抽屉头 `sysSettingCode` 为空时输出 `undefined` → 回退 `sysSettingName`，复验显示「配置编码：CodecTraceOpen」**。未完成：配置管理「导出本组」（掉线瞬间 ERR_CONNECTION_REFUSED）、分页大页（仅 2 真实账号）、算法管理（`/v2/codec/capabilities` 404）、用户页写提交；报告 `07-平台能力/传输加密与嗅探/前端验收测试报告.md` §十四，截图 `human-accept/prod-8096/54-80-*.png`）

## 5. 任务：进行中

- 脚本缓存状态面板登录态复验（2026-12-14 开始）：参数配置页右栏面板已接入统计/列表/单条刷新/单条删除/清空，待用真实登录态逐项真点并截图。
- 传输加密增强剩余验收（2026-12-15 开始）：8848 登录态待其冷编译稳定后补测（四端探活均 200、配置与入口脚本可达，但登录页整页导航后正文仍为空）；分页大页待真实多页数据补测（当前仅 2 条用户，未造数凑页）；算法管理筛选待 18170 具备 `/v2/codec/capabilities` 后补测；保存后同步回执 toast 待可恢复写入窗口补测

## 6. 任务：未完成

- 立体柱/趋势下钻已接并验收（网页组命中已验），**浏览器多类型下钻未实测**：真实登录日志抽查 200 条全为 `WEB`，SSO 供应商虽启用 `gitee`/`google` 但本机无已授权账号/profile、短信与 SMTP 通道未配置，无法构造第二类真实登录；分组与下钻汇总逻辑已由 `src/utils/onlineStats.test.ts` 35/35 覆盖（同账号多类型、按类型日汇总、行级类型优先），属逻辑级证据不冒充浏览器证据
- 后端新结构已部署并复验（18170 新 PID 健康通过，部门列显示真实部门名）；登录类型已透传（2026-12-15 static 本地签发补 `AuthType` 后在线页图例与表格列均回「网页」），截断与历史不可用提示已接线但未构造超样本/故障注入场景实测（前置：多类型真实登录后复验分组切换与筛选用例）

- 其余系统页（用户/菜单/字典/参数等）的按钮面与全控件浏览器验收待逐页复验（原因：本轮只做了按钮收敛与类型检查，未逐页真点；前置：起 system 壳后逐页断言请求/界面/回读三一致）
- `MenuManage.vue` 批量新增按钮权限表保留 `engine="element"`（原因：行内 `row.menuName/row.auth/row.sort` 三处 v-model 深绑定、删除按行引用找下标；切缺省引擎须先在本页验证行对象同一性与 el-input-number 事件链，未验证前不硬迁）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`src/views/RoleManage.vue`（权限树策略栏）、`src/views/MessageManage.vue`（模板富文本工具栏）、`src/views/monitor/ServerMonitor.vue`（监控大盘，SSE 实时数据）、`src/views/SettingManage.vue`（参数配置 + 右栏脚本缓存状态面板）。
- 当前有效口径：成组命令按钮用原生 `<div role="group">` + 相邻 `-1px` 拼接（`ReButtonGroup` 是单选分段语义，不适配多操作组）；页头图标按钮走 `ReButton layout="square" + tip`；开关统一 `ReSegmented`；输入提示放 suffix；脚本缓存面板只读本机 IndexedDB，写操作必须确认并回读。顶栏头像复制归主题包 `ReUser`，页面包只验收：下拉账户行右侧双标签钮（`复制个人信息`→`已复制个人信息`，1.6 秒回 idle）经 `copyText` 写真实剪贴板，只含昵称/账号/手机/邮箱展示字段，空字段不输出；system 壳须在工具栏条目表声明 `user` 才渲染头像（见应用壳文档）。
- 易踩坑：`el-button-group` 的拼接是 Element 自带两端圆角逻辑，换原生组后必须自补相邻 `-1px`（本轮已给 `perm-toolbar__ops`/`rich-editor__group` 补上）；宿主壳在 8096 与 monitor 8848 共用本页时，`/v2/**` 代理目标不同，别拿一处的 200 冒充另一处；脚本缓存库名以首次实际取脚本时生效的配置为准，后续只能靠 `initScriptCache` 迁移，不能直接改名。`ServerDiagnosis.vue` 全仓零引用（无路由、无本地视图映射），属未挂载页面；其页签外层原为与内层页签同为 `<button>` 的嵌套写法，已改为 `<div role="tablist">` 包页签按钮，浏览器不可达、不得据此标已验收。头像定位取不到先查宿主 `app.yaml` 的 `other.toolbar.items` 是否声明 `user`（未列条目按注册表口径不渲染，与默认 `toolbar.user:true` 无关），不要先归因水合或折叠。登录页验收两坑：① 脚本/node 直连 `POST /v2/user/login` 必回 `403 CSRF校验失败`（double-submit 需浏览器侧 `XSRF-TOKEN` cookie + 同值请求头），要造在线会话就用独立浏览器上下文真实表单登录；② self-hosted 构建产物下 Playwright `mouse.click` 命中登录按钮中心偶发不提交（无请求、无 toast），需回落到元素 `.click()`（仍是真实 click 事件与表单校验）。
- 最近一次大任务结论：2026-12-15 在线用户增强已上线并验收——后端按 `sys_log_login_type` 拆日聚合、前端补全 `AuthType` 映射与同账号多类型分组、柱图/趋势下钻、聚合切换、登录量排序、稀疏条摘要、抽屉过滤与行内 IP 复制；enhance 15/15 + 三段 43/43 全过、`pageErrors=0`（报告 `04-系统/在线用户/在线用户.md`，截图 `16`~`27`）。同日真实踢人成功路径闭环（kick 15/15：专用账号独立上下文登录 → 管理员真点强制下线 → kick 200 → 被踢令牌 401 → 列表移除 → 删除并回读仅余 admin/ops；截图 `28a`~`31`）。另：登录类型透传同日上线（static 本地签发补类型后图例「网页 1 个账号」、登录方式列「网页」）；2026-12-14 脚本缓存面板已接入参数配置页右栏，核心链路 13/13 通过，登录态截图待补；顶栏头像「复制个人信息」8/8 已验（system 壳工具栏须声明 `user` 条目才渲染头像）。
