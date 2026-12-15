模块：@pages/attendance｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/attendance｜构建：package.json｜最后更新：2026-12-15

## 1. 模块说明

- 一句话定位：考勤前端页面包（`@pages/attendance`）：用户打卡页 + 管理员规则/排班/统计页，API 走 `/attendance/*`。
- 依赖方向：上游 `@repo/core`、`@repo/ui`、`@repo/utils`、`@repo/config`、`@repo/pinia`（`package.json`）；下游：宿主应用 import `attendanceRoutes`/`attendanceMenus` 或菜单视图模块注册挂载。
- 边界：归属本模块的是页面与前端 API 封装（`src/views`、`src/api`、`src/routes`）；不归属打卡规则判定、排班生成与统计口径（后端为准，前端只展示与交互，见 vue 仓 R1/R2）。
- 装配入口：`src/index.ts` 调 `registerMenuViewModules` 登记 `views/attendance/mine|manage/index.vue` 懒加载，并导出 `attendanceRoutes`/`attendanceMenus`。
- 协作契约（与相邻模块）：`src/api/attendanceApi.ts` 经 `http()` 调后端 `/attendance/checkin|today|rules|schedules|stats`；打卡写入由后端幂等键（用户+日期+窗口序号）去重，前端连点/重试命中同一窗口。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 我的打卡页 `/attendance/mine` | 未实测 | `AttMine.vue` + 路由 `AttMine`（`src/routes/index.ts`）；2026-12-15 前后端字段已对齐（`windows/statusReason/locationRequired/serverTime` 与后端 `AttTodayDTO/AttWindowDTO` 逐字段一致），定向 vue-tsc attendance 零命中（全量 7 处为既有噪声）；浏览器登录真点未完成（Obscura 跑不动 vite dev，见 §6） |
| 管理页 `/attendance/manage`（规则+周排班+统计） | 未实测 | `AttManage.vue` + 路由 `AttManage`（同上）；规则校验已与后端 `validateRuleRequest` 同口径（`HH:mm` 时分范围、次数 2/4、区域必填与经纬度范围）；复制上周已按星期序(index)对齐（原按月日 `slice(5)` 跨月/跨年静默失效已修）；浏览器真点未完成（同上） |
| 打卡写入 `POST /attendance/checkin/{userId}` | 未实测 | `doCheckin(userId, lat?, lng?)`（`src/api/attendanceApi.ts`，区域开启时需传经纬度；后端幂等键 用户+日期+窗口序号）；前端真点未实测，后端幂等已于 2026-12-14 临时栈实测（见验收报告 `04-系统/签到与打卡`） |
| 今日打卡状态 `GET /attendance/today/{userId}` | 未实测 | `getToday(userId)`（同文件）；回落策略：后端无 `windows` 时按 `checkedSlots` 推导 DONE/UPCOMING |
| 规则查询/保存 `GET|PUT /attendance/rules[/{id}]` | 未实测 | `listRules()` / `saveRule(id, payload)`，`id=null` 为新建（同文件）；保存前 `validateRuleForm` 拦截不发请求，确认保存后回读列表 |
| 排班生成/查询/调整 `POST /attendance/schedules/generate`、`GET /attendance/schedules/{userId}`、`PUT /attendance/schedules/{id}` | 未实测 | `generateWeek` / `listSchedule` / `updateSchedule`（同文件）；生成与复制均先确认、失败整体提示、单日失败不中断整周复制 |
| 打卡统计 `GET /attendance/stats` | 未实测 | `getStatsPage(start?, end?, displayName?, page, pageSize)`（同文件，服务端分页）；刷新走 `statsTableRef.reload()`（不误刷规则） |
| 菜单分组 `/attendance` → mine | 未实测 | `attendanceMenus`（`src/routes/index.ts`：分组重定向 `/attendance/mine`，子项 mine/manage）；宿主 `apps/vue-support-system-starter/src/main.ts` 已 import 并注册 `attendanceRoutes/attendanceMenus` |
| 个人中心打卡快捷入口与页签 | 支持（源码接线） | `src/index.ts` 安装时登记「上下班打卡」菜单与「打卡」页签（`source/tip/visible(ctx.loggedIn)`），loader 指向 `AttMine.vue`；登录态真点未实测 |
| 加载失败可读错误态文案 | 支持 | `AttMine.vue#loadToday` 失败写入 `loadError`（网络/服务不可用且已打记录不丢失）并经 `ReErrorState :description` 展示（2026-12-15，整站登录验收见 §6） |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 本模块无 SPI 提供与消费 | - | - | @pages/attendance | 不支持 | 前端页面包：无 `META-INF/extensions`、无 `@Spi`、无 `ServiceProvider`（源码扫描；能力走 HTTP `/attendance/*` 与 `@repo/*` 包契约） |
| 后端考勤接口（消费） | - | -（前端消费方） | @pages/attendance | 未实测 | `src/api/attendanceApi.ts` 的 `http()` 调用（见 §2 端点行） |

## 4. 任务：已完成

- ~~模块说明/功能矩阵/SPI 矩阵扫描填充~~（2026-12-14，证据：`src/index.ts`/`src/routes/index.ts`/`src/api/attendanceApi.ts`/`package.json` 源码扫描；`ops/gen-module-docs.ps1 -Verify`）
- ~~个人中心埋点注册（源码接线）~~（2026-12-14，证据：`pages/attendance/src/index.ts` 安装时登记「上下班打卡」菜单与「打卡」页签；定向 vue-tsc `TARGET_HITS=0`、10 文件编码 `BOM=0/NOT_UTF8=0/FFFD=0`；登录态真点复验单列 §6）
- ~~个人中心埋点增强（来源与登录可见性）~~（2026-12-15，证据：登记补 `source/tip/visible(ctx.loggedIn)`，主题层按权限上下文求值；定向 vue-tsc `TARGET_HITS=0`；登录态真点进打卡页签仍单列 §6）
- ~~窗口状态/状态原因、定位策略、规则全字段编辑、周历排班与统计服务端分页~~（2026-12-15，证据：`AttMine.vue` 展示后端窗口明细与六态原因、仅区域开启时取定位；`AttManage.vue` 规则全字段弹窗、周历点日编辑、复制上周按星期序对齐、统计走 `getStatsPage` 服务端分页；定向 vue-tsc `TARGET_HITS=0`，194 直连复验今日窗口与统计分页均 200）
- ~~P0 前端增强：窗口/原因/定位/校验对齐~~（2026-12-15，证据：`AttMine.vue` 展示后端 `windows(DONE/OPEN/UPCOMING/MISSED)` 与 `statusReason` 文案、区域开启才取定位且失败拦截；`AttManage.vue` 规则全字段编辑 + `validateRuleForm` 与后端 `validateRuleRequest` 同口径（`HH:mm` 时分范围/经纬度范围）、复制上周按星期序对齐、统计 `statsTableRef.reload()`；定向 vue-tsc attendance 零命中（全量 7 处既有噪声）、6 文件编码 `BOM=0/NOT_UTF8=0/FFFD=0`、后端 DTO 逐字段核对一致）
- ~~整站登录真点复验（8096 宿主）~~（2026-12-15，证据：`temp/ui-enhance-accept/results2.json` 14/16，`04-attendance.png` 徽标可见「定位与打卡待真机复验」、今日应打 2 次与窗口状态真实渲染，`04b-attendance-manage.png` 管理页挂载；写入类打卡未点（无定位真机），§6 余项保留）

## 5. 任务：进行中

- 浏览器登录后真点复验（2026-12-15 开始）：194 增强版后端已发布并直连复验（今日窗口/规则/统计分页均 200）；2026-12-15 复核时 9222 已有真实 Chrome 监听（`Chrome/145.0.0.0`），可经既有通道续跑只读真点；打卡写入、规则保存、排班生成/复制、统计翻页真点仍待逐项复验。

## 6. 任务：未完成

- 打卡写入与管理写操作真点待复验（原因：2026-12-15 已在 8096 完成登录与两页真实渲染（徽标与窗口状态可见，证据见 §4），但打卡写入需真机定位、规则保存/排班生成为写操作未点；前置：真机定位可用窗口内点打卡并回读、规则保存后回读并还原、排班生成后删回）
- 个人中心快捷入口与页签登录态复验（原因：埋点源码已落地，但未在真实登录态点开顶部账户菜单并进入「打卡」页签核对业务状态；前置同上：登录链路可用后真点并留截图）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`AttMine.vue`、`AttManage.vue`；API 门面 `src/api/attendanceApi.ts`（`doCheckin/getToday/listRules/saveRule/generateWeek/listSchedule/updateSchedule/getStatsPage/getStats`）；路由/菜单 `src/routes/index.ts`；宿主接线 `apps/vue-support-system-starter/src/main.ts`（import 并注册 `attendanceRoutes/attendanceMenus`，vite alias `@pages/attendance` 已在）。
- 当前有效口径：前端不做停留判定，窗口状态（DONE/OPEN/UPCOMING/MISSED）、`statusReason`、`locationRequired`、`serverTime` 一律以后端 `AttTodayDTO/AttWindowDTO` 为准，前端只展示；旧后端无 `windows` 时回落 `checkedSlots` 推导。规则保存前 `validateRuleForm` 与后端 `validateRuleRequest` 同口径（次数 2/4、窗口必填与 `HH:mm` 时分范围、区域开启时中心点与半径必填且经纬度在范围内）。统计为服务端分页，刷新走 `statsTableRef.reload()`。复制上周按星期序(index)对齐，禁止再用月日 `slice(5)` 匹配（跨月/跨年静默失效）。`attendanceRoutes` 与 `registerMenuViewModules` 双入口登记同一组视图，宿主二选一时勿重复挂载导致同路由双注册。
- 易踩坑：`saveRule` 的 `id=null` 走新建（请求 `PUT /attendance/rules/`），后端未支持该形态时会静默失败——以接口回读为准；打卡接口 `lat/lng` 可空传 `null`，区域规则开启时前端先取定位、失败明确拦截不用假坐标。菜单推导须带 `meta.title`（`menu.attendance.*`），无标题叶子会被 `pruneHiddenMenuTree` 丢弃。Obscura 跑不动 vite dev（登录表单 `input=0`），浏览器复验须等拼图登录可用窗口，严禁用 Chrome for Testing 冒充。
- 最近一次大任务结论：2026-12-15 P0 前端增强（窗口/原因/定位/规则校验/复制对齐/统计刷新）源码与定向类型检查收口；后端 194:18170 路由已注册（2026-12-14 升级），经 8096 代理取 `/attendance/rules` 返回真实权限拒绝；8096 宿主登录与两页真实渲染已于 2026-12-15 完成（截图 `04-attendance.png`/`04b-attendance-manage.png`，徽标「定位与打卡待真机复验」至今仍在 `AttMine.vue:174`），写操作真点仍见 §6。
