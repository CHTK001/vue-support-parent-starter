模块：@repo/re-map｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/packages/ui/re-map｜构建：package.json｜最后更新：2026-12-15

## 1. 模块说明

- 一句话定位：地图组件：ReMap（Leaflet + OpenLayers）（@repo/re-map，vue-support-parent-starter/packages/ui/re-map）
- 依赖方向：上游（本模块依赖）／下游（依赖本模块）
- 边界：归属本模块的业务／不归属（见规则.md R1/R2）
- 装配入口：包入口 ./index.ts；exports：.、./*
- 协作契约：提供 SPI：无；消费 SPI：无（ServiceProvider.of 命中 0 处）
- 协作契约（与相邻模块）：

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 包入口 ./index.ts | 支持 | package.json 入口（./index.ts） |
| Leaflet 底图矩阵（高德/百度/Google/OSM/天地图，Google https） | 支持 | `composables/MapObject.ts` initBaseLayers + createTiandituTileLayer；天地图生产走后端代理 `{tileProxyBase}/v1/geo/tile-proxy/tianditu_{layer}/{z}/{x}/{y}` 不拼 tk；coord.portal.test 4/4 |
| 跨源切底图 `switchBaseLayer/getBaseLayer`（图层面板只能切同源 tile） | 支持 | `index.vue` defineExpose，与面板同一 switchBaseLayer 链路，成功发 layer-change；隔离宿主浏览器验收 23/23 |
| 工具栏全项（测距/坐标/鹰眼/图层/删除/标记显隐/标签/聚合/五种绘制/轨迹/网格子菜单/热力图/飞线） | 支持 | types/toolbar.ts DEFAULT_TOOLBAR_CONFIG；逐控件真点回读 23/23，报告 `06-设计系统与组件/ReMap二维地图/ReMap二维地图.md` |
| 飞线面板（flightLine 处理器 + 适配器数组口径） | 支持 | index.vue handlers 补 flightLine 直接设显隐；FlightLinePanel 兼容 Map/数组；echarts 动态导入 default 互操作；同报告 §3 |
| 天地图真实瓦片出图 | 未实测 | 瓦片源本身可达：curl 与独立 JDK 探针（含 geo target/lib 全量）直连均 `200 image/png 28470`；但 geo 服务内同一 URL 恒 `502`（日志 `ConnectException`，`jcmd VM.system_properties` 无 proxy 属性），属服务内 JVM 出线问题，非前端链路缺陷；前端请求链 36 次命中代理且不带 tk 已实测 |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | @repo/re-map | 不支持 | 扫描依据：前端包源码 0 个文件内 @Spi/ServiceProvider 命中 0 处、无 META-INF/extensions 索引；本模块无 SPI 提供与消费 |

## 4. 任务：已完成

- ~~功能矩阵与 SPI 矩阵扫描填充~~（2026-12-14，证据：源码扫描 SPI 索引/@Spi/端点/依赖，汇总 temp/module-fill-report.txt；gen-module-docs -Verify）
- ~~ReMap（Leaflet）生产级浏览器验收 + 天地图图层/跨源切换/飞线面板修复~~（2026-12-15，证据：隔离宿主真点 23/23、19 张截图、coord.portal.test 4/4；报告 `06-设计系统与组件/ReMap二维地图/ReMap二维地图.md`；天地图真实瓦片出图未实测见 §6）

## 5. 任务：进行中

- 暂无

## 6. 任务：未完成

- 天地图真实瓦片出图未实测（2026-12-15 定因：源站可达——`curl` 直连带浏览器 UA/Referer 与独立 JDK 探针（classpath 含 geo `target/lib/*`）均 `200 image/png 28470`，t0~t7 八个子域全通；但 geo 服务进程内同一 URL 恒 `502`，日志 `ConnectException`、`jcmd VM.system_properties` 无 `proxy/useSystemProxies/preferIPv*` 属性，配 `geo.proxy` 亦无效。属服务内 JVM 出线未定因，需在部署机（194）复验后再截图）。

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`index.vue`（ReMap 组件：props/emits/defineExpose）、`composables/MapObject.ts`（Leaflet 底图工厂：高德/百度/Google/OSM/天地图）、`composables/ToolbarObject.ts`（工具状态机，以 `flightLine` 触发飞线）、`components/MapToolbar.vue`（`data-tool-id` + `.toolbar-collapse` 收缩钮）、`components/LayerPanel.vue`（同源 tile 切换）、`components/FlightLinePanel.vue`（Map/数组双口径兼容）。
- 当前有效口径：跨源切底图走 expose `switchBaseLayer(mapType, mapTile)`（图层面板只能切同源 tile）；天地图生产走后端代理 `{tileProxyBase=/geo/api}/v1/geo/tile-proxy/tianditu_{vec|cva|img|cia|ter|cta}/{z}/{x}/{y}`，tk 只在服务端 `geo.tianditu-token`，前端仅注入 `mapKey.TIANDITU` 时走官方 wmts 测试直连；Google 瓦片统一 `https://mt{s}.google.com/vt/lyrs=`；无默认 Leaflet zoom 控件，缩放走 expose `setZoom`。
- 易踩坑：①飞线面板触发 id 是 `flightLine` 不是 `flight-line`，handlers 必须两边都定义否则转发落空、面板恒不打开；②echarts 5.6 ESM 无 default 导出，`ol-echarts` 默认导入在 rolldown 下构建必失败，动态导入读 `?.default ?? module`，隔离宿主另把 echarts 别名到 CJS 全量包 dist/echarts.js；③飞线适配器返回数组、原生 getAllFlightLines 返回 Map，面板两边都要兼容；④测距总距离标签 class 是 `measure-total-label`（外层）/ `total-distance-label`（内层 html），同屏可能两份当前行，断言用 evaluate 读 textContent 全集，别用单个 locator innerText。
- 最近一次大任务结论：2026-12-15 隔离宿主逐控件验收 23/23（构建产物同命令起停），修复飞线面板永不打开、跨源切换无 API、天地图图层未实例化、echarts 互操作、飞线适配器口径、Google https 对齐；报告 `06-设计系统与组件/ReMap二维地图/ReMap二维地图.md`。天地图真实瓦片出图仍未实测：源站与独立 JVM 探针均 200，唯 geo 服务进程内取图 502（`ConnectException`），故障点在服务内出线而非前端，见 §6。
