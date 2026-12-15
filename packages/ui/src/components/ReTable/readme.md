# ReTable

默认使用 vxe-table，兼容 Element Plus 引擎。支持列 schema、本地或远程分页、固定列、选择、编辑、列宽持久化、虚拟滚动及展开行。

```vue
<script setup lang="ts">
import ReTable, { type ReTableColumn, type ReTableLoader } from '@repo/ui/re-table'

const columns: ReTableColumn[] = [
  { prop: 'name', label: '名称', minWidth: 180, fixed: 'left' },
  { prop: 'description', label: '说明', minWidth: 260 },
  { prop: 'status', label: '状态', width: 120 },
]
// 将查询参数交给应用已有的契约 API；返回 { data, total }。
const props = defineProps<{ loadRows: ReTableLoader }>()
</script>

<template>
  <ReTable :columns="columns" :loader="props.loadRows" row-key="id"
    :layout-table="{ fill: false, height: 480 }"
    :config="{ selection: { enable: true, dragSelect: true } }" />
</template>
```

| 参数 | 用途 |
| --- | --- |
| `columns` | 列定义；`prop`、`label`、`width/minWidth`、`fixed`、`sortable`、`slot` 等 |
| `data` / `loader` | 本地数组，或返回分页结果的异步函数 |
| `rowKey` | 唯一行主键，默认 `id` |
| `engine` | 默认 `vxe`；`element` 为兼容引擎 |
| `size` | `default` / `small` / `mini`，映射到引擎原生密度 |
| `layoutTable` | `fill`、`height`、`maxHeight`、`minHeight`、`showHeader`（旧写法，兼容） |
| `showHeader` | 是否显示表头，**默认 `true`（显示）**；传 `false` 隐藏表头，把空间让给数据行 |
| `pagination` | 是否分页；`page` / `pageSize` 支持双向绑定 |
| `minLoadingTime` | 「同步取数」的最短加载时长（毫秒，默认 `0` 关闭）：本地 `data`、同步返回的 loader、缓存命中都会补足该时长，让表格壳先出、数据后到；异步 loader 不受影响 |
| `loadingSkeleton` | 加载期间是否用骨架行占位表体（默认 `true`，vxe/element 双引擎）；传 `false` 回到空表体 + 转圈 |
| `rowStyle` | 按行返回内联样式（与 `rowClassName` 同口径，双引擎）；与拖拽排序的 `cursor:grab` 合并共存 |
| `emptyAction` | 空态动作按钮（`{label, handler?, type?}`）；未传且有活动筛选时默认「清除筛选」 |
| `settings.refreshHint` | 刷新中细进度条（默认 `true`）：有数据静默刷新时顶部 indeterminate 条，与首载骨架区分 |
| `config.selection` | `enable` 控制勾选列，`dragSelect` 控制拖框复选（多选开启后也可在表格设置面板里切换） |
| `searchTogglePosition` | 搜索显隐按钮位置：`auto`（默认，工具栏有其它按钮时并入工具栏，否则放分页条）/ `pagination` / `toolbar` |
| `virtualScroll` / `virtualScrollX` | 纵向 / 横向虚拟滚动，需要确定的可用高度 |
| `editable` | 开启编辑；列另需 `editable: true`，改动通过 edit-cache 管理 |
| `expandable` / `showSummary` | 展开行与合计行 |

常用事件：`selection-change`、`sort-change`、`row-click`、`column-order-change`、`update:page`、`update:page-size`、`load-error`。常用实例方法：`reload()`、`goto()`、`scrollToRow(key)`、`scrollToTop()`、`scrollToColumn(prop)`、`exportCsv({scope})`、`recalculate()`、`getSelectedRows()`、`setColumnWidth(prop, width)`、`autoFitColumns()`、`getEditCache()`。完整契约以 [types.ts](./types.ts) 与组件 props 为准。

加载失败分两路：表体为空走空态「加载失败 + 重试」；有旧数据时顶部错误条（含重试）且旧行保留。空态动作：显式 `emptyAction` 优先，未传且有活动筛选时默认「清除筛选」（只 emit `search-reset`，靠页面改 params 重载）。

统一样式采用单层内边距，外层无叠加描边；表格网格线继续由 `settings.border` 与引擎绘制。
`loading` 或远程数据加载时显示表体居中的旋转与「正在加载」，系统减少动画偏好下保留静态状态。
本地数组与同步 loader 的结果在同一轮任务里就可用，表格壳（表头 / 工具栏 / 空表体）和数据行会挤进同一帧。需要「表格先出来、数据后到」时传 `:min-loading-time="200"`：组件按实际取数方式判断，只给同步取数补足时长，异步 loader 原样放行。
`load` 事件载荷（`RePageResult`）带 `requestedAt` / `loadedAt`（`performance.now()` 毫秒）两个时间戳，作差即本次取数耗时（含门闸等待），可直接用于性能埋点。滚动追加时 `load-more` 事件载荷同样带这两个字段，作差为本批追加耗时。
实时效果在模板项目 `/template/style`；完整固定列回归入口 `/template/table-alignment`。

## 三种分页用法

| 模式 | 配置 | 行为 |
| --- | --- | --- |
| 前端分页 | `:data="rows"` + `config.pagination.enable: true` | 全量本地数组按当前 page / pageSize 切片 |
| 后端分页 | `:loader="loadRows"` | 调用 `loadRows({ page, pageSize, params, ... })`；返回 `{ records, total }`，翻页重新请求 |
| 滚动追加 | 上述任一数据源 + `config.pagination.mode: 'scroll'` | vxe 触底追加下一页；底栏「加载更多」可手动兜底，加载过程有旋转提示 |

```vue
<ReTable :loader="loadRows" :columns="columns" row-key="id"
  :layout-table="{ fill: false, height: 360 }"
  :config="{ pagination: { mode: 'scroll', pageSize: 20, modeSwitch: true }, selection: { enable: false } }" />
```

后端分页需要应用按契约返回该页数据与 total；组件不会把本地示例误当成业务接口。
滚动追加仅 vxe 引擎支持，Element 引擎回退页码分页。触底加载需要确定表体可用高度，`virtualScroll` 是渲染优化，和滚动分页是两项独立能力。
`modeSwitch` 开启可切换页码 / 滚动；`modePersist: false` 关闭选择的持久化，默认会随 tableId 保存。
实时交互示例在模板 `/template/style` 的「分页与滚动追加」，含本地数组和本地 loader 契约演示。

## 自动渲染优化

`virtualScroll` 不传时，具有确定高度（`fill`、`height` 或 `maxHeight`）的普通表格会自动判断：当前显示超过80行时启用纵向虚拟滚动；指定 `rowHeight` 时以两屏行数为阈值，阈值限定在20～80行。判断依据是当前分页切片，默认每页50条的小表不会因为源数组很大而自动渲染整个数组。

纯文本列自动使用省略方式跳过逐格量高；自定义单元格和编辑内容保留动态高度，只有显式指定 `rowHeight` 才按固定高度裁切。合并、展开行、树表和无确定高度的表格不自动开启。`virtualScroll: true` 保留手动启用及 `virtualScrollGt` 阈值；`false` 明确关闭，不会被自动策略覆盖。横向虚拟滚动继续按列数判断，Element引擎保留页码分页。

## 卡片与视图模式虚拟化

卡片模式（`layout: { columns: 3 }` 等栅格布局）与视图模式（`layout="view"`）均接入 `@tanstack/vue-virtual`：单页超过 48 条时做窗口化——卡片按「行带」（视口上下各 2 带）、视图按「行」（视口上下各 2 行），只渲染可视区 ± overscan 的单元，带内全量渲染；单元高度由实测纠偏，封面 / 字段数差异导致的变高条目不会累积错位。未达阈值、`columns: "auto"` 尚未完成容器测量、或无确定滚动高度时保持全量渲染，行为与虚拟化引入前一致。选择、右键菜单、`card-N` / `#view` 插槽与 `scroll-bottom` 触底追加不受影响。

## 固定列与样式约束

vxe 的主表体、左固定列、右固定列分别渲染。行高、单元格内联 `height/min-height`、偏移和滚动条补偿必须来自引擎的同一份测量结果。

- 通过 `size` 调整密度，通过列 `width/minWidth` 或实例方法改列宽，通过 `layoutTable` 调整可用高度。
- 禁止覆盖 `.vxe-body--row`、`.vxe-body--column`、`.vxe-header--column`、`.vxe-cell` 的 `height/min-height`、`padding`、`line-height`；禁止用 `!important` 清除引擎写入的尺寸。
- 禁止按 DOM 行序号另写固定列高度、修改虚拟位移、隐藏固定列，或改滚动条宽高来配合视觉。
- 多行内容放在自己的插槽内容节点内；省略与 tooltip 通过列配置控制，不给 vxe 的内部节点强加 overflow。
- 视觉调整使用 koi / `--el-*` 令牌。可调整颜色、背景色、阴影、外框圆角；背景用 `background-color`，保留引擎用 `background-image` 绘制的边框。
- 空态、加载遮罩及 fill 高度链属于组件功能样式，需保留。嵌入页面时不要再叠加一层容器 padding。

## 布局示意

```text
┌ 固定：名称 ┬ 说明、状态等可横向滚动的列 ┬ 固定：操作 ┐
│ 工作区 A   │ 多行说明                   │ 查看       │
│            │ 项目关联与同步状态         │            │
├────────────┼───────────────────────────┼────────────┤
│ 工作区 B   │ 单行说明                   │ 查看       │
└────────────┴───────────────────────────┴────────────┘
```

固定列回归应覆盖三档尺寸、多行与不同高度的操作、快速滚动、双向虚拟滚动、排序、选择、编辑、拖宽、分页、展开、空态、加载及明暗主题。
