# Re 组件设计对比

模板应用内的设计探索与 ReTable 固定列验收页面，复用真实共享组件。示例数据只保存在当前页面，不调用业务 API。

## 打开预览

从 vue-support-template-starter 的菜单进入：

- 设计对比：`/template/design`
- 共享组件默认样式：`/template/style`
- 图表与骨架屏：`/template/charts`
- 固定列验收：`/template/table-alignment`
- 参数与源码：`/template/docs`

顶部按钮切换五套方向，月亮按钮切换明暗主题；左侧可以搜索和筛选组件。查询参数 `style` 支持 `open`、`soft`、`compact`、`rows`、`split`，`theme` 支持 `light`、`dark`。

| 方向 | 布局与重点 | 适用场景 |
| --- | --- | --- |
| 留白平面 `open` | 开放双列，完整宽度表格，留白组织层级 | 通用业务页，弱化多层容器 |
| 柔和分区 `soft` | 非对称双列，以浅底色划分功能 | 设置页、较多字段的表单 |
| 紧凑工作台 `compact` | 配置窄列与数据主轴，收紧展示间距 | 频繁检索与操作的管理页 |
| 列表对齐 `rows` | 标题在左、内容在右，单列清单 | 参数、偏好与说明较多的表单 |
| 左右分栏 `split` | 操作侧栏与宽结果区 | 编辑器、预览工具 |

五套方向统一使用现有 koi 字体、颜色与圆角，通过字号层级、密度和内容组织区分。按钮加载、骨架屏和进行中状态保持动画，遵循减少动画偏好。390px 下改为纵向排布，表格保留自己的横向滚动。

## 组件与源码

`Samples.vue` 使用 24 个真实组件入口，覆盖按钮、输入、数字输入、选择、日期、开关、标签、徽标、卡片、统计、表格、分页、导航、树、时间线、图表、进度、骨架屏、空态、弹窗、抽屉、表单和文字。弹窗另提供 Modern、Element Plus 与 Koi 入口。

- `Exploration.vue`：方向、主题与分类切换。
- `directions.ts`：五套方向的说明。
- `Samples.vue`：本地示例与交互。
- `exploration.css`：仅本入口加载的样式，teleport 浮层由 `data-re-exploration` 隔离。
- `TableAlignment.vue`：真实 ReTable/vxe 的多行、双向虚拟滚动、固定列、编辑、展开、空态等验收夹具。
- `../main.ts`：模板应用轻量预览入口，与主应用共享相同的专项页面。

本页保留五种布局组织方式的对比。ReDialog、ReDrawer、ReTable、ReInput、ReSelect
和加载状态的统一样式已落入共享组件；`/template/style` 不加载本页覆盖 CSS，用于查看真实默认效果。

## ReTable 样式约束

ReTable 的生产修复已独立落在共享组件与四处业务页样式中。预览不再覆盖 vxe 内部行高、padding、line-height、列宽或滚动条尺寸，不新增固定列同步脚本。尺寸通过组件 `size`、列配置与 `layoutTable` 控制。详见 [ReTable 使用与约束](../../../../../packages/ui/src/components/ReTable/readme.md)。

## 已执行验证

- ReTable：71 项检查通过，0 失败，0 浏览器运行异常。
- 设计预览：27 项检查通过，0 失败，0 浏览器运行异常；包含五方向切换、圆角输入、拖拽与全屏、抽屉最小化/恢复、加载反馈、390px 页面溢出与减少动画偏好。
- 组件及预览的定向 `vue-tsc` 通过；五个生产 SFC 样式编译与编码检查通过；定向 Vite 构建通过。
- 构建仍提示存量非 scoped `:deep()` 警告；未执行全 monorepo 构建。

不保留截图文件，效果通过模板应用实时查看；原始断言保留为 JSON。
