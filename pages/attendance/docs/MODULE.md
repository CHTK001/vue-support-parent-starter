
模块：@pages/attendance｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/attendance｜构建：package.json｜最后更新：2026-12-14

## 1. 模块说明

- 一句话定位：打卡考勤页面包，提供用户今日打卡页与管理员规则/排班/统计页，供宿主壳按路由挂载。
- 依赖方向：上游依赖 `@repo/core`、`@repo/ui`、`@repo/utils`、`@repo/pinia`；下游为 system 等宿主应用（当前挂在 system 壳，正式宿主另行定版）。
- 边界：只调用 `/attendance/**` 后端契约展示数据，不实现窗口命中、区域距离、节假日跳过与统计口径判定；打卡次数、时间窗、排班生成以后端返回为准。考勤与签到是两套独立业务，不共用页面与规则（签到在 `@pages/signin`）。
- 装配入口：`src/index.ts` 导出路由/菜单并注册菜单视图模块，宿主在应用入口展开 `attendanceRoutes/attendanceMenus`；页面入口为 `AttMine.vue` 与 `AttManage.vue`。
- 协作契约：`src/api/attendanceApi.ts` 封装 `/attendance/*`，`src/api/types.ts` 定义响应类型；菜单标题走 `menu.attendance.*` i18n 词条。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 用户今日打卡状态（骨架/失败/正常三态） | 支持 | `AttMine.vue` 用 `bootstrapped` 分态，失败走 `ReErrorState` 并可重试；浏览器未实测 |
| 打卡动作与幂等回执 | 支持 | `handleCheckin` 先取定位再 POST，后端同窗口重复提交回 `alreadyCheckedIn` 时只提示不重记；浏览器未实测 |
| 节假日/休息日提示 | 支持 | `AttMine.vue` 按 `holidaySkip`/`workdayRequired` 显示标签并禁用打卡，不伪造可打状态 |
| 管理规则保存（确认后同值/改值回读） | 支持 | `AttManage.vue` 的 `handleSaveRule` 先 `confirmThen` 再调 `/attendance/rules/{id}` 并以回执覆盖行；浏览器未实测 |
| 按周排班生成与逐条切换 | 支持 | `handleGenerateWeek`/`handleToggleSchedule` 走 `/attendance/schedules`，已有排班不覆盖；浏览器未实测 |
| 打卡统计表 | 支持 | `loadStatsTable` 调 `/attendance/stats` 后本地分页，缺名称显示「用户信息不可用」；浏览器未实测 |
| i18n 与 koi 令牌 | 支持 | 菜单键 `menu.attendance.*` zh/en 已补；样式只用 koi 变量（`AttMine.vue`/`AttManage.vue` scoped 样式复扫无字面色） |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| - | - | - | - | 不支持 | 前端页面包无 SPI 提供与消费；模块仅通过 HTTP 契约调用后端 `/attendance/**` |

## 4. 任务：已完成

- ~~用户打卡页与管理页（规则/排班/统计）及 system 壳接线~~（2026-12-14，证据：`@pages/attendance` 路由/菜单 + system 壳展开 + vite/tsconfig 别名；定向 `vue-tsc` 考勤文件无新增错误）
- ~~菜单 i18n 词条补齐~~（2026-12-14，证据：`menu.attendance.*` zh/en 已补并改用 `auth/name` 现行结构；定向 `vue-tsc` 无新增错误）

## 5. 任务：进行中

- 正式宿主同源发布后的浏览器复验（2026-12-14 开始）：当前阻塞为共享 18170 后端未装配考勤 starter（`/attendance/today/2` 返回 404），不新启进程；待后端同源发布后真点打卡、生成排班、保存规则并截图归档。

## 6. 任务：未完成

- 区域真机坐标链路未测（原因：页面只做浏览器定位取数，区域开启规则未在真机验过；前置：开启区域规则并用真实坐标复测）。
- 请假审批联动待接入（原因：仅展示 `leaveType` 预留字段，上游无审批业务；前置：请假模块定版）。

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`AttMine.vue`（用户今日打卡）、`AttManage.vue`（规则/排班/统计）、`attendanceApi.ts`（唯一请求口）。
- 当前有效口径：打卡窗口与节假日跳过以后端 `AttTodayDTO` 为准，前端不自算时间窗；统计应打只计上班日排班，节假日跳过日不计入应打。
- 易踩坑：`userId` 必须兼容 `sysUserId` 字段；区域开启时浏览器拒绝定位不得用假坐标绕过，后端会拒绝并给出明确文案。
- 最近一次大任务结论：前端页面与宿主接线已源码落地并通过定向类型检查；共享后端未装配时浏览器链路仍为未实测。
