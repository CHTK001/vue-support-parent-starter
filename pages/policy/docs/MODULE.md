模块：@pages/policy｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/policy｜构建：package.json｜最后更新：2026-12-21

## 1. 模块说明

- 一句话定位：监控「策略任务」页面包 —— 一个页面 = 一个包，承载策略工作区（总览 / 热更新 / 限流 / 访问名单 / 灰度 / 消息头 / 接口管控 / 策略中心 共 8 个分区）、页内组件、组合式函数与数据访问入口。
- 依赖方向：上游 = `@repo/core`、`@repo/ui`、`@repo/utils`、`@repo/theme`（palette 契约）、`@pages/system`（数据访问实现暂寄在 `systemApi.ts`）；下游 = 宿主 `apps/vue-support-monitor-starter`（安装 `policyRoutes`）、`apps/vue-support-system-starter`（用 `systemRoutes` 的 `/monitor/policy` 安装同一实现）。
- 边界：本包只做策略页的视图与交互，业务规则、级联、事务一律在后端 `spring-api-support-common-system-starter`（`/v2/policy/**`、`/v2/policy-center/**`）与 monitor 侧限流/名单执行链；不读其它页面的表、不 import 其它业务页面的持久层。
- 装配入口：`src/index.ts`（导出 `policyRoutes`、`policyApi`、`policyTypes`，并副作用注册菜单视图映射）、`src/routes/index.ts`（`/monitor/policy` 单条路由，`name: MonitorPolicy`）。
- 与相邻模块的协作契约：远程菜单 component 兼容两种历史口径（`views/system/monitor/policy/index.vue` 与 `views/policy/index.vue`）都由本包登记，指向同一实现；数据访问类型/函数当前从 `@pages/system` 再导出，后续整体搬迁时只改 `src/api/*` 两个文件的来源。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 页面骨架与 8 分区切换（`.policy-nav__item` ↔ 组件） | 支持 | 生产级浏览器 33/33（`temp/policy-accept/accept-full.mjs`，截图 `D:\ch\验收报告\04-系统\策略中心\21-27`） |
| 总览：统计节点、刷新统计、流水线节点跳转、三张口径卡管理按钮 | 支持 | 同上（`overviewRefreshRequests` / `overviewNode01-03` / `overviewManageRuleToRatelimit`） |
| 访问名单：IP / 账号子表加载、新增弹窗（分段控件、取消零保存） | 支持 | 同上（`tabBlackWhiteRendered` / `blackWhiteAccountTabLoads`）+ `accept-write.mjs` |
| 消息头拦截：列表、重载规则、新增弹窗（预设填充、开关） | 支持 | 同上（`headerRefreshRequests` / `headerPresetFilled`） |
| 四个收敛页签（热更新 / 限流 / 灰度 / 接口管控）深链到策略中心模块 | 支持 | 同上（`convergeDeepLink_*` 四条） |
| 策略中心：模块下拉、键编辑、保存回执、快照、回滚、导入导出、删除、台账、审计、回放 | 支持 | 生产级浏览器 31/31（`temp/policy-accept/accept.mjs`，`results.json`+截图 01-20） |
| 策略中心热重载（开关/查询区间等） | 支持 | 连续请求探针 13/13（`temp/policy-accept/hotreload-api*.log`） |
| 日志管理（第 9 分区）：各实现经 `policyEvents` 推事件，页内订阅展示，来源过滤 / 暂停 / 继续 / 清空 / 刷新命中 | 支持 | 事件接线：访问名单、消息头、模块配置、`usePolicyHit` 命中增量；探针 `accept-log.mjs`（11 项）与 `accept.mjs` 的 7 条 `log*` 断言 |
| 策略中心：模块**左菜单**（组件化，替代下拉）、配置键中文标签（i18n → `configLabels.ts` → 原键）、表单行**无删除按钮**、台账/审计键名中文 + 机器键副标 | 支持 | 2026-12-21 反馈改造：`PolicyCenterTab.vue`（`pcenter__rail` / `labelOf` / `moduleNameOf` / 移除 `handleDeleteKey` / 台账审计插槽 `#col-<prop>`）、`configLabels.ts`、zh/en `policy.pcenter.labels`；定向 vue-tsc 0 新增；浏览器复核 11/11 + 生产级 14/14（截图 `2026-12-21-01~05` 与 `2026-12-21-prod-01~04`，探针 `temp/policy-accept/accept-20261221.mjs` 与 `accept-prod-20261221.mjs`） |
| 外部分区集成点：`registerPolicySection({name,label,caption,icon,component})` / `getPolicySections()` 追加左侧菜单与内容组件 | 支持 | `pages/policy/src/sections.ts`；`PolicyTask.vue` mainTabs 展开外部分区并 `<component :is>` 渲染（默认空数组零行为变化）；vue-tsc 通过 |
| 页面最外层容器与 hero 不再自加外边距（外间距全靠 koi `.main-content` 与布局 gap） | 支持 | `PolicyTask.vue` `.policy-console/.policy-hero { padding: 0 }`（窄屏同步）；已写入全局规则的 2026-12-21 口径 |
| IP 规则新增/删除（取消零请求、确认 DELETE 200、行消失）、账号空值拦截 | 未实测（本轮收尾） | `temp/policy-accept/accept-write.mjs` 已就绪；194:18170 内存抖动导致登录 502，待后端恢复复跑 |

## 3. SPI 支持矩阵

本模块无 SPI 提供与消费（`rg 'ServiceProvider|@Spi' pages/policy` 命中 0）；页面只经 `@repo/ui` 组件与 HTTP 契约与后端交互。

## 4. 任务：已完成

- ~~从 `pages/system` 抽出策略页面，独立成 `@pages/policy` 包（views / 页内组件 / 组合式 / 数据入口 / 路由）~~（2026-12-17，证据：`pages/policy/src/**` 落盘；`vite build --outDir dist-accept` EXIT=0）
- ~~宿主改为安装本包：monitor 路由表 `...policyRoutes`、system 路由组件改指 `@pages/policy/src/views/PolicyTask.vue`、菜单视图映射移入包内~~（2026-12-17，证据：`apps/vue-support-monitor-starter/src/router/index.ts`、`pages/system/src/routes/index.ts`、`pages/policy/src/index.ts`）
- ~~修掉「本包深导入 `@pages/system` 内部文件」导致的宿主构建失败~~（2026-12-17，证据：`policyApi.ts`/`policyTypes.ts` 曾写 `@pages/system/src/api/*`，经包 `exports` 的 `./*` 映射解析成 `pages/system/src/src/api/*`（`UNRESOLVED_IMPORT`）→ system 壳整站构建失败、签到/打卡页面随之打不开；改为包导出映射路径 `@pages/system/api/systemApi`、`@pages/system/api/types`；`HitDialog` 的 `ReEChart` 改为包内副本 `views/policy/components/ReEChart.vue`。复验：`npx vite build`（system 壳）`built in 7m45s` 成功，四页真实挂载）
- ~~字段说明图标被撑满面板（第 3 张截图的巨大「i」）~~（2026-12-18，证据：裸 `<InfoFilled>` 无 `el-icon` 包装、SVG 无宽高约束 → 在 flex 行里按容器撑满；改为 `<el-icon :size="14" class="pcenter__hint-icon">` + CSS `width/height:14px; flex:0 0 auto`；探针新增 `hintIconSized` 断言，实测 `14x14`，`accept.mjs` 32/32）
- ~~左侧导航背景/选中态改用 koi 令牌，页签标签改成功能名~~（2026-12-18，用户要求：① 背景色取 koi 变量；② 不再笼统叫「策略」。证据：`--policy-nav-bg: var(--bg-fill)`、`--policy-nav-on-bg: var(--brand-500)`、`--policy-nav-on-fg: var(--text-inverse)`、`--policy-surface/--policy-line → var(--bg-container)/var(--border-subtle)`；zh/en 的 `workspace`「功能分区」、`overview`「总览」、`center`「模块配置」与 converge 文案/goto 同步改名，探针改为按 aria 关键字匹配）
- ~~左侧与右侧同色 + 新增「日志管理」第 9 分区，数据由各实现推事件~~（2026-12-18，用户要求：① 背景与右侧一致；② 左侧不够；③ 要日志管理、数据由各实现 event 推送。证据：`--policy-nav-bg → var(--bg-container)`；`PolicyLogTab.vue` + `views/policy/log/policyEvents.ts`（`emitPolicyLog`/`onPolicyLog`，环形 300 条），接线访问名单/消息头/模块配置/`usePolicyHit`；探针 `accept-log.mjs` 与 `accept.mjs` 的 `log*` 断言）
- ~~策略中心五项 UI 反馈改造（hero/控制台外边距归零、移除行内删除按钮、配置键中文化、模块下拉改左侧菜单并组件化、外部分区注册集成点）~~（2026-12-21，证据：`PolicyTask.vue` `.policy-console/.policy-hero padding:0`；`PolicyCenterTab.vue` 新增 `pcenter__rail` + `labelOf` + 移除 `handleDeleteKey`/`ReSelect`；新增 `configLabels.ts`/`sections.ts`；zh/en `policy.pcenter.labels` 补 40 条；定向 vue-tsc 触碰文件 0 新增错误、编码 BOM=0/FFFD=0/STRICT_UTF8=True；浏览器复核 11/11（真实登录 8848+8082，截图 `2026-12-21-01~05`，探针 `temp/policy-accept/accept-20261221.mjs`；台账/审计键名插槽按 ReTable 契约修正为 `#col-<prop>` 后中文双标 106 行生效）；**生产级验收 14/14**（`vite build` EXIT=0 → dist＋静态伺服＋/v2 反代 8082 真实登录，探针 `temp/policy-accept/accept-prod-20261221.mjs`，截图 `2026-12-21-prod-01~04`；生产验收另修复：`ScSoftwareManager.vue` 的 `@pages/release/utils/processTasks` 构建解析（改显式 `/src` 形态）、6 个配置键中文化漏项 `globalEnabled/globalQps/globalBurst/globalDimension/model/threshold` 补进 zh/en labels＋`configLabels.ts`））

## 5. 任务：进行中

- 迁移后浏览器逐控件复验（`accept-full.mjs` 33 项 + `accept.mjs` 31 项 + `accept-write.mjs` 写路径）：194 `18170` 已可启动（`schtasks` 禁用时用 WMI `Win32_Process.Create` 跑 `D:\apps\system\start.cmd`），但内存压力下仍会 1–2 小时内静默退出，复验前先确认 `/v2/setting/default` 200。
- 策略模块提升到主导航左侧（2026-12-22 进行中）：移除「模块配置」主页签，把 `/v2/policy-center/modules` 返回的模块项直接平铺到策略控制台左侧主菜单；点击模块直接进入该模块表单、保存操作、台账与审计区域。

## 6. 任务：未完成

- 把 `/v2/policy/**` 与 `/v2/policy-center/**` 的请求实现与类型从 `@pages/system/api/*` 整体搬进本包 `src/api`，去掉对 `@pages/system` 的再导出（当前是再导出，只有一份实现，不构成重复实现）。**注意**：跨包引用必须走包 `exports` 映射的形态（`@pages/system/api/...`），写 `@pages/system/src/...` 会被解析成 `src/src/...` 并让宿主构建失败。
- `HitDialog` 的图表壳已改为包内副本 `views/policy/components/ReEChart.vue`（不再跨包深导入）；长期若要彻底共享，应由 `@repo/ui` 提供等价图表容器，当前不改。

## 7. 上下文说明（大任务后必更新）

- 2026-12-17 结构定版：策略任务不再是 system/monitor 视图目录下的子模块，而是独立页面包；宿主只 `...policyRoutes` 或在自己的路由表里指向本包组件。
- 迁移时保持文件层级深度不变之外的部分已按新层级改写导入：页内相对导入从 `../../../../api/systemApi` 收敛为 `../../../api/policyApi`（本包再导出），页面自身为 `../api/policyApi`。
- 别名口径：`turbo/vite/createVite.ts` 的 `REPO_ALIAS` 把 `@pages/policy` 指向包根 `pages/policy`（因此 `@pages/policy/src/...` 深路径可用）；`tsconfig.json` 的 paths 为 `@pages/policy` → `pages/policy/src`、`@pages/policy/*` → `pages/policy/*`。**不要把 `@pages/policy` 指向 `pages/policy/src` 再写 `@pages/policy/src/...`**，会拼成 `src/src`（本轮构建失败的真实原因）。
- 验收资产：`temp/policy-accept/{accept.mjs,accept-full.mjs,accept-write.mjs,serve-real.mjs,run-seg.ps1,run-until-up.ps1,cleanup-all.mjs}`；报告 `D:\ch\验收报告\04-系统\策略中心\策略中心.md`。
- 2026-12-18 视觉口径：左侧导航（`.policy-nav`）只认 koi 令牌——底色 `--bg-fill`、选中 `--brand-500` + `--text-inverse`、分隔线 `--border-subtle`、卡片底 `--bg-container`；页签标签是**功能名**（总览 / 热更新配置 / 限流策略 / 访问名单 / 灰度配置 / 消息头拦截 / 接口管控 / 模块配置），不再用「策略总览 / 策略中心」这类笼统说法（converge 文案与 goto 按钮同步改名）。
- **裸 EP 图标必须包 `el-icon` 或显式定尺寸**：`<InfoFilled />` 直接放进 flex 行时 SVG 没有宽高约束，会按容器撑满（本轮整块配置面板被一个「i」占满）；本包已把该点固化为探针断言 `hintIconSized`（boundingBox ≤ 20px），改图标时先跑它。
- **日志总线的两条硬口径（2026-12-18）**：① 事件必须**留历史**（`getPolicyLogHistory()`，环形 300 条），否则「在消息头点重载 → 切到日志管理」必然看不到（订阅发生在事件之后，实测 `logEventFromAction rows=0`）；② 命中汇总**不得阻塞首屏**（`seeded` 一进入就置 true，`mergeHitSnapshot()` 异步补），否则后端慢时列表一直显示「正在读取命中汇总」。`PolicyLogTab` 已按此实现；探针 `accept-log.mjs`（11 项）与 `accept.mjs` 的 7 条 `log*` 断言覆盖。
- **2026-12-21 策略中心 UI 口径**：① 模块选择是左侧菜单 `.pcenter__rail-item`（每个模块一个菜单项 + 单模块健康角标：需重启 / 未生效），**不再有模块下拉**（`ReSelect` 已移除）；② 配置键显示中文 `labelOf(key)` = 先 i18n `policy.pcenter.labels.<key>`、再 `POLICY_CONFIG_LABELS`、最后原键兜底，路径/表单/台账/审计全走它；台账/审计键列中文为主 + 机器键小号副标（`.pcenter__key-cell`），模块列显示 `displayName`；③ 表单行**没有删除按钮**——`handleDeleteKey` 与前端 `deletePolicyCenterKey` 引用已删（后端能力保留，UI 不再暴露行内删除）；④ `.policy-console` / `.policy-hero` `padding: 0`，外间距全靠 koi `.main-content` 的 `8px` 与布局层 gap（全局规则 2026-12-21 条目）；⑤ 其它模块可经 `registerPolicySection({ name, label, caption, icon, component })` 追加策略控制台分区（mainTabs 展开 + `<component :is>` 渲染），默认零行为变化。
