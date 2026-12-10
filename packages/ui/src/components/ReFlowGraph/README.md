# ReFlowGraph 流程设计器组件（BaklavaJS / SVG.js / X6 / Three.js 2.5D）

面向"设计器"而非"查看器"的流程编排组件，业务数据与交互由 `FlowGraphData` 和统一 API 驱动，
组件本身不认识行业业务字段。节点采用 216×64 横向卡片（判断类节点为 96×96 菱形），
连线按语义着色并正交布线；四种内核共用这些数据与规则。

- 内核可由 `engine="svg" | "x6" | "25d" | "baklava"` 选择，**默认 `baklava`**。
  SVG.js 实现在 `internals/engine-svg.ts`（原生 SVG 自绘，不绑第三方主题、体积最轻），
  X6 在 `internals/engine.ts`，Three.js 2.5D 在 `internals/engine-25d.ts`，
  BaklavaJS 在 `internals/engine-baklava.ts`；四者通过同一 `FlowGraphEngine` 契约提供画布能力。
  非缺省内核在选择后才动态加载，不增加默认 BaklavaJS 页面启动时的模块负担。
  若所选内核加载或初始化失败，保留现有内核；首次启动时回退到缺省内核，并触发 `engine-error` 事件。
- 节点：SVG.js 内核直接绘制 `<rect>` / `<polygon>` + `<text>` + 端口圆点（全走 koi 令牌），
  X6 使用 `@antv/x6-vue-shape` 与 `internals/FlowNodeCard.vue`，2.5D 使用内置 Canvas 卡片。
  各内核都从 `FlowNode` 与 `nodeTypes` 取得共享数据。
- 连线：SVG.js 自绘正交圆角折线与三角箭头，X6 注册 `flow-edge` 图形，2.5D 使用 Three.js 几何体；
  各内核共用连线数据、语义颜色、传递状态和端口规则，新增连线语义无需新增图形类型。
- 图标：`internals/icons.ts` 收录采集/调度平台常用语义图标，未命中的 type 走 `DEFAULT_FLOW_ICON`。
- 方向规则：`internals/dagRules.ts` 的 `isDagTerminalAllowed` 是零内核依赖的纯函数
  （top 只作入边、bottom 只作出边），`engine.ts` 只做接线，便于脱离画布单测。
- SVG.js 内核的样式表由 `engine-svg.ts` 在首次实例化时注入（`id="re-flow-svg-engine-style"`），
  类名统一 `flow-svg-*` 前缀，不自带任何颜色字面量——全部引用 koi 变量，明暗主题自动跟随。

## 视觉规范（koi 令牌）

- 外壳：`--radius-xl` 圆角 + `--shadow-sm`，工具条/对齐条/右键菜单为半透明玻璃底（`color-mix` + `backdrop-filter`）。
- 画布：点阵底纹由 X6 grid 绘制，细点取 `--border-subtle`、每 4 格补 `--border-default`。
- 节点卡片（`internals/FlowNodeCard.vue`）：13px 圆角，表面色 + 1px 细环（`box-shadow` 画，不吃盒模型）；
  左侧 30px 图标磁贴用节点类型色实底 + 白字图标；右上角状态环（待机空心 / 执行中转圈 / 完成对勾 / 异常感叹号），
  执行中额外一道 `--brand-500` 流光与轻投影。
- 角标与状态文本：`flowData.presentation.badges` 渲染成 10px 胶囊（最多两个）；`stateText` 走等宽胶囊第二行，
  卡片高度由引擎自动补 18px。
- 连线：语义色 + 1.6px 圆头描边；回放命中的边走 `--brand-500` 流动虚线 + 同色柔光，其余边在 `flow-edge-focus` 下压暗。
- SVG.js 画布：点阵底纹用 `<pattern>`（`--border-subtle`），节点卡片是 `<rect rx=13>` + 图标磁贴 + 两行 `<text>`，
  菱形判断节点是 `<polygon>`，连线是正交圆角 `<path>` + 三角箭头；全部元素可直接用 `flow-svg-*` 类名覆盖。
- 2.5D 卡片：同一套圆角、图标磁贴与右上角状态环（Canvas 贴图绘制），切换内核后观感一致。
- 动效统一吃 `--duration-*` / `--ease-out`，并遵守 `prefers-reduced-motion`（转圈、流光、虚线流动全部停用）。

## X6 内核与官方 DAG 实践的差异

以下表格说明 X6 的对应实现方式；SVG.js 与 2.5D 分别以原生 SVG / Three.js 实现相同的常用交互，
不依赖 X6 的端口组、连接器或框选插件。

对齐的部分：节点走框架组件渲染 + `ports.groups`、216×64 卡片、`mousewheel` 缩放区间
（0.5–1.5）、`connecting.snap`、拖拽中虚线预览边、`magnetAdsorbed` 高亮
（青色 4px 描边 + 补 fill）、`Selection` 的 `rubberNode` / `rubberEdge`。

有一处「行为对齐、实现方式必须改」：官方在 `edge:connected` 里直接清 `strokeDasharray`
抹掉预览虚线。本组件的虚线有第二重语义（`transfer: false` = 不传递变量，本就该虚线），
无脑清会把它们误改成实线，因此改成按语义整体重绘。**这里必须由 `flowEdgeAttrs` 返回
空串 `""` 而不能返回 `undefined`** —— X6 的 `setAttrs` 是深合并，`undefined` 的键删不掉
已有的值，实测后果是每条新连的线都残留一段 `5 5` 预览虚线。

有意偏离的五处及理由：

| 项            | 官方                          | 本组件                       | 理由                                                                                       |
| ------------- | ----------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------ |
| 方向约束      | `validateMagnet` 禁 top 磁吸  | `validateConnection` 调纯函数 | 官方靠 `anchor:'center'` 让连线不落端口，照抄会禁掉 `bottom→top` 的正常落点                 |
| 平移手势      | `panning.eventTypes:左键`     | 左键拖动空白区               | 不按修饰键即可平移，Shift 框选时平移让位                                                   |
| 框选修饰键    | `rubberband.modifiers:'shift'` | Shift＋左键拖动框选，只读关闭 | 编辑时 Shift＋左键拖动框选节点与连线，与普通左键平移互斥                                             |
| 连线路由/连接器 | 自定义贝塞尔 `algo-connector` | 自适应正交路由 + `rounded`   | 业务编排通行观感是正交折线（对齐 spider-flow / 宜搭 / 云效）；自适应路由在间隙足够时用 manhattan 绕障并锁定两端端口方向，间隙很小（含贴边/重叠/背向）时手绘一条以端口法向收口的正交路径，避免近距连线末段横切端口、箭头反向 |
| 端口组        | 只有 top / bottom             | 四向                          | 持久化数据里 `fromPort` / `toPort` 可能是 left / right，砍掉会让已存流程端点落空             |

## 主题

| 主题        | 子路径                     | 形态                                                       |
| ----------- | -------------------------- | ---------------------------------------------------------- |
| `default`   | `@repo/ui/re-flow-graph`   | 完整设计器（调色板 + 画布 + 停靠属性面板）                 |
| `koi`       | 同上，按 `themeId` 自动解析 | `editable=false` 时是只读视图；打开后事件/插槽/实例方法全量透传给 default 外壳 |

## 安装

```ts
// 直接按子路径使用（推荐，按主题懒加载）
import ReFlowGraph from "@repo/ui/re-flow-graph";

// 或全局注册
import { installUi } from "@repo/ui";
await installUi(app, { components: ["ReFlowGraph"] });
```

## 数据契约

```ts
interface FlowGraphData {
  nodes: FlowNode[];
  edges: FlowEdge[];
}

interface FlowNode {
  id: string;
  type: string; // 对应 FlowNodeTypeDef.type，决定图标/主色
  label: string;
  x: number;
  y: number;
  data?: Record<string, unknown>; // 业务参数，组件不读
}

interface FlowEdge {
  id: string;
  from: string;
  to: string;
  fromPort?: "top" | "right" | "bottom" | "left";
  toPort?: "top" | "right" | "bottom" | "left";
  kind?: FlowEdgeKind; // normal 绿 / exception 红 / condition 蓝 / else 灰
  label?: string;
  transfer?: boolean; // false 时连线转虚线
  data?: Record<string, unknown>;
}

interface FlowNodeTypeDef {
  type: string;
  label: string;
  group?: string; // 调色板分组标题
  path?: string; // 自带 24×24 描边 path，覆盖内置图标
  image?: string; // 图片地址（data URI 或 http URL），优先于 path
  color?: string; // 主色，缺省按 type 稳定取色
  tips?: string; // 悬浮提示
  fixed?: boolean; // true 时禁止删除
}
```

> `image` 优先于 `path`：配了 `image` 就渲染 `<img>`，加载失败（`@error`）自动回落到 `path`，
> 不会留下空白节点。`updateNode({ image: "" })` 是「显式去掉图片」的合法意图，不是清空。

> `label` 只做显示。业务上需要持久化、但 X6 没有对应概念的字段（如流转条件、异常流向），
> 请放进 `data`，取数据时以 `data` 为准。

## Props

| 字段               | 类型                | 默认值        | 说明                                     |
| ------------------ | ------------------- | ------------- | ---------------------------------------- |
| `data`             | `FlowGraphData`     | 空图          | 整图数据；结构签名变化时才回灌，避免自激 |
| `engine`           | `"svg" \| "x6" \| "25d" \| "baklava"`  | `"baklava"`   | 渲染内核；运行时切换保留当前 `FlowGraphData`，并重建画布实例 |
| `nodeTypes`        | `FlowNodeTypeDef[]` | `[]`          | 调色板节点类型，一般由后端 metas 驱动     |
| `readonly`         | `boolean`           | `false`       | 只读（禁拖拽、禁连线、禁编辑），**运行中可切** |
| `height` / `width` | `string \| number`  | `"100%"`      | 容器尺寸，数字按 px                      |
| `responsive`       | `boolean`           | `false`       | 按组件实际空间自动收起属性栏；X6 首次非空载图、画布缩小时适配视图，不改节点坐标或 DSL |
| `showToolbar`      | `boolean`           | `true`        | 操作栏总开关；false 时优先于其他操作栏配置隐藏 |
| `toolbarVisibility` | `"always" \| "hover" \| "hidden"` | 编辑 `always`，只读 `hover` | 常显 / 鼠标移入或键盘聚焦显示 / 完全隐藏 |
| `toolbarPosition` | `"top" \| "bottom"` | 编辑 `top`，只读 `bottom` | 顶部 / 底部悬浮；悬停模式始终悬浮、不挤动画布 |
| `showPalette`      | `boolean`           | `true`        | 左侧调色板                               |
| `showProperties`   | `boolean`           | `true`        | 右侧属性停靠区，只读视图可关掉           |
| `showMinimap`      | `boolean`           | `false`       | 缩略图初值；prop 后续变更也会跟随         |
| `panning`          | `boolean`           | `true`        | 左键拖动空白区平移画布                    |
| `zoom`             | `boolean`           | `true`        | 滚轮缩放；**不含工具栏缩放按钮**           |
| `wheelZoomRequiresModifier` | `boolean`  | `true`        | 缺省要求 ctrl/meta；false 时普通滚轮即可缩放 |
| `nodeDraggable`    | `boolean`           | `true`        | 节点能否拖动；`readonly` 仍然一票否决      |
| `activeEdgeIds`    | `string[]`          | `[]`          | 当前推进的连线 id；命中项显示流动虚线，空数组清除 |
| `squirrelAnimation` | `boolean`         | `false`       | 松鼠路径动画初始值；后续变更同步工具栏，用户也可在工具栏切换 |
| `startType`        | `string`            | `"start"`     | 结构预检用的开始类型名                   |
| `endType`          | `string`            | `"end"`       | 结构预检用的结束类型名                   |
| `propertiesTitle`  | `string`            | `"属性"`      | 停靠区标题                               |
| `menuItems`        | `FlowMenuItem[]`    | 内置四项      | 右键菜单项；`[]` 即关掉右键菜单          |
| `nodeComponent`    | `Component \| null` | `null`        | 自定义节点体组件，替代内置卡片；仅 X6 使用，2.5D 忽略 |
| `traceOnSelect`    | `boolean`           | `false`       | 选中节点/连线时自动高亮上下游链路（上游蓝、下游青、其余压暗） |
| `canConnect`       | `(ctx) => boolean`  | 未限制         | 设计期连线校验；两种内核共用，返回 `false` 即拒绝 |

工具栏提供“路径动画”分段选项：默认使用常规轨迹；切到“松鼠”后，松鼠会沿当前执行连线移动。系统启用减少动态效果时不播放装饰动画。

### 引擎选择与运行时切换

```vue
<ReFlowGraph v-model:data="graphData" engine="25d" />
```

```ts
// 缺省是 "baklava"（BaklavaJS），需要 SVG.js / X6 / 2.5D 时显式指定。
const activeEngine = ref<"svg" | "x6" | "25d" | "baklava">("baklava");
// 切换时保留当前画布的节点、连线和业务 data；撤销历史与当前选区随实例重建。
activeEngine.value = activeEngine.value === "baklava" ? "svg" : "baklava";
```

四种内核共用节点尺寸、类型元信息、端口方向、DAG 检查、拓扑排版与 `FlowGraphData`。
`nodeComponent` 只由 X6 渲染；SVG.js 与 2.5D 使用内置卡片。SVG.js 的 `toJSON()` / `fromJSON()`
与 2.5D 一样使用稳定的 `{ nodes, edges }` 业务数据格式，X6 的原生 JSON 仍是 X6 图形快照，
不能跨引擎复用；跨引擎持久化请使用 `getData()` / `setData()`。
各内核首次载入（含切换内核后重建实例）都会把视图对准全图，之后的缩放与平移保持用户操作结果。
SVG.js 与 2.5D 是轻量视图，不提供 X6 的 Vue foreignObject 节点、自定义 X6 工具组或 X6 原生 JSON 能力。

### 预览操作栏

default 主题按 `readonly`、koi 主题按 `editable` 自动选择默认形态：编辑时沿用顶部常显，
只读预览改为底部悬浮，鼠标移入组件或键盘焦点进入后显示。只读时不显示撤销 / 重做。
触屏等无悬停能力的设备始终显示悬停模式操作栏；减少动态效果偏好下禁用显隐动画。
`showToolbar=false` 或 `toolbarVisibility="hidden"` 会卸载整个操作栏（含 `#toolbar` 插槽）。
这些 prop 可运行时切换，不会重建图数据或撤销历史。底部悬浮条横向溢出可滚动。

```vue
<!-- 只读预览：缺省即底部悬停显示 -->
<ReFlowGraph :data="data" readonly :show-palette="false" :show-properties="false" />
<!-- 显式恢复顶部常显，兼容依赖原来位置的调用方 -->
<ReFlowGraph :data="data" readonly toolbar-visibility="always" toolbar-position="top" />
<!-- 完全隐藏；koi 与 default 主题均支持 -->
<ReFlowGraph :data="data" :show-toolbar="false" />
```

`FlowToolbarVisibility` / `FlowToolbarPosition` 从 `@repo/ui/re-flow-graph` 导出。

### 交互开关的边界

四个开关（`showMinimap` / `panning` / `zoom` / `nodeDraggable`）都是**响应式**的，
运行中改 prop 即刻生效，不必重建画布。三点需要注意：

1. **`readonly` 优先于 `nodeDraggable`**，但**不**压制 `panning` / `zoom` ——
   「只读但允许挪位置看布局」是常见需求，只读限制的是改内容，不是看内容。
2. **`zoom` 只管滚轮**。工具栏的放大 / 缩小按钮走 `graph.zoom()`，与滚轮是两条路，
   `zoom=false` 时按钮依然可用（想连按钮一起禁就关 `showToolbar`）。
3. **`showMinimap` 是初值 + 变更跟随**，不是受控绑定：用户点工具栏按钮直接改内部状态，
   不回写 prop。宿主要强制覆盖，需在用户点过之后重新设一次 prop。

### 右键菜单（`menuItems`）

```ts
const menuItems: FlowMenuItem[] = [
  { key: "run", label: "执行", onClick: ({ node, event }) => run(node.id) },
  { key: "rename", label: "重命名", action: "rename" },   // 复用内置实现
  { key: "del", label: "删除", action: "delete", danger: true },
  { key: "audit", label: "审计日志", disabled: true },
];
```

- `action` 复用内置实现（`rename` / `locate` / `copy` / `delete`），`onClick` 自己处理；
  两者都给时 `onClick` 优先。
- `onClick` 的上下文是 `{ node, edge, event }`：右键节点时 `edge` 为 `null`，
  右键**连线**时 `node` 为 `null`、`edge` 是被点的连线（内置连线菜单：删除 / 定位）。
- 传 `[]` 等于关掉右键菜单（`<ul>` 根本不渲染，而不是留个空壳浮层吃掉点击）。

### 自定义节点体（`nodeComponent`）

```vue
<script setup lang="ts">
import type { Node as X6Node } from "@antv/x6";
const props = defineProps<{ node: X6Node; graph: any }>();
const kind = computed(() => props.node.getData()?.kind ?? "");
</script>

<template>
  <div class="my-node">{{ kind }}</div>
</template>
```

`x6-vue-shape` 会自己 `createApp` 挂载这个组件，因此**拿不到宿主作用域的插槽、
provide / inject 都不跨应用**。需要内容就靠 `node.getData()` 读业务数据自己渲染。
组件被按实例分配独占 shape 名（`WeakMap`），同一页面开两个画布、各用不同组件不会互相污染。

## Events

| 事件                | 载荷                                  | 触发时机                         |
| ------------------- | ------------------------------------- | -------------------------------- |
| `ready`             | `engine: FlowGraphEngine`             | 内核创建并灌入初始 `data` 之后   |
| `engine-error`      | `(engine: "svg" \| "x6" \| "25d" \| "baklava", error: unknown)` | 内核加载 / 初始化失败；非 X6 内核首次启动会回退缺省内核 |
| `change`            | `data: FlowGraphData`                 | 任何图元增删改、移动、setData 后 |
| `select`            | `selection: FlowSelection \| null`    | 选中节点/连线/清空               |
| `node-click`        | `(node, MouseEvent)`                  | 单击节点                         |
| `node-dblclick`     | `(node, MouseEvent)`                  | 双击节点（外壳默认转成就地改名） |
| `node-contextmenu`  | `(node, MouseEvent)`                  | 右键节点，外壳自带菜单           |
| `edge-click`        | `(edge, MouseEvent)`                  | 单击连线并发出事件；X6 可挂端点工具 |
| `edge-connected`    | `edge: FlowEdge`                      | 新连线建立后（方向、重边等事前规则已通过） |
| `history-change`    | `{ canUndo, canRedo }`                | 撤销栈状态变化                   |

## Slots

| 插槽           | 作用域                                                                | 说明                             |
| -------------- | --------------------------------------------------------------------- | -------------------------------- |
| `properties`   | `{ selection, node, edge, nodeTypes, engine }`                        | 停靠区内容，表单由页面自己渲染   |
| `toolbar`      | `{ engine }`                                                          | 追加在工具条右侧统计信息之后     |

## 实例方法（defineExpose）

`engine` / `addNode(type)` / `check()` / `getData()` / `exportPNG(name?)` / `focus(id)` / `issues`。
`check()` 返回 `FlowStructureIssue[]` 并同步渲染画布底部的问题条。

## FlowGraphEngine API

```ts
graph                      // FlowEngineGraph 通用适配接口；具体内核的原生图 API 不属于共享契约
setData(data) addNode(type, x?, y?) getData()
addEdge({ from, to, fromPort?, toPort?, kind?, label?, transfer?, data?, id? })
updateNode(id, { label?, data?, color?, iconPath?, image?, strokeColor?, strokeWidth?, stateText?, looping? })
updateEdge(id, { kind?, label?, transfer?, data?, from?, to?, fromPort?, toPort? })
batchUpdate(name, fn)                // 整组操作只落一条撤销记录
removeNodes(ids) removeEdges(ids) removeSelected()
copySelected(cut) paste() selectNode(id) focusNode(id) nodeClientRect(id)
alignSelected(mode)                  // 多选对齐 / 等距分布（left/center-x/…/distribute-y）
getSelectedNodeIds() clearSelection() setTraceEnabled(on)
toLocalPoint(clientX, clientY)
zoomBy(delta) resetZoom() getScale() fit() fitCenter()
undo() redo() canUndo() canRedo()
toJSON() fromJSON(json) exportPNG(filename?)
checkStructure(startType?, endType?)   // 前端预检，后端仍是最终裁判
dispose()
```

`engine.graph.on(...)` 的事件载荷并非跨内核完全一致：X6 保持其原生对象与事件语义，2.5D
为常用事件提供轻量载荷（节点对象适配 `id` / `getData()` / `getPosition()` / `setPosition()`，
边事件传 `FlowEdge` 业务数据）。需要跨内核稳定使用时，优先监听组件事件或调用 `FlowGraphEngine` 方法。

### 连线校验钩子（`canConnect`）

```vue
<ReFlowGraph :can-connect="canConnect" />
```

```ts
const canConnect = ({ from, to, fromPort, toPort }) => {
  return from.id !== to.id; // 返回 false 即拒绝
};
```

内置规则（DAG 端口方向、菱形出边名额、禁自环/重边）全部通过后才会调用；
返回 `false` 时内核收回预览线，不会产生 `edge:connected`。拒绝提示由宿主自理。

## 快捷键

| 键位 | 行为 |
| --- | --- |
| `Delete` / `Backspace` | 删除选中节点/连线 |
| `Ctrl+Z` / `Ctrl+Shift+Z` / `Ctrl+Y` | 撤销 / 重做 |
| `Ctrl+C` / `Ctrl+X` / `Ctrl+V` | 复制 / 剪切 / 粘贴（节点连同出入边） |
| `Ctrl+D` | 克隆选中（复制并立即粘贴） |
| `Ctrl+A` | 全选 |
| `↑` `↓` `←` `→` | 微移选中节点 10px；按住 `Shift` 加速到 40px |
| `Esc` | 清空选区 / 退出多选 |

## 结构预检规则

`checkStructure` 只给提示、不阻断编辑：空图、缺开始（`NO_START`）、多个开始（`MULTI_START`）、
缺结束（`NO_END`）、多个结束（`MULTI_END`，warning）、自环（`SELF_LOOP`）、
非结束节点无出边（`DANGLING`）、非开始节点无入边（`ISOLATED`）、
跨节点环形依赖（`CYCLE`，Tarjan 检测，问题条定位到环上节点）。
**保存/执行前必须以后端 `CollectGraph` 的校验结果为准。**

## 用法示例（节选自采集平台设计器）

```vue
<script setup lang="ts">
import ReFlowGraph from "@repo/ui/re-flow-graph";
import type { FlowGraphData, FlowGraphEngine } from "@repo/ui/re-flow-graph";

const engine = shallowRef<FlowGraphEngine | null>(null);
const nodeTypes = metas.map(m => ({ type: m.shape, label: m.label, group: m.group }));

function onReady(instance: FlowGraphEngine) {
  engine.value = instance;
}
// 后端 DSL ↔ FlowGraphData：业务字段挂 data，label 只做显示
function onSelect(sel: FlowSelection | null) {
  if (sel?.kind === "node") form.value = sel.node.data;
}
</script>

<template>
  <ReFlowGraph :data="graphData" :node-types="nodeTypes" @ready="onReady" @select="onSelect">
    <template #properties="{ selection }">
      <!-- 页面按元数据渲染表单，改完调用 engine.updateNode / updateEdge 写回 -->
    </template>
  </ReFlowGraph>
</template>
```

初始数据灌入后会发出一次 `change`，用它区分"程序灌图"与"用户编辑"（例如加载后首个 change
只清标记、不置脏），可避免刚打开就被标记为未保存。轮询刷新状态这类非用户操作，
可用 `graph.disableHistory()` + `enableHistory()` 包住，别污染撤销栈；直接调用 `setAttrs`
属于 X6 专用操作，2.5D 请使用 `updateNode()` / `updateEdge()`。
