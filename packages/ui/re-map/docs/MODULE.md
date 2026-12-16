模块：@repo/re-map｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/packages/ui/re-map｜构建：package.json｜最后更新：2026-12-16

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
| 天地图真实瓦片出图 | 支持 | 前端经本机 geo 代理取图：36 张瓦片真实解码 256×256（`20-tianditu-real.png`，中文地名清晰），URL 不含 tk；后端四层字节证据 `tianditu_vec` 200 png 28470 / `cva` 4118 / `img` 22704 / `cia` 16639。前置缺陷：geo `GeoTileSources` 子域拼错（`tv.tianditu.gov.cn` NXDOMAIN）已于 2026-12-16 修复 |
| Google 底图真实出图 | 支持 | 切 `MapType.GOOGLE` 后本机实测 18 张瓦片解码（`21-google-basemap.png`，中英双语地名 + `© Google Maps`）；切回高德同样 18 张解码（`22-gaode-back.png`） |
| 标签开关（显示 / 隐藏） | 支持 | 单一所有者收在组件层（按 ToolbarObject 当下状态收敛 + 0/300/800ms 复同步），`hideAllLabels` 解绑+移除图层+摘 DOM，容器类 `.sc-map-labels-hidden` 兜底；实测首点显示 2 个、再点可见归零 |
| 标记聚合渲染与交互 | 支持 | 7 个近邻点开启聚合出现 `.marker-cluster`（球内 7）；点击不崩，放大 z14 后单点 1→3 部分散开（80px 半径内仍在聚合） |
| 删除模式点选删除（Leaflet） | 支持 | `activateDeleteMode` 的 OL 专用分支加 Leaflet 早退 + 显式 `enableDeleteMode`；实测点选矩形后组件回读 `rectExists=false` |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | @repo/re-map | 不支持 | 扫描依据：前端包源码 0 个文件内 @Spi/ServiceProvider 命中 0 处、无 META-INF/extensions 索引；本模块无 SPI 提供与消费 |

## 4. 任务：已完成

- ~~功能矩阵与 SPI 矩阵扫描填充~~（2026-12-14，证据：源码扫描 SPI 索引/@Spi/端点/依赖，汇总 temp/module-fill-report.txt；gen-module-docs -Verify）
- ~~ReMap（Leaflet）生产级浏览器验收 + 天地图图层/跨源切换/飞线面板修复~~（2026-12-15，证据：隔离宿主真点 23/23、19 张截图、coord.portal.test 4/4；报告 `06-设计系统与组件/ReMap二维地图/ReMap二维地图.md`）
- ~~天地图真实瓦片出图补验（含后端子域缺陷修复）~~（2026-12-16，证据：geo `GeoTileSources.makeTianditu` 由 `tv/ti/tc/tt` 字母子域改 `t{s}` + `t0~t7` 并修正 WMTS 大写键；四层瓦片 200、浏览器 36 张瓦片解码 256×256；补验 3/3，报告同 §2.1/§3-7）
- ~~底图/标签/聚合补验 + 删除模式崩溃修复~~（2026-12-16，证据：补验 8/8；Google 18 张瓦片解码、切回高德恢复、标签首点显示 2 个、聚合球计数 7；删除模式 `evt.pixel.join` TypeError 与 OL 专用分支已加 Leaflet 早退；报告同 §2.2/§3-8/§3-9）
- ~~删除真删 + 标签隐藏收口 + 聚合交互（正式全量复跑）~~（2026-12-16，证据：主流转 23/23、天地图 3/3（36 张瓦片解码）、底图/删除/标签/聚合 11/11，共 26 张截图；删除点选后 `rectExists=false`、标签再点可见归零、聚合点点击不崩且 z14 部分散开；报告 `06-设计系统与组件/ReMap二维地图`）

## 5. 任务：进行中

- 暂无

## 6. 任务：未完成

- 暂无（2026-12-16 删除真删与标签隐藏均已修复并复验通过，旧未完成项作废）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`index.vue`（ReMap 组件：props/emits/defineExpose）、`composables/MapObject.ts`（Leaflet 底图工厂：高德/百度/Google/OSM/天地图）、`composables/ToolbarObject.ts`（工具状态机，以 `flightLine` 触发飞线）、`components/MapToolbar.vue`（`data-tool-id` + `.toolbar-collapse` 收缩钮）、`components/LayerPanel.vue`（同源 tile 切换）、`components/FlightLinePanel.vue`（Map/数组双口径兼容）。
- 当前有效口径：跨源切底图走 expose `switchBaseLayer(mapType, mapTile)`（图层面板只能切同源 tile）；天地图生产走后端代理 `{tileProxyBase=/geo/api}/v1/geo/tile-proxy/tianditu_{vec|cva|img|cia|ter|cta}/{z}/{x}/{y}`，tk 只在服务端 `geo.tianditu-token`，前端仅注入 `mapKey.TIANDITU` 时走官方 wmts 测试直连；Google 瓦片统一 `https://mt{s}.google.com/vt/lyrs=`；无默认 Leaflet zoom 控件，缩放走 expose `setZoom`。
- 易踩坑：①飞线面板触发 id 是 `flightLine` 不是 `flight-line`，handlers 必须两边都定义否则转发落空、面板恒不打开；②echarts 5.6 ESM 无 default 导出，`ol-echarts` 默认导入在 rolldown 下构建必失败，动态导入读 `?.default ?? module`，隔离宿主另把 echarts 别名到 CJS 全量包 dist/echarts.js；③飞线适配器返回数组、原生 getAllFlightLines 返回 Map，面板两边都要兼容；④测距总距离标签 class 是 `measure-total-label`（外层）/ `total-distance-label`（内层 html），同屏可能两份当前行，断言用 evaluate 读 textContent 全集，别用单个 locator innerText；⑤`ToolbarObject` 里删除模式的点击回调是 **OpenLayers 口径**（`evt.pixel` / `forEachFeatureAtPixel` / `getCoordinateFromPixel`），`L.Map` 下必抛 `TypeError` 并让删除恒失效，必须按 `typeof mapInstance.forEachFeatureAtPixel === 'function'` 早退；⑥标签/标记显隐必须**单一所有者**：ToolbarObject 与组件层各做一次反向调用会互相抵消，且停用后还会收到一次迟到的 `active=true` 把刚隐藏的显示回来（需按 ToolbarObject 当下状态收敛并延迟复同步）；⑦Leaflet 的 `permanent` tooltip 对 `closeTooltip`/`unbindTooltip`/`mapInstance.removeLayer` 都不响应，隐藏要「解绑 + 摘 DOM」，并用容器类 `.sc-map-labels-hidden` 从 UI 层兜底；⑧矩形绘制工具以**地图中心**为锚点（`startRectangle(mapCenter)`），拖拽不会提交图形。
- 最近一次大任务结论：2026-12-15 隔离宿主逐控件验收 23/23；2026-12-16 完成三轮收口——①天地图真实出图 3/3（36 张瓦片解码），根因是 geo `GeoTileSources` 把图层名首字母当子域（`tv.tianditu.gov.cn` NXDOMAIN → `ConnectException` → 代理恒 502），后端改 `t{s}` + `t0~t7` 后四层全部 200；②删除模式 OL 专用分支在 `L.Map` 下必崩（`evt.pixel.join`），加 Leaflet 早退 + 显式 `enableDeleteMode` 后点选可真实删形（组件回读 `rectExists=false`）；③标签开关「首点空操作 / 二次关不掉」由 `hasLabels` 误读 `L.Marker.title`、双实现反向调用、迟到 `active=true` 事件与 permanent tooltip 不响应 Leaflet API 共同造成，改为单一所有者 + 延迟复同步 + 解绑摘 DOM + 容器类兜底后，首点显示 2 个、再点可见归零。正式全量复跑：23/23 + 3/3 + 11/11，26 张截图。报告 `06-设计系统与组件/ReMap二维地图/ReMap二维地图.md`。
