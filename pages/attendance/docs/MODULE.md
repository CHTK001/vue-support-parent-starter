模块：@pages/attendance｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/attendance｜构建：package.json｜最后更新：2026-12-14

## 1. 模块说明

- 一句话定位：考勤前端页面包（`@pages/attendance`）：用户打卡页 + 管理员规则/排班/统计页，API 走 `/attendance/*`。
- 依赖方向：上游 `@repo/core`、`@repo/ui`、`@repo/utils`、`@repo/config`、`@repo/pinia`（`package.json`）；下游：宿主应用 import `attendanceRoutes`/`attendanceMenus` 或菜单视图模块注册挂载。
- 边界：归属本模块的是页面与前端 API 封装（`src/views`、`src/api`、`src/routes`）；不归属打卡规则判定、排班生成与统计口径（后端为准，前端只展示与交互，见 vue 仓 R1/R2）。
- 装配入口：`src/index.ts` 调 `registerMenuViewModules` 登记 `views/attendance/mine|manage/index.vue` 懒加载，并导出 `attendanceRoutes`/`attendanceMenus`。
- 协作契约（与相邻模块）：`src/api/attendanceApi.ts` 经 `http()` 调后端 `/attendance/checkin|today|rules|schedules|stats`；打卡写入由后端幂等键（用户+日期+窗口序号）去重，前端连点/重试命中同一窗口。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 我的打卡页 `/attendance/mine` | 未实测 | `AttMine.vue` + 路由 `AttMine`（`src/routes/index.ts`）；本轮未做浏览器真点验证（扫描依据） |
| 管理页 `/attendance/manage`（规则+周排班+统计） | 未实测 | `AttManage.vue` + 路由 `AttManage`（同上；扫描依据） |
| 打卡写入 `POST /attendance/checkin/{userId}` | 未实测 | `doCheckin(userId, lat?, lng?)`（`src/api/attendanceApi.ts`，区域开启时需传经纬度） |
| 今日打卡状态 `GET /attendance/today/{userId}` | 未实测 | `getToday(userId)`（同文件） |
| 规则查询/保存 `GET|PUT /attendance/rules[/{id}]` | 未实测 | `listRules()` / `saveRule(id, payload)`，`id=null` 为新建（同文件） |
| 排班生成/查询/调整 `POST /attendance/schedules/generate`、`GET /attendance/schedules/{userId}`、`PUT /attendance/schedules/{id}` | 未实测 | `generateWeek` / `listSchedule` / `updateSchedule`（同文件） |
| 打卡统计 `GET /attendance/stats` | 未实测 | `getStats(start?, end?)`（同文件） |
| 菜单分组 `/attendance` → mine | 未实测 | `attendanceMenus`（`src/routes/index.ts`：分组重定向 `/attendance/mine`，子项 mine/manage） |
| 个人中心打卡快捷入口与页签 | 支持（源码接线） | `src/index.ts` 安装时登记「上下班打卡」菜单与「打卡」页签，loader 指向 `AttMine.vue`；登录态真点未实测 |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 本模块无 SPI 提供与消费 | - | - | @pages/attendance | 不支持 | 前端页面包：无 `META-INF/extensions`、无 `@Spi`、无 `ServiceProvider`（源码扫描；能力走 HTTP `/attendance/*` 与 `@repo/*` 包契约） |
| 后端考勤接口（消费） | - | -（前端消费方） | @pages/attendance | 未实测 | `src/api/attendanceApi.ts` 的 `http()` 调用（见 §2 端点行） |

## 4. 任务：已完成

- ~~模块说明/功能矩阵/SPI 矩阵扫描填充~~（2026-12-14，证据：`src/index.ts`/`src/routes/index.ts`/`src/api/attendanceApi.ts`/`package.json` 源码扫描；`ops/gen-module-docs.ps1 -Verify`）
- ~~个人中心埋点注册（源码接线）~~（2026-12-14，证据：`pages/attendance/src/index.ts` 安装时登记「上下班打卡」菜单与「打卡」页签；定向 vue-tsc `TARGET_HITS=0`、10 文件编码 `BOM=0/NOT_UTF8=0/FFFD=0`；登录态真点复验单列 §6）

## 5. 任务：进行中

- 暂无

## 6. 任务：未完成

- 页面与真实链路待浏览器复验（原因：本轮仅源码扫描未启浏览器/后端；前置：宿主挂载路由后真点打卡与管理控件，写入类验后还原）
- 个人中心快捷入口与页签登录态复验（原因：埋点源码已落地，但未在真实登录态点开顶部账户菜单并进入「打卡」页签核对业务状态；2026-12-15 只读探测 `8096=000` 且未监听（短暂 200 后再次掉线），`8848` 此前为 monitor 壳且未装打卡包，未私自启动进程补测；前置：前端与考勤后端同源可用后真点并留截图）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`AttMine.vue`、`AttManage.vue`；API 门面 `src/api/attendanceApi.ts`（`doCheckin/getToday/listRules/saveRule/generateWeek/listSchedule/updateSchedule/getStats`）；路由/菜单 `src/routes/index.ts`。
- 当前有效口径：前端不做停留判定，窗口/幂等/规则以后端为准；`attendanceRoutes` 与 `registerMenuViewModules` 双入口登记同一组视图，宿主二选一时勿重复挂载导致同路由双注册。
- 易踩坑：`saveRule` 的 `id=null` 走新建（请求 `PUT /attendance/rules/`），后端未支持该形态时会静默失败——以接口回读为准；打卡接口 `lat/lng` 可空传 `null`，区域规则开启时后端拒绝无坐标打卡（前端需先取定位）。
- 最近一次大任务结论：2026-12-14 文档扫描填充（本文件 §1–§3 按源码填充，页面结论一律未实测）。
