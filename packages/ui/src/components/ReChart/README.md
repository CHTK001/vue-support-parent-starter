# ReChart 统一图表组件

热力图、上下文窗口、Router 拓扑和其他图表统一通过 `@repo/ui/re-charts` 使用。
源码仅保留 `ReChart/` 一个目录。`@repo/ui/re-chart` 与 `@repo/ui/re-charts`
复用同一个组件、类型及主题实现，`ReCharts` 是兼容注册名称。
公共组件只接收展示数据，不访问业务接口，不判断路由策略或权限。

效果通过 `apps/vue-support-template-starter` 的「图表与骨架屏」页面实时查看，
路径 `/template/charts`。文档不保存效果图文件。

## 引入与安装

推荐局部引入，按用量加载：

```vue
<script setup lang="ts">
import ReCharts from '@repo/ui/re-charts'
</script>

<template>
  <ReCharts type="bar" :option="{
    xAxis: { type: 'category', data: ['周一', '周二', '周三'] },
    yAxis: { type: 'value' },
    series: [{ type: 'bar', data: [120, 200, 150] }],
  }" height="280px" />
</template>
```

也可在应用已有安装阶段注册（挂载前执行）：

```ts
import { installUi } from '@repo/ui'
await installUi(app, { components: ['ReCharts'] })
```

只注册该组件时可以 `import { install } from '@repo/ui/re-charts'`，
再 `await install.install(app)`。两种安装方式都注册异步外壳，首次渲染才加载实现。
无需同时安装 `ReChart` 和 `ReCharts`；历史页面可以继续使用旧名。

## 各组件说明与在线示例

每份说明含小例子、参数、交互与约束；动态效果在模板应用中查看。

| 组件 | 选择方式 | 说明 |
| --- | --- | --- |
| [Heatmap](./docs/Heatmap/readme.md) | `type="heatmap"` | 分类点阵或 ECharts 数值热力图 |
| [ContextWindowChart](./docs/ContextWindowChart/readme.md) | `type="context"` | 面积、点阵、水位三种画法 |
| [TopologyChart](./docs/TopologyChart/readme.md) | `type="topology"` | 分组节点、图标、线路动画与展开收起 |
| [ECharts 图表](./docs/ECharts/readme.md) | `line/area/bar/pie/donut/radar/funnel/scatter/gauge/sankey/custom` | 通用数值图表 |
| [AtlasChart](./docs/AtlasChart/readme.md) | `type="atlas"` | 关系星图 |
| [OrbitChart](./docs/OrbitChart/readme.md) | `type="orbit"` | 覆盖率轨道 |
| [IntegrationsChart](./docs/IntegrationsChart/readme.md) | `type="integrations"` | 集成环：双向旋转的图标轨道 + 中心脉冲，悬停/选中牵连线 |
| [MatrixChart](./docs/MatrixChart/readme.md) | `type="matrix"` | 行列强度矩阵 |
| [RaceChart](./docs/RaceChart/readme.md) | `type="race"` | 多帧条形竞速 |
| [MultiplesChart](./docs/MultiplesChart/readme.md) | `type="multiples"` | 小型多指标：共享十字准线的纵向迷你趋势行 |
| [TreemapChart](./TreemapChart.vue) | `type="treemap"` | 矩形树图：面积 = 数值，点击下钻 + 面包屑 |
| [IsometricChart](./docs/IsometricChart/readme.md) | `type="isometric"` | 立体柱图：等距投影的行 × 列柱矩阵，口径切换 + 行列联动 |
| [D3Chart](./docs/D3Chart/readme.md) | `type="sankey" engine="d3"` | SVG 桑基图 |
| [ReChartFlow](./docs/ReChartFlow/readme.md) | `type="flow"` | G6 树形流线图 |
| [ContextModeIcon](./docs/ContextModeIcon/readme.md) | 命名导出 | 上下文切换图标 |

底层 [ReEcharts](../ReEcharts/readme.md) 和路由骨架屏的
[小鸟 / 熊猫](../../../../theme/src/themes/koi/layouts/components/Main/components/RouteSkeletonCritter/readme.md)
也有独立说明。骨架动物属于主题布局，不作为图表 `type`。

## 公共参数

类型全部由 `ReChartProps` 导出，同时作为运行时 props 的唯一声明。

| 参数 | 类型 | 默认值 / 作用 |
| --- | --- | --- |
| `type` | `ReChartType` | `line`，见上表 |
| `engine` | `echarts \| d3` | `echarts`；D3 只支持桑基；flow 固定 G6，内置面板忽略此项 |
| `height` / `width` | `string` | `100%`；建议传确定高度，父级无高度时百分比不能撑开画布 |
| `theme` | `light \| dark` | `light`；ECharts 主题需由宿主传入，DOM 图表配色读取系统令牌 |
| `autoResize` | `boolean` | `true`，ECharts 自动跟随容器调整 |
| `notMerge` | `boolean` | `false`，ECharts 更新时是否完全替换旧配置 |
| `option` | `EChartsOption` | 无；优先于简版数值配置，顶层浅合并默认配置 |
| `categories` / `values` | `string[]` / `number[] \| number[][]` | 无；简版系列数据，见 ECharts 说明 |
| `series` / `name` | `ChartSimpleSeries` / `string` | 无；简版系列和名称 |
| `sankey` | `ReChartSankeyData` | 无，桑基节点和连线 |
| `data` | `ReChartFlowData \| ReChartFlowNode` | 无，G6 树数据 |
| `indent` / `collapseDepth` | `number` | 子组件默认 `300` / `2`，G6 缩进和折叠深度 |
| `topology` | `ReChartTopologyData` | 无，拓扑数据 |
| `topologyMotion` | `{ enabled?: boolean; duration?: number }` | 松鼠往返动画；默认开启，周期 7 秒 |
| `contextWindow` | `ReChartContextData` | 无，上下文快照；heatmap 同时收到此值时优先渲染分类点阵 |
| `contextMode` | `area \| dots \| gauge` | `area`；heatmap 分类模式强制 `dots` |
| `contextChrome` | `boolean` | `true`，显示上下文头部、统计、图例 |
| `contextClickToExpand` | `boolean` | `true`，点击切片展开明细；关闭后切片不触发点击事件 |
| `atlas` / `orbit` / `matrix` / `race` / `treemap` / `integrations` | 对应 `ReChart*Data` | 无，各自类型的数据 |
| `zoomable` | `boolean` | `false`，星图缩放控件 |
| `raceChrome` / `raceAutoplay` | `boolean` | 均为 `true`，竞速控制条和自动播放 |
| `views` | `ViewPane[]` | `[]`，多视图配置 |
| `activeViewKey` | `string` | 首项；更新该值会同步切换，点击后通过事件回传 |
| `engineSelector` | `boolean` | `false`，普通图表的引擎切换栏；仅桑基适合切换 ECharts / D3 |
| `minHeight` | `string` | `auto`，异步引擎加载容器最小高度 |

## 事件、插槽与实例方法

| 事件 | 载荷 | 范围 |
| --- | --- | --- |
| `ready` | `{ engine: 'echarts', instance }` | 普通 ECharts 分支初始化后；不包含内置 race、D3、G6 |
| `click` / `mouseover` / `mouseout` | `ECElementEvent` | 普通 ECharts 分支 |
| `globalout` | 无 | 指针移出整个 ECharts 画布 |
| `context-mode-change` | `ContextViewMode` | 上下文内部切换画法，可用于写回 `contextMode` |
| `context-click` | `ContextSlice` | 上下文切片点击 |
| `view-change` | `{ key, type }` | 多视图切换 |
| `select` | `ReChartSelectPayload` | atlas/orbit/integrations/matrix/race/treemap；带 `type` 和对应 id、行列 key，树图另带 `node` / `path` / `depth` / `drill` |

| 插槽 | 参数 | 作用 |
| --- | --- | --- |
| `topology-icon` | `{ node: TopologyNode }` | 节点品牌或业务图标，包含子节点 |
| `topology-node` / `topology-child` / `topology-node-footer` | 见拓扑文档 | 节点、组内子节点与附加内容 |
| `topology-header` / `topology-footer` / `topology-legend` / `topology-empty` / `topology-column-title` | 见拓扑文档 | 头尾、图例、空态与列标题 |
| `topology-edge` / `topology-edge-label` / `topology-courier` / `topology-packet` | 见拓扑文档 | SVG 连线、文字、搬运形象和数据包 |
| `loading` | 无 | D3 / G6 加载过程的自定义内容 |
| `error` | `{ error, retry }` | 异步模块加载失败；可提供重试按钮 |

模板 ref 暴露 `getInstance()`、`resize()`、`getEngine()`、`getType()`、`switchView(key)`。
`getInstance()` / `resize()` 只操作普通 ECharts 分支，其他分支返回空值或无操作。
`getEngine()` 返回门面的引擎配置，不能用于判断自绘面板或 G6 的实际渲染器。
竞速子组件自身的 `play/seek/pause` 不由门面 ref 透传；可使用自带播放控件。

## 多视图

```vue
<script setup lang="ts">
import ReCharts, { type ViewPane } from '@repo/ui/re-charts'
const views: ViewPane[] = [
  { key: 'context', label: '上下文', type: 'context',
    data: { used: 30, total: 100, slices: [{ key: 'p', label: '提示词', tokens: 30, kind: 'prompt' }] } },
  { key: 'route', label: '链路', type: 'topology',
    data: { nodes: [{ id: 'client', label: '客户端' }], edges: [] } },
]
</script>
<template><ReCharts :views="views" height="320px" /></template>
```

每个视图的 `data` 要符合**该视图自己的** `type` 契约，不要求不同图表使用同一形状。
可用 `transform(raw)` 显式转换接口快照，转换失败或形状不符显示空态并告警。
ECharts 视图使用 `options: { option }`，数值热力图不要把数值数组放进 `views[].data`
（该位置的 heatmap 契约用于上下文快照）。
`options` 目前只覆盖 ECharts 的 option/简版系列/notMerge/engine 和 G6 的 data/indent/collapseDepth；
尺寸、主题及内置面板配置放在门面 props。图标可通过 `markRaw` 包装后传给 `icon`。

## 主题与页面约束

- 应用使用现有 koi 主题装配，分类色唯一来源为 `packages/theme/src/styles/tokens.css` 的 `--chart-context-*`。
- 页面自定义颜色也使用系统令牌。DOM 画布支持 CSS 变量；ECharts 的自定义 option 应先把令牌解析成实际颜色。
- 页面只把后端快照映射为契约；组件不计算额度、渠道启用状态、权限或归属。
- 为可滚动拓扑保留容器宽度；嵌入卡片时使用组件自己的间距和布局 `gap`，避免双层内边距。
- 模板应用使用本地示例数据，不代表真实渠道连接或业务验证结果。
- 完整数据结构及更多配置例子见 [reference.md](docs/reference.md)。
