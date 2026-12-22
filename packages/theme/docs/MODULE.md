模块：@repo/theme｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/packages/theme｜构建：package.json｜最后更新：2026-12-22

## 1. 模块说明

- 一句话定位：为 Vue 应用提供 koi 主题框架、布局、主题令牌和互斥皮肤的前端包。
- 依赖方向：消费 `@repo/config`、`@repo/core`、`@repo/languages`、`@repo/pinia`、`@repo/ui` 与 `@repo/utils`；应用通过 `@repo/theme` 装配 koi 框架。
- 边界：负责主题布局、主题模式/皮肤切换、主题样式与装饰；不承载业务页面和后端业务规则（见 `规则.md` R1/R2）。
- 装配入口：包入口 ./src/index.ts；exports：.、./koi、./koi/*.ts、./koi/*、./styles/tokens.css、./*、./*.ts、./composables/*
- 协作契约：提供 SPI：无；消费 SPI：无（ServiceProvider.of 命中 0 处）
- 协作契约（与相邻模块）：主题状态由 `@repo/pinia` 提供，文案由 `@repo/languages` 提供，Re* 控件由 `@repo/ui` 提供；皮肤颜色令牌统一落在 `src/styles/tokens.css`。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/error/403.vue | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/error/403.vue |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/error/404.vue | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/error/404.vue |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/error/500.vue | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/error/500.vue |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/error/KoiErrorPage.vue | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/error/KoiErrorPage.vue |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/components/HomeModulePieChart.vue | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/components/HomeModulePieChart.vue |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/components/HomeProjectAbout.vue | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/components/HomeProjectAbout.vue |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/components/HomeStatCards.vue | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/components/HomeStatCards.vue |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/components/HomeTradeLineChart.vue | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/components/HomeTradeLineChart.vue |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/components/HomeUserBarChart.vue | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/components/HomeUserBarChart.vue |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/components/HomeVisitLineChart.vue | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/components/HomeVisitLineChart.vue |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/CustomLayoutEditor.vue | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/CustomLayoutEditor.vue |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/gridCompat.ts | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/gridCompat.ts |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/gridLayout.ts | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/gridLayout.ts |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/HomeGridView.vue | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/HomeGridView.vue |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/HomeLayoutToolbar.vue | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/HomeLayoutToolbar.vue |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/HomePreview.vue | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/HomePreview.vue |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/HomeWelcome.vue | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/HomeWelcome.vue |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/index.vue | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/index.vue |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/registry.ts | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/registry.ts |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/types.ts | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/types.ts |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/useFillRowHeight.ts | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/useFillRowHeight.ts |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/useHomeLayout.ts | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/useHomeLayout.ts |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/useWidgetLoader.ts | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/useWidgetLoader.ts |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/useWidgetRefresh.ts | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/useWidgetRefresh.ts |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/WidgetLibrary.vue | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/WidgetLibrary.vue |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/WidgetRenderer.vue | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/WidgetRenderer.vue |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/widgets.ts | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/widgets.ts |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/widgets/alarm.worker.ts | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/widgets/alarm.worker.ts |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/widgets/AlarmWidget.vue | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/widgets/AlarmWidget.vue |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/widgets/BookmarkWidget.vue | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/widgets/BookmarkWidget.vue |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/widgets/calendar/CalendarHolidayDialog.vue | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/widgets/calendar/CalendarHolidayDialog.vue |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/widgets/calendar/dateKey.ts | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/widgets/calendar/dateKey.ts |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/widgets/calendar/dayInfo.ts | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/widgets/calendar/dayInfo.ts |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/widgets/calendar/festivals.ts | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/widgets/calendar/festivals.ts |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/widgets/calendar/index.ts | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/widgets/calendar/index.ts |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/widgets/calendar/lunar.ts | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/widgets/calendar/lunar.ts |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/widgets/calendar/remoteHolidays.ts | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/widgets/calendar/remoteHolidays.ts |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/widgets/calendar/solarTerms.ts | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/widgets/calendar/solarTerms.ts |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/widgets/calendar/statutory.ts | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/widgets/calendar/statutory.ts |
| 页面/视图 vue-support-parent-starter/packages/theme/src/themes/koi/views/home/widgets/calendarCategories.ts | 支持 | vue-support-parent-starter/packages/theme/src/themes/koi/views/home/widgets/calendarCategories.ts |
| 其余页面/视图（共 87 个） | 支持 | 扫描计数页面文件 87 个 |
| 主题皮肤注册与互斥切换 | 支持 | `src/useTheme.ts` 的 `THEME_SKINS`、`normalizeThemeSkin` 与 `applyTheme` |
| 春节大红皮肤与装饰 | 支持 | `src/styles/skins/spring-festival/index.scss`、`SeasonDeco/index.vue`；春节装饰最小壳 11/11 |
| Pixel MC 像素皮肤 | 支持 | `src/styles/skins/pixel/index.scss` 与 Pixel 隔离视觉报告 10/10 |
| Pixel 在完整 Koi 宿主中的登录态全控件验收 | 未实测 | 当前只有独立样式壳证据；见 `07-平台能力/主题皮肤像素/主题皮肤像素.md` |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | @repo/theme | 不支持 | 扫描依据：前端包源码 215 个文件内 @Spi/ServiceProvider 命中 0 处、无 META-INF/extensions 索引；本模块无 SPI 提供与消费 |

## 4. 任务：已完成

- ~~提供调度中心共享视觉基线~~（2026-12-19，证据：新增 `src/styles/scheduler.css`，统一 `.sched-center` 页头、胶囊 CTA、统计带、卡片、输入控件、表格与标签；`@pages/job` 与 `@pages/task` 均显式消费，避免独立宿主下样式缺失）

- ~~功能矩阵与 SPI 矩阵扫描填充~~（2026-12-14，证据：源码扫描 SPI 索引/@Spi/端点/依赖，汇总 temp/module-fill-report.txt；gen-module-docs -Verify）
- ~~新增主题皮肤体系 + 春节皮肤（A 雅致克制方向）~~（2026-12-14，证据：定向 vue-tsc 触碰文件零新增错误、编码 `BOM=0/NOT_UTF8=0/FFFD=0`、新构建浏览器三态真点 21/21 PASS（默认 4/4、春节明亮 9/9、春节黑暗 5/5、明暗回切+还原 2/2，主按钮工作台无样本记跳过），报告 `07-平台能力/主题皮肤春节/主题皮肤春节.md`，截图 `shots/01-04`）
- ~~扩展春节皮肤覆盖面：整页签换装、顶部头像金环、主按钮三态~~（2026-12-14，证据：新构建浏览器三态复验 31/31 PASS（默认 7/7、春节明亮 17/17 含头像金环与整签红边、春节黑暗 5/5、明暗回切+还原 2/2，关闭钮/主按钮工作台无样本记跳过），皮肤本体已收敛通用框架层 `src/styles/skins/spring-festival.scss`，报告同上，截图 `shots/01-04` 已覆盖）
- ~~顶部个人入口与个人中心扩展页签渲染~~（2026-12-14，证据：Header / LayoutHorizontal / LayoutOptimum 均透传 `user-menu-extra` 槽位且无槽位时不造空模板；ReUser 登录态渲染「快捷入口」段；mine 页按 `?tab=` 激活扩展页签并缓存懒加载组件；定向 vue-tsc `TARGET_HITS=0`、10 文件编码 `BOM=0/NOT_UTF8=0/FFFD=0`；登录态真点复验部分单列 §6，其中账户菜单打开与下拉内「快捷入口」段渲染已在 system 壳登录态实测（头像复制 8/8 截图可见该段），经快捷入口进签到/打卡页签仍单列 §6）
- ~~顶部个人入口与个人中心扩展增强渲染~~（2026-12-15，证据：ReUser 按权限谓词过滤快捷项、角标函数/ref 求值与语义色、tooltip 与方向键漫游/Esc 焦点回收；mine 页权限过滤、懒加载骨架/失败一次重试、页签切换同步 `?tab=`、dev 调试面板；定向 vue-tsc `TARGET_HITS=0`；登录态经快捷入口进签到/打卡页签的完整真点仍单列 §6）
- ~~个人扩展渲染两处真实缺陷修复~~（2026-12-17，证据：懒加载占位由 `template` 字符串改为 `defineComponent` + `h()` 渲染函数（Vite 运行时构建不支持 template 选项，原写法运行即报错）；键盘漫游由快捷段移到 `.user-menu` 根，账户行/操作行方向键生效；提交 `61fb6f7f8`；定向 vue-tsc 触碰文件 `TARGET_HITS=0`、编码 `BOM=0/NOT_UTF8=0/FFFD=0`）
- ~~个人扩展真实浏览器验收（system 壳，13/13 断言）~~（2026-12-17，证据：8096 system 壳真实登录后逐项真点 13/13 PASS——登录落地 `#/home`、账户菜单渲染「快捷入口」段、快捷项含「每日签到/上下班打卡」、打开菜单焦点落首行、ArrowDown 移动焦点、Esc 收起且焦点回头像、快捷入口跳 `tab=signin` 且签到页签激活、签到扩展页签内容真实渲染、切回内置页签清 `tab`、深链 `?tab=signin` 刷新定位、打卡入口存在并跳 `tab=attendance` 激活；报告 `07-平台能力/个人中心扩展注册与顶栏个人入口/个人中心扩展注册与顶栏个人入口.md`（含 4 张断言截图与 `results.json`）。**浏览器归属**：Obscura 0.2.9 下 `blob:` 与 `/system/api/v2/user/login` 均 `net::ERR_FAILED`（wasm 胶水沙箱限制，AGENTS §18 已记），按定版回退 **Playwright 自带完整 Chromium（`channel:'chromium'`，非 headless-shell、非 Chrome for Testing）+ 常规 Chrome UA 覆盖**并留存判据，13/13 由该合规浏览器跑出。**前置**：194 重启后仅 8082 未监听，按 `schtasks /Run /TN MonitorBackend` 拉起，一轮内 `LISTENING` + 业务口 200）
- ~~头像下拉「复制个人信息」~~（2026-12-14，证据：报告 `04-系统/在线用户/在线用户.md` avatar-copy 段 8/8（真实登录→头像环→下拉→真实点击→真实剪贴板读回→键盘聚焦环 `solid/2px`→应用主题链切暗色，`results-avatar-copy.json` + `20/21/22-*.png`）；实现落 `ReUser.vue` 双标签钮经 `copyText`，只含昵称/账号/手机/邮箱展示字段；同轮补 system 壳 `app.yaml` 工具栏 `user` 条目，否则头像按注册表口径不渲染，构建产物已复验 `key: user` 与复制文案同在）
- ~~顶栏层级压过全屏遮罩（ReLoading）~~（2026-12-17，证据：`.koi-loading-box`（fixed+z=2000）被 `route-viewport`（isolation）困住，顶栏 `.header-left`(1)/`.header-right`(10) 在根上下文压住遮罩；`koi/styles/index.scss` 的抬升规则扩为同时命中 `.el-overlay` 与 `.koi-loading-box`。真实构建产物（`apps/vue-support-system-starter/dist`，16:49 构建）在 8096 上 A/B：`route-viewport` z=11 时头像/标签/折叠按钮的 `elementFromPoint` 全部命中 `koi-loading-box`；临时关闭该规则后分别命中 `el-image__inner` / `koi-codec-badge__text`。截图 `temp/zindex-shot/live-after-fixed.png`、`live-before-bug.png` 与对应 `*-header.png`，探针 `temp/zindex-shot/live-probe.cjs`）
- ~~头像框注册对构建内联资源误杀~~（2026-12-17，证据：8848 构建产物控制台报 `[avatar-frames] system:mc:mc-creeper 必须提供可信图片与静帧 URL`，根因是生产构建把体积小的 APNG/PNG 内联成 `data:image/...`，而注册器对 `data:` 一律拒绝导致整包抛错、MC 四款头像框在生产全丢；修法 `avatarFrameRegistry.ts` 新增 `isUntrustedUrl()` 放行 `data:image/*`、仍拒 `javascript:`/`vbscript:`/`blob:` 与非图片 `data:`；`tsc --noEmit` EXIT=0）
- ~~顶栏大屏入口与弹出层生产级浏览器验收~~（2026-12-15，证据：稳定 `dist` preview（入口 `main-RtGYh38F.js` 与磁盘一致）+ 8082=200 下 `accept-final.mjs` 全量 `41/41 ALL_PASS`，`results-full.json` + 15 张断言截图（`01-after-login` … `15-perm-low`）；入口仅当部署开关开启且当前用户授权菜单命中监控管理路径时显示，弹层内复用 `@pages/bigscreen` 的 `BigScreenGallery`，不调 `window.open`、不跳页，报告 `02-监控/顶栏大屏入口权限与弹层验收/顶栏大屏入口权限与弹层验收.md`）
- ~~顶栏 codec 徽章同步态展示~~（2026-12-15，证据：`ReCodecBadge.vue` 未同步占位、过期后缀、tooltip 同步状态/最后同步/错误；浏览器实测已同步态、拦截构造的过期警告态与恢复已同步，报告 `07-平台能力/传输加密与嗅探/前端验收测试报告.md` §十二，截图 `32-home-badge-synced.png`、`45-badge-stale.png`；后端真实故障对照单列 §5）
- ~~顶栏大屏入口 UI/功能增强（弹层标题 i18n + 展厅令牌化 + iframe 沙箱）~~（2026-12-16，证据：弹层标题/加载/未注册/失败/重试文案改走新增 `header.bigscreenTitle|bigscreenLoading|bigscreenUnavailable|bigscreenLoadFailed|bigscreenRetry`（中英文同步），原始异常只留控制台；`tokens.css` 明暗两套新增 `--screen-*` 令牌供 `@pages/bigscreen` 消费；浏览器 32/32 ALL_PASS，报告 `02-监控/顶栏大屏入口权限与弹层验收/顶栏大屏入口权限与弹层验收.md` §9）
- ~~顶栏大屏入口人眼级全控件交付验收~~（2026-12-16，证据：逐控件真点 **46/46 ALL_PASS**——入口 `aria-label/haspopup/expanded/36×36`/tooltip、点击打开且不新开窗口不跳页、弹层标题、壳最大化/恢复、画廊动态屏数与说明、全屏进入+退出、重新装载、9 张目录卡逐张切换、键盘四向、iframe 内可点元素、遮罩不关、ESC/关闭按钮/Space、错误态重试、慢网骨架出现与消失、菜单树去监控路径后入口消失、**打开中吊销权限弹层自动关闭**、窄屏无条目、无 pageerror；截图 44 张 + `results-full-controls.json`，报告同 §10；浏览器为 Playwright 自带 Chromium，8848 复用/自起 preview 均校验 `distMain===served`）
- ~~顶栏 codec 徽章诊断浮层（重新同步 / 去系统配置）与真实故障对照~~（2026-12-16，证据：`el-tooltip` 改 `el-popover`（`trigger="click"` + `aria-expanded`），浮层提供「重新同步」（`refreshHttpCodecSetting`）与「去系统配置」（`router.push('/system/config')` 失败回退 hash）；**坑：`trigger="click"` 与手动 `@click` 翻转叠加会导致点了不显示，必须二选一**。浏览器实测：浮层文本含同步态/最后同步/五态、两个按钮可点，点「重新同步」后最后同步时间 20:38:10→20:38:46，截图 `46-badge-popover.png`、`47-badge-resync.png`；后端真实不可达时徽章显示「传输加密未同步」+「同步失败 timeout of 5000ms exceeded」（自然复现，报告 §十四）
- ~~顶栏条目安装期注册表~~（2026-12-16，证据：新增 `headerItemRegistry.ts`（`registerHeaderItem` 按 key 去重、后注册覆盖先注册），`headerItems.ts` 新增 `resolveHeaderItem`（内置/扩展优先、其次动态注册条目），`ReToolbar` 改用统一解析并把注册条目纳入 `autoEnabledExtraItems`（未配 items 的应用装上即出现；配了 items 的应用仍须显式列出）；`signin` 加入 `HEADER_FLAG_KEYS` 使其受 `other.toolbar.signin` 布尔与用户偏好双层门控。签到模块在 install 期注册 `key=signin` 条目，浏览器实测 9/9（显隐/签到/setting 关断），报告 `04-系统/签到与打卡/签到与打卡.md` 顶栏段）
- ~~悬浮坞「放大」形态与全控件生产级验收~~（2026-12-16/17，证据：`dockMode` 新增第 4 档 `macos`（指针邻近放大 `1+0.42×(1−d/116)²`、离开复位、激活项名称 + 运行点）；P0「坞条超宽不可滚」修复（`max-width:100vw-32px` + 磁贴区横向/纵向滚动）；P2 四项（折叠按钮/把手 i18n、把手 `aria-expanded`、切形态清理放大变量、放大只写命中半径内元素）；P1 两项（`role=toolbar` + roving tabindex + ←/→/Home/End 漫游 + 焦点放大、按下反馈含激活态 `is-active:active` 同权重覆盖）。登录后真实浏览器 **46/46 PASS**（主流程 36：四档形态、放大 1.42/1.112/1、四向停靠、22 磁贴逐个点开弹层与 Esc、二级卡片真实跳转、配置面板 8 控件、折叠/把手/peek、aria、0 pageerror；尾段 10：键盘 4、按下 1、暗色 2、窄屏 3），主流程 17 张截图在 `06-设计系统与组件/悬浮坞导航生产级验收/`；探针 `temp/dock-accept/probe-dock-prod.mjs` + `probe-dock-tail.mjs`）

- ~~主题配置空状态样式选单去除 modern（同步清洗持久化允许值）~~（2026-12-21，证据：`ReSettingEmptyState.vue` LAYOUTS 仅 el / plot、预览对非 plot 值回落 el；`ThemeConfig/index.vue` 允许值收敛为 `["el", "plot"]`；BOM=0/U+FFFD=0）
- ~~主题皮肤拆分：春节与像素同级互斥~~（2026-12-21，证据：`THEME_SKINS` 注册 `spring-festival`/`pixel`，Pixel 独立目录与本地 Fusion Pixel/OFL-1.1 资源，`SeasonDeco` 仅春节挂载，密度类仅春节生效；Sass `EXIT=0`；Pixel 最小壳亮/暗两态 **10/10 PASS**，截图与结果在 `07-平台能力/主题皮肤像素/`；源码/文档编码 `BOM=0/STRICT UTF-8/FFFD=0`）

- ~~Koi Logo / 登录页 / LayoutMobile 兜底 Logo 指向官方 guada Logo~~（2026-12-22，证据：`layouts/components/Logo/index.vue`、`views/login/useLoginBrand.ts`、`views/login/styles/default.vue`、`views/login/components/ReLoginForm.vue`、`layouts/LayoutMobile/index.vue` 改引 `@repo/assets/images/logo/guada-logo.png`；monitor dist-argus19 侧栏与登录页命中 `/images/guada_logo.png` 800×800，`shell-verify2.mjs` 7/7）

- ~~Logo 改为无边框无背景的独立图标（壳层/登录页全口径去容器装饰）~~（2026-12-22，证据：`layouts/components/Logo/index.vue` 改 `fit="contain"` 并去掉容器 `rounded-full` 裁切；`views/login/styles/default.vue` `.brand-logo-wrap` 去背景/阴影/内边距/圆角；`views/login/components/ReLoginForm.vue` `.login-logo-wrap--mobile` 去白底/边框/阴影；`LoginIdentity.vue` 与 `LayoutMobile/index.vue` 去圆角；`temp/argus-accept/top-cols-verify.mjs` 登录页断言 `login-logo-no-frame`（bg `rgba(0,0,0,0)`、shadow none、border 0、padding 0）与 `login-logo-image-loaded`（自然尺寸 800×800）PASS，截图 `V19-登录页官方logo.png` 归档 `D:\ch\验收报告\02-监控\主机画像Argus复刻\`）

## 5. 任务：进行中

- 顶部 UI 异常整改（2026-12-22 开始）：公共 Header 工具条用正常 flex 排布预留空间并垂直居中；面包屑末尾分隔符隐藏规则移到正确的父级，容器溢出裁切；保留当前官方 guada 图片兜底与宿主配置。证据：`node temp/argus-static-check.mjs` 中 Header/ReBreadCrumb 的 script/template/Sass 全通过（EXIT=0），编码 `BOM=0/NOT_UTF8=0/REPLACEMENT_CHAR=0`。下一步：真实浏览器复核长面包屑、工具栏展开/收起和明暗两态；本轮不启动/探测前后端，未声明页面验收通过。
- 春节皮肤增强 P0+P1（2026-12-16 开始）：装饰层定位改挂 `.route-viewport`（Main scoped 已 `position:relative`）+ `.season-deco{absolute;inset:0}`，删历史 `fixed + left:220px`（曾挂 `.main-wrapper`，实测会盖住页签栏：`deco.y=56` vs 内容区 `y=99`）、顶栏变量去重、`THEME_SKINS` 升为真单一来源（`ThemeSkinValue`/`THEME_SKIN_VALUES`/面板 `themeSkinTabs` 均由注册表派生）、装饰密度扩三档（full/standard/minimal，`standard` 仅收飘雪）、业务面换装（EP 表头暖纸+下沿金线+当前行左竖条+分页红底金环+弹窗/抽屉标题金线+`::selection`+`--el-link-*`；**并补 vxe**：`html.skin-spring-festival[data-vxe-ui-theme="light|dark"]` 覆盖 `--vxe-ui-table-*`，否则 vxe 默认 `#f8f8f9` 压住，业务页全是 vxe 表）。已过：sass 编译 EXIT=0；CSS 契约探针 `temp/skin-accept/p0p1-css-probe.mjs` **14/14**（含 vxe 变量与「历史 fixed 写法已移除」）；静态顶栏/标签探针 `headertag-probe.mjs` **11/11**（两者均已改用 Obscura 运行：`CDP_URL=http://127.0.0.1:9222`，`headertag` 需 `PROBE_DIST=temp/dist-skin-monitor`；Obscura 读不到 `box-shadow`/`transition*`/`::selection` 计算值且无 View Transition，已按「规则文本兜底 + 该项只在 Chromium 断言」处理，连外部实例后必须 `process.exit()`）；运行时 `p0p1-probe.mjs` 首轮 **13/15**（密度三档/absolute/未压侧栏/还原全过），两个 FAIL 已定性为真缺陷并修复（装饰层挂载点、vxe 变量），修复后的运行时复验（装饰层父级/矩形、vxe 表格实色）仍待 8848 稳定窗口；定向 vue-tsc 触碰 6 文件 **0 错误**；2026-12-17 复查：194 处于他方发版维护窗口（`MAINTENANCE_MODE` + 新进程 31160 启动中），本机到 8082 TCP 不可达，运行时两条断言（装饰层父级/矩形、vxe 表格实色）继续挂起，不重启、不 `schtasks /run`。

- 春节皮肤三项未测补齐：面板真点（齿轮→外观→春节）、带 primary 样本页按钮、导入导出往返（2026-12-15 开始；进展：editor 整签覆盖、面板联动显隐（仅默认皮肤显示主题色/颜色状态两段）、文件夹页签背景还原中性色、探针展开工具栏真点与下载往返路径均已落码，新构建已产出（退出码 0）；阻塞/下一步：登录在 403/502 间抖、194 monitor 进程两次拉起后仅写启动头即退（boot.log 停在 09:58、8082 业务口 40 次探活仍 000），本机预览在焐热窗口多次被回收，待后端稳定后定向跑 panel/buttons/io 三段并留新截图，按钮段已有一轮实测样本（/assets 新增主机红底金环）待整轮复跑确认）；P0/P1 增强已落码（登录页真锁定、密度开关、注册表、令牌清字面色、窄屏降级、焦点环与过渡），整仓构建被他会话已修改的 pages/logger/StatsView.vue 与 pages/job/JobView.vue 挡住（模板解析失败，非本轮文件），本轮已用 sass 编译 koi 入口验证皮肤规则入包（HAS_EDITOR/HAS_SKIN=True），整轮构建待那两份修好后复验；另构建被他会话损坏的 pages/job/src/views/JobView.vue（单行文件）挡住，属非本轮文件，待其修复后整轮构建复验，本轮三点（顶栏 header / tag / 切换流畅度）已落码并完成同版构建静态计算值 11/11（`temp/skin-accept/headertag-probe.mjs`，顶栏暖纸/暖深、顶栏图标深红 `rgb(143,33,21)`、primary 红底、plain 暖纸、dark 红底、success 语义保留、0.25s 过渡、View Transition 入口），登录态 `headertag` 段已于 2026-12-16 以自建静态伺服 + 194 反代跑通 `11/11`（真实顶栏 4 个 `.koi-icon` 亮色 `rgb(143,33,21)`、暗色 `rgb(232,182,76)`；截图 `08-header-tag-light.png` / `09-header-tag-dark.png`，探针 `temp/skin-accept/live-probe.mjs`）；此前 2026-12-15 共享 8848 的 `8/9` 失败项正是工具栏未展开导致图标样本为空，已在自建伺服版改为「展开 + 轮询等挂载」后自然通过；此前三点已用 sass 编译 koi 入口验证皮肤规则入包
- 补齐亮色 `--bg-subtle` 令牌（2026-12-14 开始，阻塞/下一步：已在 tokens.css 亮色块补 `--bg-subtle: #f4f4f5` 与业务页原 fallback 等价，待消费方（filesystem 页 fallback 清零已落盘）过类型检查与浏览器明暗验收后移 §4）
- IDEA 页签增强补缺（2026-12-15 开始）：SplitPaneView 懒加载只调用一次、主题页签 dirty 契约、普通/IDEA 右键显式多选入口与 dirty 关闭保护；已落码并完成登录后真实浏览器复验（暗色未激活文字 `rgb(156,160,176)` 不再是近黑、dirty 确认取消后页签保留、右键「加入分屏选择」两次进入分屏且副栏渲染真实内容、双击手柄退出；溢出计数 2026-12-16 在 15789 源码实例复验通过）。
## 6. 任务：未完成

- 本轮公共 Header 的真实浏览器复验：长面包屑与工具栏不重叠、工具栏展开/收起后垂直居中、末项无多余分隔符、明暗两态；本轮只完成源码与静态编译检查。

## 7. 上下文说明（大任务后必更新）

- **Header 布局（2026-12-22）**：工具栏由绝对定位回到 flex 正常流，`.header-left` 允许收缩，`.header-right` 保留实际布局空间，`.header-box` 统一垂直居中。末项分隔符的 `:deep(.el-breadcrumb__item:last-child .el-breadcrumb__separator)` 必须位于 breadcrumb 父级下，不能再嵌在 item 内形成重复后代选择器。官方 guada Logo 配置链不变，静态编译已过，真实页面仍待 §5/§6 复验。

- 关键类/入口：`src/styles/tokens.css`（明暗两套语义令牌唯一来源）、`src/useTheme.ts`（主题模式 + 互斥皮肤同步）、`src/styles/skins/spring-festival/index.scss`（春节皮肤，一皮肤一目录，含大红骨架/对联/窗花/烟花画布）、`src/styles/skins/pixel/index.scss`（独立 MC 像素皮肤与 Fusion Pixel 字体）、`src/themes/koi/layouts/components/SeasonDeco/index.vue`（仅春节装饰层挂载 + 点击烟花粒子）
- 当前有效口径：亮/暗两套中性色成对定义；业务页颜色只能引用 `var(--令牌)`，禁字面色值与 fallback 硬色值；缺令牌先在此补齐再在页面引用。主题皮肤 `themeSkin`（`default`/`spring-festival`/`pixel`）与明暗正交，三个选项同级互斥；`SeasonDeco` 仅在春节皮肤挂载，装饰密度仅春节显示；像素皮肤只消费 `--pixel-*` 令牌和本地 Fusion Pixel 资源。
- 易踩坑：`--bg-subtle` 此前仅暗色有定义、亮色靠业务页 fallback 保底（2026-12-14 已补亮色 `#f4f4f5`）；`--el-*` 变量在主题层只经 koi 映射定义，业务页不得依赖其 fallback 兜底；皮肤切换必须同步 `useTheme` 的 `html.skin-*` 类与布局常驻层监听，否则快照/导配置恢复后装饰与 store 不一致；koi 转发通用层皮肤的 `@use` 相对路径曾少一层 `../`（`../../../` 应为 `../../../../`，Sass 报 Can't find stylesheet，已用 sass 编译 koi 入口验证 `HAS_SKIN=True`）；头像条目按 `headerItems` 注册表渲染：宿主配了 `other.toolbar.items` 时只渲染列出的条目，`other.toolbar.user:true` 只控显隐开关、不决定是否出现，漏列 `user` 头像环即不存在（system 壳曾因此整段不可达，已补条目）；顶栏大屏入口同样受注册表口径约束：宿主只开 `other.bigscreen.enable` 但不声明 `bigscreen` 条目时入口不渲染，monitor 壳须同时声明条目且用户授权菜单命中 `/alarms`、`/alarm-policies`、`/workbench`、`/monitor/server` 任一路径才显示；大屏页面由宿主经 `bigscreenRegistry` 注册，theme 层不直接依赖 `@pages/bigscreen`，未注册时弹层只显示明确空态；Tooltip 克隆会吞声明式 `aria-expanded`，须对真实 button 持续同步（`MutationObserver`），且 EP Tooltip 只能用默认插槽（无 `#trigger` 插槽）；**顶栏底色实际由 `--koi-surface-header` 决定**（7 个布局都读它），只改 `--el-header-bg-color` 在壁纸/反转态会被覆盖，故皮肤里两者同写、并把季节块放在 theme-vars/wallpaper 之后载入；**EP tag 的 plain/dark 是 `effect` 不是 `type`**（`.el-tag--primary` 与 `.el-tag--plain` 会同时出现），按 type 写规则会让 `effect=dark` 被压成浅底，必须用 `:not(.el-tag--dark):not(.el-tag--plain)` 区分；**皮肤切换动画只在 `changeThemeSkin` 里走 `startViewTransition`**，直接写 store 不触发动画（探针拦截计数为 0 属预期，逐帧证据只能从面板真点拿）；**弹层换装要按 `popper-class` 白名单**（teleport 到 body 后仍受 `html.skin-*` 约束，但不同弹层内部结构差异大，只写通用 `.el-popper` 会漏掉内部条目悬停）；**导航菜单走变量层**（`--el-menu-bg-color` 同时是 `--koi-surface-aside` 的来源，改它即可覆盖 7 个布局，别逐布局写 aside 选择器）；**装饰动画要能停**（切后台挂 `.is-deco-paused` 改 `animation-play-state`，不要用 JS 逐帧改 transform）。
- 最近一次大任务结论：2026-12-16 顶栏大屏入口完成 UI/功能增强并全绿收口——展厅颜色收敛到明暗两套 `--screen-*` 令牌（字面色值 0）、副标题动态屏数、当前屏说明、单屏失败重试（清缓存+世代）、iframe 动态标题 + `sandbox="allow-scripts"`、减少动态效果停转、弹层标题与加载/失败/重试文案 i18n；期间修掉「全屏作用于舞台导致退出按钮不可见」改为根节点全屏；`vite build` 产物 + preview 上探针 32/32 ALL_PASS（报告 `02-监控/顶栏大屏入口权限与弹层验收/顶栏大屏入口权限与弹层验收.md` §9）。此前 2026-12-14 主题皮肤体系与春节皮肤三态验收 31/31 通过（报告 `07-平台能力/主题皮肤春节/主题皮肤春节.md`）；2026-12-14 补齐亮色 `--bg-subtle`（与 filesystem 页原 fallback 等价，消费方已清零 fallback）；同日补头像下拉「复制个人信息」并修 system 壳工具栏漏列 `user` 条目（注册表口径下未列条目不渲染、与 `toolbar.user` 开关无关），头像复制 8/8 复验收口；2026-12-15 顶栏大屏入口完成权限门控+弹层复用 `@pages/bigscreen` 展厅改造并通过稳定 `dist` preview 生产级验收 41/41（报告 `02-监控/顶栏大屏入口权限与弹层验收/顶栏大屏入口权限与弹层验收.md`），低权限仅作探针观察项、真实低权限账号登录态未实测单列报告 §8
