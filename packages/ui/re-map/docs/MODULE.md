模块：@repo/re-map｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/packages/ui/re-map｜构建：package.json｜最后更新：2026-12-21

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
| 颜色令牌化（样式层） | 支持 | 7 个 SFC（MapToolbar/LayerPanel/FlightLinePanel/OverviewMap/MarkerPanel/CoordinatePanel/TrackPlayer）共 140 处 hex/rgb 已改 koi 令牌，半透明用 `color-mix()`；`styleSheets` 遍历断言旧蓝命中 0；暗色下图标继承 `currentColor`（v-html 图标无 scoped 属性） |
| 瓦片加载状态与失败重试 | 支持 | `MapObject` 瓦片状态机（loading/ok/error + 12s 兜底）+ `retryBaseLayer()`；`index.vue` 底部状态条显示「底图加载失败（N 张）＋重试」，重试实测新增 36 个瓦片请求 |
| 图层面板跨底图源切换 | 支持 | 面板内「底图源」分段取自 `mapConfig` 真实键（高德/OSM/Google/BAIDU/天地图），选中即 `source-change` → `switchBaseLayer`；预览改本地色块，外链请求 0 |
| 绘制锚点（矩形/圆形） | 支持 | `startRectangle/startCircle` 不再预置地图中心锚点（传 `null`），首次点击即起点；实测 SW/NE 与鼠标落点逐一吻合 |
| `expose.getShapes()` | 支持 | 返回全部图形数组（原仅 `getShape(id)`） |
| 工具栏无障碍与键盘操作 | 支持 | 工具项 `role=button` + `aria-label` + `aria-pressed` + `tabindex`，Enter/Space 激活，方向键/Home/End 焦点遍历，收缩钮 `aria-expanded`；验收 8/8（`accept-remap-p1.mjs`） |
| 缩放/复位控件与缩放范围 | 支持 | 右上角三枚按钮（放大/缩小/复位，走 `zoomIn/zoomOut`）；props `minZoom`/`maxZoom`（watch 同步 `setZoomLimits`）；expose `fitBounds()` |
| 测距单一实例 | 支持 | 只有 `ToolbarObject.measureObj` 一份（组件层第二份已删），同屏只出一个「总距离」，双击不再留「0 米」段 |
| 键盘快捷键 | 支持 | `+`/`=` 放大、`-`/`_` 缩小、`Esc` 关面板并停用工具；输入框/文本域/下拉/contenteditable 内不劫持（P2 实测 11/11） |
| 全屏控件 | 支持 | 缩放控件组第 4 枚，对 `.sc-map` 根容器 `requestFullscreen`，`aria-pressed` 随 `fullscreenchange` 同步 |
| `maxBounds` 与聚合运行时配置 | 支持 | props `maxBounds`（watch→`setMaxBounds`）+ expose `setMaxBounds` / `setAggregationOptions` / `getAggregationOptions` |
| `tile-status` 事件 | 支持 | 广播 `{status,layerKey,loaded,errored,started}`，宿主可做统一错误兜底 |
| 海量点位（canvas 批量） | 支持 | `composables/BulkPointLayer.ts`：按色分组绘制、只画视口内、DPR 自适应、几何命中；1 万点 19.6ms、DOM 标记 0；expose `setBulkPoints/addBulkPoints/clearBulkPoints/setBulkPointClickListener` |
| 导出当前视口为 PNG | 支持（有边界） | `composables/MapExporter.ts` 重绘瓦片+SVG+点位；div 图标画成同色圆点、跨域瓦片污染 canvas 时如实返回 `canvas-tainted`（高德失败/天地图同源代理成功 1384×520） |
| 飞线批量装载 | 支持 | expose `setFlightLines(list)`：先 `map.clear()` + `drawFlightLines()` 再逐条 `addFlightLine`，3 条数据面板正好 3 行 |
| JS 默认色令牌化（composables/IconUtils/icon.ts） | 未实测 | 仍有字面量默认色（FlightLineObject 14 / LeafletTrackplayerObject 20 / IconUtils 20 / icon.ts 64 等），`types/shape.ts` 已完成；列为 P1 下一批 |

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
- ~~P0 增强：令牌化 / 瓦片失败反馈 / 面板内源切换 / 绘制锚点~~（2026-12-16，证据：`accept-remap-p0.mjs` 16/16，截图 `27-`~`31-`；工具栏激活态 `rgb(109,93,252)`、样式表旧蓝命中 0、失败状态条 + 重试新增 36 请求、面板内切天地图/高德、绘制锚点与鼠标落点吻合；回归 23/23 + 3/3 + 11/11）
- ~~P1 增强：工具栏 a11y / 缩放复位控件 / 测距去重 / fitBounds~~（2026-12-16，证据：`accept-remap-p1.mjs` 16/16，截图 `32-`~`34-`；17 项 role/aria-label、Enter 激活、方向键与 End 遍历、aria-expanded、zoom 11→12→11、复位回 39.9042/116.4074、fitBounds 中心 39.905、测距单标签且无「0 米」；回归 23/23）
- ~~P2 增强：快捷键 / 全屏 / maxBounds / 聚合运行时配置 / tile-status 事件~~（2026-12-17，证据：`accept-remap-p2.mjs` 11/11，截图 `35-`~`36-`；`+`/`-` 缩放、输入框内不劫持、Esc 关面板、全屏进入与退出、maxBounds 限制生效、聚合半径读回 20、`瓦片=ok:10/0`；回归 23/23 + 16/16 + 16/16）
- ~~P3 增强：canvas 万点批量 / 导出 PNG / 飞线批量装载~~（2026-12-17，证据：`accept-remap-p3a.mjs` 9/9 + `accept-remap-p3b.mjs` 4/4，截图 `37-`~`39-`；1 万点 19.6ms、DOM 标记 0、点击回传业务标识；跨域瓦片导出如实 `canvas-tainted`、同源代理导出 1384×520 tiles=14 且预览可解码；飞线装载 3 条后板正好 3 行）
- ~~离线 Worker 桥接消费方定向复验~~（2026-12-21，证据：`vue-tsc -p packages/ui/re-map/tsconfig.json` EXIT=0；联合类型修复落在 `@repo/utils`，本包消费链无新增诊断）

## 5. 任务：进行中

- 暂无

## 6. 任务：未完成

- JS 默认色令牌化（P1 下一批）：`composables/FlightLineObject`(14)、`LeafletTrackplayerObject`(20)、`GeoHashGridObject`(9)、`HeatmapObject`(8)、`HexagonGridObject`(4)、`GridManager`(4)、`ToolbarObject`(6)、`OverviewMapObject`(2)、`MeasureObject`(1)、`ShapeObject`(2)、`utils/IconUtils`(20)、`types/icon.ts`(64，图标 SVG 数据)、`examples/CoordTransformExample.vue`(4)、`types/flightline|heatmap`(约 6)。`utils/themeTokens.ts` 已提供 `readToken` / `withAlpha`（Canvas 不支持 `color-mix`，半透明必须换算成 rgba），按此逐个替换即可。
- 聚合交互只验到「放大 z14 后部分散开」，未逐级验全散动画与聚合点点击展开。
- `exportImage()` 已实现但有边界：div 图标在导出图里是同色圆点（HTML 栅格化需第三方库，本轮不引入）；跨域瓦片污染 canvas 时返回 `canvas-tainted` 而不是残缺图。
- 本机出口网络中断期间曾无法复跑「切回高德瓦片解码」与天地图真实出图两段；2026-12-17 网络恢复后已复跑通过（E4 decoded=18、天地图 36 张瓦片解码），报告 §2.2 / §5 已更新。

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`index.vue`（ReMap 组件：props/emits/defineExpose）、`composables/MapObject.ts`（Leaflet 底图工厂：高德/百度/Google/OSM/天地图）、`composables/ToolbarObject.ts`（工具状态机，以 `flightLine` 触发飞线）、`components/MapToolbar.vue`（`data-tool-id` + `.toolbar-collapse` 收缩钮）、`components/LayerPanel.vue`（同源 tile 切换）、`components/FlightLinePanel.vue`（Map/数组双口径兼容）。
- 当前有效口径：跨源切底图走 expose `switchBaseLayer(mapType, mapTile)`（图层面板只能切同源 tile）；天地图生产走后端代理 `{tileProxyBase=/geo/api}/v1/geo/tile-proxy/tianditu_{vec|cva|img|cia|ter|cta}/{z}/{x}/{y}`，tk 只在服务端 `geo.tianditu-token`，前端仅注入 `mapKey.TIANDITU` 时走官方 wmts 测试直连；Google 瓦片统一 `https://mt{s}.google.com/vt/lyrs=`；无默认 Leaflet zoom 控件，缩放走 expose `setZoom`。
- 易踩坑：①飞线面板触发 id 是 `flightLine` 不是 `flight-line`，handlers 必须两边都定义否则转发落空、面板恒不打开；②echarts 5.6 ESM 无 default 导出，`ol-echarts` 默认导入在 rolldown 下构建必失败，动态导入读 `?.default ?? module`，隔离宿主另把 echarts 别名到 CJS 全量包 dist/echarts.js；③飞线适配器返回数组、原生 getAllFlightLines 返回 Map，面板两边都要兼容；④测距总距离标签 class 是 `measure-total-label`（外层）/ `total-distance-label`（内层 html），同屏可能两份当前行，断言用 evaluate 读 textContent 全集，别用单个 locator innerText；⑤`ToolbarObject` 里删除模式的点击回调是 **OpenLayers 口径**（`evt.pixel` / `forEachFeatureAtPixel` / `getCoordinateFromPixel`），`L.Map` 下必抛 `TypeError` 并让删除恒失效，必须按 `typeof mapInstance.forEachFeatureAtPixel === 'function'` 早退；⑥标签/标记显隐必须**单一所有者**：ToolbarObject 与组件层各做一次反向调用会互相抵消，且停用后还会收到一次迟到的 `active=true` 把刚隐藏的显示回来（需按 ToolbarObject 当下状态收敛并延迟复同步）；⑦Leaflet 的 `permanent` tooltip 对 `closeTooltip`/`unbindTooltip`/`mapInstance.removeLayer` 都不响应，隐藏要「解绑 + 摘 DOM」，并用容器类 `.sc-map-labels-hidden` 从 UI 层兜底；⑧矩形/圆形绘制**不预置锚点**（`startRectangle(null)`），Leaflet.Editable 的 `RectangleEditor.onDrawingClick` 会把锚点挪到首次点击处，传 `mapCenter` 只会让点击前先出现一个地图中心的退化图形；⑨工具栏/面板样式必须只用 koi 令牌，因为组件常被嵌进 koi 宿主且在暗色主题下工作——`v-html` 注入的图标不携带 scoped 的 `data-v`，颜色规则必须写在非 scoped 块并让 SVG 继承 `currentColor`（否则图标自带 `fill` 在暗色下「黑压黑」）；⑩Canvas / Leaflet / OL 的样式不接受 `color-mix()`，半透明色要用 `utils/themeTokens.ts` 的 `withAlpha()` 把令牌换算成 `rgba()`；⑪**测距只能有一个 MeasureObject**：`ToolbarObject` 已持有并管理它（enable/disable/clear/destroy），组件层再 `new MeasureObject(...)` 会让两个实例同时监听地图点击，同屏画出两份点线标签；⑫双击结束测量前 `click` 会连发两次，同点位会产生 0 距离段与「0 米」标签，点击处理里必须忽略与上一点 <1m 的重复点击。
- 最近一次大任务结论：2026-12-15 隔离宿主逐控件验收 23/23；2026-12-16 完成五轮收口——①天地图真实出图 3/3（36 张瓦片解码），根因是 geo `GeoTileSources` 把图层名首字母当子域（`tv.tianditu.gov.cn` NXDOMAIN → `ConnectException` → 代理恒 502），后端改 `t{s}` + `t0~t7` 后四层全部 200；②删除模式 OL 专用分支在 `L.Map` 下必崩（`evt.pixel.join`），加 Leaflet 早退 + 显式 `enableDeleteMode` 后点选可真实删形（组件回读 `rectExists=false`）；③标签开关「首点空操作 / 二次关不掉」改为单一所有者 + 延迟复同步 + 解绑摘 DOM + 容器类兜底后，首点显示 2 个、再点可见归零；④P0 增强 16/16：7 个 SFC 共 140 处 hex/rgb 全改 koi 令牌（样式表旧蓝命中 0、暗色下图标改继承 `currentColor`）、瓦片状态机 + 失败提示与重试（重试新增 36 请求）、图层面板内建底图源切换 + 本地色块预览（外链请求 0）、矩形/圆形绘制锚点改为首次点击；⑤P1 增强 16/16：工具栏 a11y（role/aria-label/aria-pressed/tabindex/方向键/Enter）、右上角缩放复位控件 + `minZoom/maxZoom` props + `fitBounds()`、测距双实例合并为单一所有者（同屏只出一个「总距离」且无「0 米」段）；⑥P2 增强 11/11：`+`/`-`/`Esc` 快捷键（输入框内不劫持）、全屏按钮（`aria-pressed` 随真实全屏）、`maxBounds` 限制、聚合配置运行时读写、`tile-status` 事件外发；⑦P3 增强 13/13：Canvas 批量点（1 万点 19.6ms、DOM 0、几何命中）、导出 PNG（跨域如实 `canvas-tainted`、同源代理成功 1384×520、预览可解码）、飞线批量装载（3 条后面板正好 3 行）。正式全量复跑：23/23 + 3/3 + 13/13 + 16/16 + 16/16 + 11/11 + 13/13，39 张截图。报告 `06-设计系统与组件/ReMap二维地图/ReMap二维地图.md`。
