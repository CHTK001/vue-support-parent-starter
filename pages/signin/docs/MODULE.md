
模块：@pages/signin｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/signin｜构建：package.json｜最后更新：2026-12-17

## 1. 模块说明

- 一句话定位：签到页面包，提供用户签到页（统计、日历、等级卡、积分明细与流水）与管理员汇总/等级配置页，供宿主壳按路由挂载。
- 依赖方向：上游依赖 `@repo/core`、`@repo/ui`、`@repo/utils`、`@repo/pinia`；下游为 system/monitor 等宿主应用（当前仅 system 壳临时接线，正式宿主另行定版）。
- 边界：只调用 `/signin/**` 后端契约展示数据，不实现签到规则判定；积分与等级口径以后端返回为准，前端不自行计算连续奖励。签到独立于排班与节假日：页面不查排班、不因节假日隐藏签到动作，打卡排班在独立考勤模块。
- 装配入口：`src/index.ts` 导出路由/菜单，宿主在应用入口展开 `signinRoutes/signinMenus`；页面入口为 `SignInMine.vue` 与 `SignInManage.vue`；顶栏签到入口经 `src/header/install.ts` 的 `installSigninHeader(register)` 在宿主启动期注册到 `@repo/theme` 顶栏注册表（模块不依赖 theme，注册函数由宿主传入）。
- 协作契约：`src/api/signinApi.ts` 封装 `/signin/*`，`src/api/types.ts` 定义响应类型；等级卡、统计卡、日历为纯展示组件。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 用户签到页三态（加载/失败/正常）与等级卡回退 | 支持 | `SignInMine.vue` 用 `bootstrapped/dataLoadFailed/levelLoadFailed` 分态。**2026-12-17 生产级浏览器验收 24/24**（`results-seg1.json`、`P01`~`P06`）：菜单真点进入、统计 4 卡、月历 31 格、等级卡、日历翻上月+回本月（`yearMonth` 请求随之变化）、排行榜切近 30 日（`period=30`）、段内零 4xx |
| 签到成功同步状态与积分明细 | 支持 | `applySignInResult` 先同步 POST 结果再回查，`pointsBreakdown` 条展示明细 |
| 集章式签到卡片（盖章动效 / 满卡翻面） | 支持（翻面未构造） | `ReSignInPunchCard.vue`：10 个章位取后端 `currentStreak`，点「盖章」后印章经 **Web Animations API**（`fly.animate(...)`）落到当日章位、进度条推进，集满 10 天翻面；`prefers-reduced-motion` 直接落终态；不本地累加。**2026-12-17 浏览器实测**：真点盖章瞬间采到集章卡上的 Web Animation（`waapi:1`），随后 `1/10`、`is-inked=1`、`is-today=1`、按钮禁用「今日已签到」；减少动态偏好下 `animation-name=none` 且终态正确。满卡翻面需连续 10 天数据，未构造 |
| 前端幂等（连点/重挂载拦截） | 支持 | `handleSignIn` 走 `@repo/utils` 的 `useIdempotentAction`（key=`signin:userId:本地日期`，ttl 5s，store=session），命中完成态提示「请勿重复签到」；后端 `IdempotentFlow` 仍是权威。**2026-12-17 浏览器实测**：点「立即签到」后 120ms 内再点一次，网络只有 1 次 `POST /signin/do?userId=2`（`results-seg5.json` F03） |
| 日历翻月、今日描边、未来置灰、每日积分 | 支持 | `ReSignInCalendar.vue` 翻月事件 + `cellLabel` aria；翻月失败保留已加载月份 |
| 下一里程碑与预计升下一级天数提示 | 支持 | `ReSignInLevelCard.vue` 只展示后端 `nextStreak*`/`daysToNextLevel`，不前端重算规则 |
| 积分流水分页展示 | 支持 | `SignInMine.vue` 独立加载 `/signin/points-page/{userId}`，失败只影响流水区并可重试；**2026-12-17 浏览器**：积分流水区渲染出真实余额与记录（段1 A22） |
| 管理汇总名称/等级列与逐条保存回执 | 支持 | `SignInManage.vue` 用 `Promise.allSettled` 汇总成功/失败，删除等级与保存配置均走确认框。**2026-12-17 浏览器 20/20**（`results-seg2.json`、`P07`~`P10`）：汇总表真实行、等级规则 6 行、积分规则 4 行、配置审计抽屉 4 条真实记录（变更前/后快照）、保存等级「取消零 PUT」+「确认 PUT 200 + toast 已保存」 |
| i18n 与 koi 令牌收敛 | 支持 | 菜单键 `menu.signin.*`、页面标题/副标题/统计卡走 `pageCommands.signin.*` 词条（zh/en）；样式只用 koi 令牌（签到包硬色复扫为 0） |
| 顶栏签到入口（install 期注册进顶栏槽位） | 支持 | `src/header/ReSignInEntry.vue` + `src/header/install.ts`；system 壳在 `main.ts` 调用 `installSigninHeader(registerHeaderItem)`，走真实 `/signin/today|do`；`@repo/theme` 以 `<Teleport to="#koi-header-extra">` 渲染进既有 `header-extra` 槽位，`app.yaml other.toolbar.items` 的 `signin` 门控 + `other.toolbar.signin: false` 强制隐藏。浏览器实测 core 8/8 + setting 9/9 + retry 10/10（槽位内单实例、aria-live、显隐、签到、setting 关断、失败不误签），报告 `04-系统/签到与打卡/签到与打卡.md` |
| 顶栏与页面状态同源（socket `signin:done`） | 支持 | 入口订阅签到页同一 socket（按 `userId` 过滤），页面签到后顶栏刷新；`alreadySigned` 幂等返回直接置已签；`signed===null` 时点击先重试判定、不发 `/signin/do`（retry 段 10/10 实证） |
| 配置审计回滚 | 降级 | 前端已接（`rollbackConfigAudit` + 审计行方形按钮 + 确认 + 成功回读）；**后端端点 `POST /signin/config-audit/{id}/rollback` 未实现**，点击按 404 明确提示「后端未提供回滚能力，本次未修改配置」，零写入。契约/事务/验收见 `docs/CONFIG-AUDIT-ROLLBACK.md`；rollback 段 12/12 验证降级路径 |
| 管理汇总导出 CSV | 支持 | `SignInManage.vue` 工具栏「导出 CSV」：分页拉全量（200/页、上限 10000 行，超限明示截断）、BOM+CRLF、字段=用户/等级/累计天数/累计积分/当前连续/最长连续/最近签到；空数据只提示不生成空文件。浏览器 export 段 **11/11**（先真实签到造数→下载 `签到汇总-*.csv`、2 行含表头、toast「已导出 1 行」） |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| - | - | - | - | 不支持 | 前端页面包无 SPI 提供与消费；模块仅通过 HTTP 契约调用后端 `/signin/**` |

## 4. 任务：已完成

- ~~用户页三态、签到后状态同步、积分明细与日历翻月~~（2026-12-14，证据：定向 `vue-tsc` 签到文件无新增错误；共享 8096 浏览器复验为加载失败态，不计业务通过）
- ~~积分流水分页与下一里程碑展示~~（2026-12-14，证据：`SignInMine.vue` 流水区 + `ReSignInLevelCard.vue` 里程碑提示；定向 `vue-tsc` 签到文件无新增错误）
- ~~菜单与页面文案 i18n、koi 令牌收敛~~（2026-12-14，证据：`menu.signin.*` 与 `pageCommands.signin.*` zh/en 词条；签到包硬色复扫 `HITS=0`；定向 `vue-tsc` 无新增错误）
- ~~个人中心埋点注册（源码接线）~~（2026-12-14，证据：`pages/signin/src/index.ts` 安装时登记「每日签到」菜单与「签到」页签，loader 指向 `SignInMine.vue`；定向 vue-tsc `TARGET_HITS=0`、10 文件编码 `BOM=0/NOT_UTF8=0/FFFD=0`；登录态真点复验单列 §6）
- ~~个人中心埋点增强（来源与登录可见性）~~（2026-12-15，证据：登记补 `source/tip/visible(ctx.loggedIn)`，主题层按权限上下文求值；定向 vue-tsc `TARGET_HITS=0`；登录态真点进签到页签仍单列 §6）
- ~~个人中心「每日签到」快捷入口与页签登录态复验~~（2026-12-17，证据：system 壳 8096 真实登录后真点——菜单出现「每日签到」、点击跳 `#/personage?tab=signin` 且签到页签激活、签到扩展页签内容真实渲染、切回内置页签清 `tab`、深链 `?tab=signin` 刷新定位；属共享验收 13/13 的 5 条断言，报告 `07-平台能力/个人中心扩展注册与顶栏个人入口/个人中心扩展注册与顶栏个人入口.md`，截图 `01-account-menu.png`/`02-signin-tab.png`/`03-deeplink.png`）
- ~~分区独立状态、请求序号、本地日期与审计抽屉~~（2026-12-15，证据：`SignInMine.vue` 统计/日历/等级/流水/榜单各自 loading/失败/重试，切月/翻页/切周期用序号丢弃旧响应；本地日期生成替代 UTC 切片；Socket 推送校验 `userId`；`SignInManage.vue` 配置审计抽屉走 `pageConfigAudit`；签到/考勤两包定向 vue-tsc `TARGET_HITS=0`，194 直连复验审计分页 200）
- ~~顶栏签到入口 install 期注册 + setting 门控~~（2026-12-16，证据：`src/header/ReSignInEntry.vue`（异步组件，`/signin/today` 判已签、点击未签走 `/signin/do`、已签跳 `/signin/mine`，状态未取到不猜）；`installSigninHeader(register)` 交宿主 `registerHeaderItem`，theme 用 `<Teleport to="#koi-header-extra">` 渲染进既有 header 槽位并在条目流跳过该 key；报告 `04-系统/签到与打卡/签到与打卡.md` 顶栏段五段全绿（见下条 P1 记录），截图 `40`~`46`；定向 `vue-tsc` 目标文件零命中）
- ~~审计回滚前端接入 + 后端契约方案~~（2026-12-17，证据：`signinApi.rollbackConfigAudit(id)`、`SignInManage.vue` 审计行 `RefreshLeft` 方形按钮（仅 `LEVEL_CONFIG`/`POINTS_RULE` 且 `beforeJson` 非空可点）+ 确认 + 成功回读；后端未部署时按 404 提示「后端未提供回滚能力，本次未修改配置」；契约/事务/幂等/验收写在 `docs/CONFIG-AUDIT-ROLLBACK.md`；浏览器 rollback 段 **12/12**（8 条审计、确认文案、`POST /config-audit/8/rollback` 404、toast 明确、零写入），截图 `47`/`48`）
- ~~管理汇总导出 CSV~~（2026-12-17，证据：`SignInManage.vue` 工具栏「导出 CSV」分页拉全量（200/页、10000 行上限、超限明示）、BOM+CRLF、7 列；空数据只提示不产空文件；浏览器 export 段 **11/11**——`users/page` 初始 `total=0` 时先真实签到（200 签到成功）→ 下载 `签到汇总-*.csv`、2 行含表头、toast「已导出 1 行」，截图 `49`）
- ~~顶栏签到 P0 增强（同源/不误签/幂等覆盖）~~（2026-12-16，证据：入口订阅 socket `signin:done` 并退订；`signed===null` 点击先 `refresh()` 再决定，retry 段真实 abort `/signin/today` 后点击只重发 today（2→3）、零 `/signin/do`；`alreadySigned` 以服务端结果覆盖本地态；无 `userId` 不渲染；成功/失败写 `aria-live` 播报）

- ~~P1 入口与页面增强~~（2026-12-17 验收通过，证据：五段全绿 `core 9/9`、`popover 13/13`（「连续 N 天 · 累计 N 天」+ 7 格 + 积分 + 去签到页跳转零 `/signin/do`）、`page 8/8`（`Home` 聚焦「今天」）、`retry 10/10`（abort `today` 后点击只重发 today、零 `do`）、`setting 9/9`；产物 20:56:57 含 `calendar-cell[data-date=`；截图 `45-signin-popover.png`、`46-signin-calendar-home.png`，报告 `04-系统/签到与打卡/签到与打卡.md`）
  - 同轮修两处真实缺陷：日历 `Home`/方向键按 `days` 下标取 DOM 错位（改按 `data-date` 定位、方向键按日期加减回查）；`today` 用 UTC 切片在凌晨差一天（改本地日期，与签到页同口径）
  - 集章卡零连续空态文案已落码；当前账号 `currentStreak=1`，无零连续数据可置，空态未构造实测

- ~~生产级浏览器逐控件验收（签到页 / 签到管理 / 写路径）~~（2026-12-17，证据：签到页 24/24、签到管理 20/20、写路径 10/10，`results-seg1/2/5.json`，截图 `P01`~`P20`；真实写入 `POST /signin/do?userId=2` 200（`success=true/streak=1/todayPoints=10`）、盖章瞬间采到 Web Animation（`waapi:1`）、连点两次只发一次请求、管理页保存等级 `PUT` 200 + toast「经验等级设置已保存」、配置审计抽屉 4 条真实记录）
- ~~按「系统管理通用样式」重做签到页 UI，并修掉签到/打卡整站不可加载~~（2026-12-17，证据：`SignInMine.vue`/`SignInManage.vue` 改为 `system-page` 根类 + 页头两行标题 + `system-page__card` + `page-empty` 空态，导出 CSV 上移到页头动作区；同时修掉整站不可加载的真因——`pages/system` 引用 `@pages/policy` 但两个宿主都没加 alias/依赖，`vite build` `UNRESOLVED_IMPORT` 导致 dist 停在旧版本。复验：`npx vite build`（system 壳）成功，8096 真实登录后签到两页挂载、`/signin/*` 全 200、0 pageerror；探针 `temp/attendance-ui/verify-style.mjs` 17/17 + `controls.mjs` 22/22（切「近 30 日」发 `rank?period=30`、日历「上个月」、配置审计抽屉 8 条并关闭，零写入），截图与 `results.json` 在 `D:\ch\验收报告\04-系统\签到与打卡\ui-system-style\`；改版后未重跑真实签到写库）

## 5. 任务：进行中

- 无（2026-12-17 生产级浏览器逐控件验收 24/24 + 20/20 + 10/10 已完成且 UI 已按系统管理通用样式重做，见 §4）

## 6. 任务：未完成

- 满卡翻面（集满 10 章的翻面动效）未构造实测（原因：需要连续 10 天数据，不能伪造；前置：连续签到满 10 天后真点观察 `punch-card.is-full`）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`SignInMine.vue`（用户签到主链路与流水区）、`SignInManage.vue`（管理员汇总与配置）、`ReSignInLevelCard.vue`（等级卡）、`signinApi.ts`（唯一请求口）。
- 当前有效口径：等级接口失败与 XP 关闭是两种状态，不得混同；签到成功以 POST 返回为准，后续回查失败不回滚已签到态；管理汇总缺名称时显示“用户信息不可用”，不拿内部 ID 冒名。
- 易踩坑：`userId` 必须兼容 `sysUserId` 字段；日历翻月接口失败时不得清空已加载月份；`pointsBreakdown` 可能为空数组；日期必须本地时区生成（UTC 切片在凌晨差一天）；切月/翻页/切周期必须用请求序号丢弃旧响应，否则旧数据会覆盖新状态。
- 最近一次大任务结论：前端分区状态、请求序号、本人排名高亮、审计抽屉与日历键盘可达已源码落地并通过定向类型检查（两包 `TARGET_HITS=0`）；194 后端已再次发布增强版并直连复验；浏览器登录拼图底图未完成，登录后业务结论仍为未实测。
