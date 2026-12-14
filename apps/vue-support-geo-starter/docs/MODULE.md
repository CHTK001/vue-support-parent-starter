模块：vue-support-geo-starter｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/apps/vue-support-geo-starter｜构建：package.json｜最后更新：2026-12-14

## 1. 模块说明

- 一句话定位：GeoDownloader Web 版独立入口（Leaflet 地图选区 + 影像/高程/历史影像/3D Tiles/MVT/OSM 矢量下载），单页应用，经 `@repo/app` 的 `createContextApp` 同一行装配进 PC 壳。
- 依赖方向：上游依赖 `element-plus`、`@repo/ui`（Re* 全局组件，经 `main.ts` 的 `GEO_RE_COMPONENTS` + `uiExplicitAliases` 装配）、`@repo/core`、`@repo/app`；下游无（独立应用，不被其它宿主依赖）。后端经 vite 代理 `/geo/api -> GEO_API_TARGET`（默认本机 18171）。
- 边界：归本模块的是地图选区交互、下载面板与前端展示；不归本模块的是下载执行、后端任务与数据落盘（归 spring 侧 geo 后端）。见规则.md R1/R2：前端只调后端契约，不得把后端业务规则搬进页面。
- 装配入口：`src/main.ts`（`installSinglePage`：ElementPlus + 全局图标 + 指令 + SVG sprite）、`vite.config.ts`（`createVite`，端口 8095）。
- 协作契约（与相邻模块）：与 `@repo/ui` 共享 Re* 组件契约（按钮统一走 `ReButton`，操作列走 square）；与后端只经 `/geo/api` 契约。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 地图选区工具栏（矩形/多边形/清除） | 支持 | `src/components/GeoMap.vue`（2026-12-14 已迁 `ReButton layout="square"` + `tip`，原 `el-button-group` 已删） |
| 底图切换（高德/OSM/高德影像） | 支持 | `GeoMap.vue` `switchBaseLayer`；图标 `MapLocation/Location/Picture` 经 element-plus 图标包核实存在 |
| 手动四至输入与应用 | 支持 | `GeoMap.vue` `manualBounds` + `applyManualBounds` |
| 下载任务列表与行操作（暂停/继续/取消/部分导出/删除） | 支持 | `src/views/Tasks.vue` 行内操作已迁 `ReButton layout="square"`（2026-12-14） |
| 历史记录与金字塔构建 | 支持 | `src/views/History.vue` 行操作已迁 square；分页仍 `el-pagination`（与 ReTable `pagination=false` 先例一致） |
| 系统设置保存/重置 | 支持 | `src/views/Settings.vue`（2026-12-14 迁 `ReButton`） |
| 各下载面板动作按钮（估算/探测/分析/下载） | 支持 | `src/components/panels/*.vue`（2026-12-14 全迁 `ReButton`，`.panel-actions` 选择器同步 `rs-btn`） |
| 真实下载链路（后端执行） | 未实测 | 本轮未起 geo 后端（18171 缺省无人监听）；页面文案与面板按钮已静态核对 |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 本模块为前端应用，不提供也不消费后端 `ServiceProvider` SPI（无 `META-INF/extensions` 索引、无 `@Spi` 实现） | - | - | vue-support-geo-starter | 不支持 | grep 证据：`apps/vue-support-geo-starter/src` 无 `META-INF/extensions`、无 `@Spi(`；后端能力一律走 HTTP 契约 `/geo/api` |

## 4. 任务：已完成

- ~~全 app `el-button`/`el-button-group` 收敛到 `ReButton`（38 处）~~（2026-12-14，证据：`rg "<el-button" apps/vue-support-geo-starter/src` 归零；图标名经 `@element-plus/icons-vue` 包核实；`vue-tsc` 触及文件 0 新增错误）
- ~~操作列行内链接按钮改 `ReButton layout="square" + icon + tip`~~（2026-12-14，证据：`Tasks.vue`/`History.vue` 行操作改后 `rg "<el-button link"` 归零）

## 5. 任务：进行中

- geo 后端真链路验收（2026-12-14 开始；阻塞：缺省后端 18171 无人监听，需先起后端或给 `GEO_API_TARGET`；下一步：起后端后真点下载并断言任务状态）

## 6. 任务：未完成

- 页面其余直用 Element 组件（el-input/el-select/el-alert/el-pagination 等）是否统一迁 Re 体系待定（原因：本轮只收敛按钮面；前置：先定该 app 是否跟随全站 Re 口径）
- 功能矩阵其余行待扫端点后逐行填依据（原因：模块文档 2026-12-14 新建；前置：后端契约清单）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`src/main.ts`（`installSinglePage` + `GEO_RE_COMPONENTS` 全局 Re 注册）、`src/components/GeoMap.vue`（地图与工具栏）、`src/views/Tasks.vue`/`History.vue`/`Settings.vue`、`src/components/panels/*.vue`（各下载面板）。
- 当前有效口径：按钮一律 `ReButton`（行内操作 `layout="square" + icon + tip + aria-label`，写操作 `type` 区分，操作列宽按枚数固定）；分组按钮组用原生 `<div role="group">` + 相邻 `-1px` 拼接，不用 `ReButtonGroup`（其语义是单选分段，与多操作组不同）；图标名必须先查 `@element-plus/icons-vue` 包（kebab 文件名对应 PascalCase，如 `MapLocation`/`VideoPause`，`Globe` 不存在）。
- 易踩坑：`GEO_API_TARGET` 缺省指向没人监听的 18171 时，dev 代理可能回合法空 JSON 冒充无数据；`ReButton` 在本 app 是全局注册（`installSinglePage` + ui 别名），新 `.vue` 可直接用标签，不必逐文件 import（与 monitor 验收页显式导入口径不同，勿混记）。
- 最近一次大任务结论：2026-12-14 按钮面全量收敛完成（38 处 `el-button` → `ReButton`，`rg` 归零）；真链路未验（后端未起）。
