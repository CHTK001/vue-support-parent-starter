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
| 我的打卡页 `/attendance/mine` | 支持 | `AttMine.vue` + 路由 `AttMine`（`src/routes/index.ts`）；2026-12-15 在 8096 宿主经真实 Chrome（9222）登录后整页直达，今日应打 2 次、窗口 `第1次已错过 07:30-09:30 / 第2次当前可打 17:00-19:00` 与徽标「定位与打卡待真机复验」真实渲染（截图 `nav-direct-mine.png`），`GET /attendance/today/2` 返回 200；应用内 hash 直跳曾空白（冷编译时序），整页导航可达 |
| 管理页 `/attendance/manage`（规则+周排班+统计） | 未实测（挂载已见） | `AttManage.vue` + 路由 `AttManage`（同上）；2026-12-15 截图 `04b-attendance-manage.png` 已见规则/排班/统计三区挂载，但本轮规则弹窗校验、排班编辑取消、统计刷新请求均未在登录态下点成（侧边栏「考勤管理」点击停留在我的打卡页，后端 18170 随后不可达） |
| 打卡写入 `POST /attendance/checkin/{userId}` | 未实测 | `doCheckin(userId, lat?, lng?)`（`src/api/attendanceApi.ts`，区域开启时需传经纬度；后端幂等键 用户+日期+窗口序号）；前端未点写入（当前窗口第1次已错过、第2次需定位真机），后端幂等已于 2026-12-14 临时栈实测（见验收报告 `04-系统/签到与打卡`） |
| 今日打卡状态 `GET /attendance/today/{userId}` | 支持 | `getToday(userId)`（同文件）；8096 登录直达实测返回 `windows/statusReason/locationRequired/serverTime`（与后端 `AttTodayDTO/AttWindowDTO` 逐字段一致）；回落策略：后端无 `windows` 时按 `checkedSlots` 推导 DONE/UPCOMING |
| 规则查询/保存 `GET|PUT /attendance/rules[/{id}]` | 未实测（校验逻辑已源码级验证） | `listRules()` / `saveRule(id, payload)`，`id=null` 为新建（同文件）；保存前 `validateRuleForm` 与后端 `validateRuleRequest` 同口径，**2026-12-16 从真实 `AttManage.vue` 抽取该函数原文执行 15/15 通过**（`99:99`/`24:00`/`7:30` 均拦、结束≤开始拦、4 次缺窗拦、区域缺中心/半径 0/纬度 101/经度 -181 拦、合法用例放行；探针 `temp/attendance-continue/verify-validate.mjs`）；浏览器内弹窗拦截与「零 PUT」仍未点成（8096/18170 当日不可达，见 §6） |
| 排班生成/查询/调整 `POST /attendance/schedules/generate`、`GET /attendance/schedules/{userId}`、`PUT /attendance/schedules/{id}` | 未实测 | `generateWeek` / `listSchedule` / `updateSchedule`（同文件）；生成与复制均先确认、失败整体提示、单日失败不中断整周复制；复制上周已按星期序(index)对齐（月日 `slice(5)` 跨月静默失效已修） |
| 打卡统计 `GET /attendance/stats` | 未实测（接线已静态验证） | `getStatsPage(start?, end?, displayName?, page, pageSize)`（同文件，服务端分页）；刷新走 `statsTableRef.reload()`，**已核对 `reload` 确实由 `ReTable` 的 `defineExpose` 暴露**（`packages/ui/src/components/ReTable/ReTable.vue:7403`，JSDoc 亦标注公开 API），不会静默失效；浏览器内刷新请求未点成，后端分页已于 2026-12-15 直连复验 200 |
| 菜单分组 `/attendance` → mine | 支持（静态兜底可见） | `attendanceMenus`（`src/routes/index.ts`：分组重定向 `/attendance/mine`，子项 mine/manage）；宿主 `apps/vue-support-system-starter/src/main.ts` 已 import 并注册。**注意**：2026-12-15 实测后端远程菜单 `/v2/user/menu` 无考勤子项（`attRows=[]`），侧边栏子项来自静态兜底菜单；侧边栏点「考勤管理」未切换（停留在我的打卡页），整页深链可达 |
| 个人中心打卡快捷入口与页签 | 支持 | `src/index.ts` 安装时登记「上下班打卡」菜单与「打卡」页签（`source/tip/visible(ctx.loggedIn)`），loader 指向 `AttMine.vue`；2026-12-15 登录态头像菜单真点后进入打卡页（`profile-tab2.png`，`inMine=true`） |
| 加载失败可读错误态文案 | 支持 | `AttMine.vue#loadToday` 失败写入 `loadError`（网络/服务不可用且已打记录不丢失）并经 `ReErrorState :description` 展示（2026-12-15，整站登录验收见 §6） |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 本模块无 SPI 提供与消费 | - | - | @pages/attendance | 不支持 | 前端页面包：无 `META-INF/extensions`、无 `@Spi`、无 `ServiceProvider`（源码扫描；能力走 HTTP `/attendance/*` 与 `@repo/*` 包契约） |
| 后端考勤接口（消费） | - | -（前端消费方） | @pages/attendance | 支持（today 已实测） | `src/api/attendanceApi.ts` 的 `http()` 调用；`GET /attendance/today/2` 在 8096 登录态返回 200 且页面渲染窗口状态（2026-12-15）；其余端点见 §2（管理写类仍未测） |

## 4. 任务：已完成

- ~~模块说明/功能矩阵/SPI 矩阵扫描填充~~（2026-12-14，证据：`src/index.ts`/`src/routes/index.ts`/`src/api/attendanceApi.ts`/`package.json` 源码扫描；`ops/gen-module-docs.ps1 -Verify`）
- ~~个人中心埋点注册（源码接线）~~（2026-12-14，证据：`pages/attendance/src/index.ts` 安装时登记「上下班打卡」菜单与「打卡」页签；定向 vue-tsc `TARGET_HITS=0`、10 文件编码 `BOM=0/NOT_UTF8=0/FFFD=0`；登录态真点复验单列 §6）
- ~~个人中心埋点增强（来源与登录可见性）~~（2026-12-15，证据：登记补 `source/tip/visible(ctx.loggedIn)`，主题层按权限上下文求值；定向 vue-tsc `TARGET_HITS=0`；登录态真点进打卡页签仍单列 §6）
- ~~窗口状态/状态原因、定位策略、规则全字段编辑、周历排班与统计服务端分页~~（2026-12-15，证据：`AttMine.vue` 展示后端窗口明细与六态原因、仅区域开启时取定位；`AttManage.vue` 规则全字段弹窗、周历点日编辑、复制上周按星期序对齐、统计走 `getStatsPage` 服务端分页；定向 vue-tsc `TARGET_HITS=0`，194 直连复验今日窗口与统计分页均 200）
- ~~P0 前端增强：窗口/原因/定位/校验对齐~~（2026-12-15，证据：`AttMine.vue` 展示后端 `windows(DONE/OPEN/UPCOMING/MISSED)` 与 `statusReason` 文案、区域开启才取定位且失败拦截；`AttManage.vue` 规则全字段编辑 + `validateRuleForm` 与后端 `validateRuleRequest` 同口径（`HH:mm` 时分范围/经纬度范围）、复制上周按星期序对齐、统计 `statsTableRef.reload()`；定向 vue-tsc attendance 零命中（全量 7 处既有噪声）、6 文件编码 `BOM=0/NOT_UTF8=0/FFFD=0`、后端 DTO 逐字段核对一致）
- ~~整站登录真点复验（8096 宿主）~~（2026-12-15，证据：`temp/ui-enhance-accept/results2.json` 14/16，`04-attendance.png` 徽标可见「定位与打卡待真机复验」、今日应打 2 次与窗口状态真实渲染，`04b-attendance-manage.png` 管理页挂载；写入类打卡未点（无定位真机），§6 余项保留）
- ~~登录后直达与个人中心页签复验（8096，真实 Chrome 9222）~~（2026-12-15，证据：`temp/attendance-continue/nav-direct-mine.png` 整页直达 `#/attendance/mine` 显示今日应打 2 次与两窗口状态、`profile-tab2.png` 头像菜单「上下班打卡」真点进入打卡页（`inMine=true`）；`results6.json` 10/15，失败项仅为管理页切换/校验未点成，见 §6）
- ~~规则保存前校验源码级验证~~（2026-12-16，证据：从真实 `AttManage.vue` 抽取 `validateRuleForm` 原文执行，15/15 通过（非法时分/结束≤开始/4 次缺窗/区域缺中心/半径 0/经纬度越界全拦、合法放行）；探针 `temp/attendance-continue/verify-validate.mjs`；与后端 `LocalTime.parse(HH:mm)` 语义一致——`7:30` 缺前导 0 双方都拒）
- ~~统计刷新接线静态验证~~（2026-12-16，证据：`statsTableRef.reload()` 对应 `ReTable` 的 `defineExpose` 公开 API（`packages/ui/src/components/ReTable/ReTable.vue:7403`），非猜测方法名）

## 5. 任务：进行中

- 暂无

## 6. 任务：未完成

- 管理页三项真点待复验（规则弹窗非法时间拦截且零 PUT、排班逐日编辑打开后取消、统计刷新发出 `GET /attendance/stats`）（原因：2026-12-15 侧边栏「考勤管理」点击未切换（仍停留在我的打卡页）、整页直达管理页时后端 18170 或缺、或 8096 进程在跑动中退出——实测该轮 `requestfailed` 记录 `AttManage.vue` 模块 `net::ERR_FAILED`，属 8096 实例抖动而非源码错误（同轮 `AttMine.vue` 亦 000）；管理页本身已有挂载证据 `temp/ui-enhance-accept/04b-attendance-manage.png`（规则/排班/统计三区渲染）。**2026-12-16 复核：8096 无监听、18170 直连 000，8848 为 monitor 宿主（未注册考勤路由，不可替代）**。等 8096+18170 同时可用时按“焐热→登录→壳内 router.push 或侧边栏真点”补测，写操作只验拦截与取消，不落库）
- 打卡写入真机定位（原因：第1次已错过、第2次窗口需真机定位，前端未点写入；前置：真机定位可用且在窗口内时点打卡并回读 `alreadyCheckedIn` 与记录）
- 菜单来源对齐（原因：后端远程菜单 `/v2/user/menu` 无考勤子项（`ATT_MATCH=0`，39 条扁平菜单），侧边栏子项走静态兜底；`recursiveMenuList` 里 `attendance` 节点存在且 `/attendance/mine|manage` 路由已注册（`router.getRoutes()` 实测），但侧边栏点击不切换、整页深链可达——需确认是静态兜底节点在远程菜单模式下的点击失效还是后端菜单缺行，再决定补种子或调整兜底口径）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`AttMine.vue`、`AttManage.vue`；API 门面 `src/api/attendanceApi.ts`（`doCheckin/getToday/listRules/saveRule/generateWeek/listSchedule/updateSchedule/getStatsPage/getStats`）；路由/菜单 `src/routes/index.ts`；宿主接线 `apps/vue-support-system-starter/src/main.ts`（import 并注册 `attendanceRoutes/attendanceMenus`，vite alias `@pages/attendance` 已在）。
- 当前有效口径：前端不做停留判定，窗口状态（DONE/OPEN/UPCOMING/MISSED）、`statusReason`、`locationRequired`、`serverTime` 一律以后端 `AttTodayDTO/AttWindowDTO` 为准，前端只展示；旧后端无 `windows` 时回落 `checkedSlots` 推导。规则保存前 `validateRuleForm` 与后端 `validateRuleRequest` 同口径（次数 2/4、窗口必填与 `HH:mm` 时分范围、区域开启时中心点与半径必填且经纬度在范围内）。统计为服务端分页，刷新走 `statsTableRef.reload()`。复制上周按星期序(index)对齐，禁止再用月日 `slice(5)` 匹配（跨月/跨年静默失效）。`attendanceRoutes` 与 `registerMenuViewModules` 双入口登记同一组视图，宿主二选一时勿重复挂载导致同路由双注册。
- 易踩坑：`saveRule` 的 `id=null` 走新建（请求 `PUT /attendance/rules/`），后端未支持该形态时会静默失败——以接口回读为准；打卡接口 `lat/lng` 可空传 `null`，区域规则开启时前端先取定位、失败明确拦截不用假坐标。菜单推导须带 `meta.title`（`menu.attendance.*`），无标题叶子会被 `pruneHiddenMenuTree` 丢弃。Obscura 跑不动 vite dev（登录表单 `input=0`），浏览器复验须用既有真实 Chrome 9222 通道（`Chrome/145.0.0.0`，非私自启动）。**8096 是共享实例且属主频繁轮换**（实测一晚 PID 42612→25724→55688→33236→14648→…、代理耗时 0.8s~25s、偶发进程在跑动中退出）：每段必须先焐热到密码框真实出现（约 16~25s）、代理非 502/超时再跑，跑完立刻判定；期间出现 `AttManage.vue`/`AttMine.vue` 模块 `net::ERR_FAILED` 一律判环境抖动，勿当源码缺陷。宿主为 `route.mode=remote`：后端菜单无考勤子项时侧边栏子项仅靠静态兜底，点击不切换；整页深链 `/#/attendance/mine` 可达（`manage` 深链在实例抖动时也曾整页重编译失败）。
- 最近一次大任务结论：2026-12-15 P0 前端增强源码与定向类型检查收口（最终复跑 attendance 零命中）；8096 登录、我的打卡窗口渲染、个人中心页签已真点实测（`nav-direct-mine.png`/`profile-tab2.png`、`results6.json` 10/15）；管理页挂载有 `04b-attendance-manage.png`，三项控件真点与打卡写入仍待稳定窗口，见 §6。
