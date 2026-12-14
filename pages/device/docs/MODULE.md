模块：@pages/device｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/device｜构建：package.json｜最后更新：2026-12-14

## 1. 模块说明

- 一句话定位：设备资产、设备台账、过车/门禁/考勤记录与视频预览的前端页面包，供 monitor 等宿主通过路由装配使用。
- 依赖方向：上游依赖 `@repo/core`、`@repo/ui`、`@repo/utils`、`@repo/re-map`、`element-plus`、`hls.js`、`flv.js`；下游为 monitor 宿主的设备管理路由聚合。
- 边界：设备展示、筛选、详情与记录交互归本页；设备接入规则、能力矩阵、落库与厂商协议归后端 device/common 契约，本模块不直接读写后端表结构。
- 装配入口：`src/index.ts` 导出 `deviceRoutes`、`deviceMenus`、`deviceApi` 与设备类型；页面由 `src/router/index.ts` 懒加载。
- 协作契约（与相邻模块）：通过 `src/api/deviceApi.ts` 调用设备分页、详情、记录与视频接口；宿主未注册 `/device/vehicle` 时不得伪造车辆管理入口。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 设备资产卡片/表格、筛选统计、加载失败重试 | 支持 | `src/views/DeviceView.vue`；失败时显示 `ReErrorBar`，统计显示不可用，隐藏空态 |
| 过车记录列表与入场/出场筛选 | 支持 | `src/views/DeviceVehiclePassView.vue`；截图证据 `18-过车记录全部.png`、`19-过车记录入场筛选.png` |
| 同步记录回调结果表 | 支持 | `src/views/DeviceSyncRecordView.vue`；提交 `42fe4293d`，回调结果迁移至 ReTable 虚拟滚动 |
| 设备详情、通道、日志、拓扑页签 | 未实测 | 本轮未完成逐控件真实链路验收 |
| 车辆管理 `/device/vehicle` | 未实测 | monitor 宿主已补注册至 `DeviceVehicleView.vue`；待浏览器真实进入后确认 |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 本模块无 SPI 提供与消费 | - | - | @pages/device | 不支持 | 前端页面包不走 Java `ServiceProvider`；能力经 HTTP 契约对接后端，未发现模块内 SPI 索引消费面 |

## 4. 任务：已完成

- ~~设备资产加载失败三态收口~~（2026-12-14，证据：`DeviceView.vue` 提交 `d768e87e9`、定向 vue-tsc 基线对照无新增错误）
- ~~同步记录回调结果表迁移~~（2026-12-14，证据：`DeviceSyncRecordView.vue` 提交 `42fe4293d`；定向检查因重型队列认领失败未完成，浏览器逐控件复验仍在 §5）

## 5. 任务：进行中

- 设备资产与记录页生产级验收复跑（2026-12-14 开始，阻塞：共享 8848 与后端间歇不可达；下一步：稳定后复验失败重试、真实空态与筛选回读）
- 记录三页 P0 增强（2026-12-14 开始，阻塞：9223 验收 Chrome 反复被回收、8082 混装 jar 已修复待复验；下一步：折叠摘要/1000 条上限提示/设备名占位落地后浏览器复验）

## 6. 任务：未完成

- 设备详情、通道、日志、拓扑、车辆管理与视频预览未完成逐控件验收（原因：宿主路由已补齐但浏览器复验未完成；前置：稳定会话后逐项点击并回读）。

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`DeviceView.vue`、`DeviceVehiclePassView.vue`、`src/router/index.ts`、`src/api/deviceApi.ts`。
- 当前有效口径：设备列表失败时保留 `ReErrorBar` 与重试，台账计数显示“统计不可用”，不渲染“没有符合条件的设备”；真实空态仍显示可操作提示。
- 易踩坑：ReTable loader 失败不能以 total=0 冒充真实空数据；车辆管理包内路由存在不等于宿主可达。
- 最近一次大任务结论：过车记录 18 条与入场筛选至 9 条已实测；设备资产失败态已收口待浏览器复验。
