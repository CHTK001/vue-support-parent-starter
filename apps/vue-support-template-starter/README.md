# Vue 组件文档站（Vite）

`@repo/ui` 全部公共安装入口的展示、契约文档、实时预览与回归示例统一维护在这里。
组件实现和安装契约仍由 `packages/ui` 提供，本应用只消费，不复制实现。

## 页面与路由

路由表在 `src/router/index.ts`，文档侧栏、总览页和展厅顶部导航都读同一份清单。

| 页面 | 路由 |
| --- | --- |
| 组件文档（默认首页：实时预览 / 完整 API / 使用代码 / 接入说明） | `/` |
| 组件总览（分组入口 + 专项展厅入口） | `/overview` |
| 分组示例（`basic` / `form` / `data` / `feedback` / `layout` / `visual` / `ai`） | `/gallery/:groupKey` |
| 可视化大屏（内置七屏 + SciFi 示例屏 + 自定义大屏） | `/bigscreen` |
| 请求调试台（代码页签 / 复制 / 真实发送 / 响应回显） | `/request-console` |
| 组件设计对比（五套设计方向） | `/design` |
| 组件统一样式（弹窗 / 抽屉 / 表格 / 输入 / 加载） | `/style` |
| 图表与骨架屏 | `/charts` |
| ReTable 固定列与虚拟滚动验证 | `/table-alignment` |
| ReTable 远程分页、异步刷新与浮层能力验收 | `/re-table-lab` |
| 远程选择、搜索、过滤与树组件能力验收 | `/re-remote-select-lab` |
| 关系图节点、边、布局与动态交互验收 | `/re-relation-graph-lab` |
| 参考图松鼠 SVG 动作与拓扑搬运 | `/squirrel` |
| 登录页示例 | `/login-demo` |

展厅路由全部懒加载，只有访问时才拉取对应 chunk；`/bigscreen` 直接复用
`@pages/bigscreen`（源码目录 `pages/screen`）的真实实现，不复制一份大屏页面。
展厅页顶部有一条轻量导航（`src/ShowcaseNav.vue`），组件文档页不显示它，保持原版式。

`/request-console` 是请求调试台：请求方法、地址、请求头与请求体可编辑，代码页签（cURL /
JavaScript / Python）与复制随配置联动；点「发送请求」会真实 `fetch` 目标地址并回显状态码、
耗时与响应体。不内置示例响应，跨域、证书或网络失败按真实错误展示，地址仅允许 http/https。

## 入口与装配

唯一入口 `src/main.ts`，用 `@repo/app` 的 `createContextApp` 装配（`mode: "single"`）：

- `install` 自定义为 `installDocs`：只注册 `ElConfigProvider`、`v-loading` 与 Element Plus 图标集，跳过 Koi 工作台壳、业务路由、顶栏与用户资料请求。
- `.use(docsRouter)` 挂载本应用自己的 hash 路由（`createWebHashHistory`），不使用框架菜单与布局。
- `.ui({ components: ["ReKit", "ReInput", "ReInputNumber"] })` 只全局注册示例插槽里会被 `resolveComponent` 解析的少数组合件；全量注册会在挂载前预载 99 个组件入口（实测 310 个请求 / 7.4s）。
- 组件文档按需加载：文档虚拟模块 `virtual:re-component-docs` 的 `components[name]()` 是唯一入口，分组示例页同样按名懒加载，并缓存已创建的异步组件。

样式：`@repo/theme` 的 koi 令牌与主题样式、Element Plus 按需样式基线、`styles/template.css`（`tpl-` 前缀的示例版式）与 `styles/docs-standalone.css`。组件自带内边距，页面只用 `gap`/网格排版，不再叠一层包裹留白。

`app.yaml` 关闭鉴权、远程配置、天气与用户资料刷新，文档站不依赖业务后端。共享 Vite 入口仍加载 `/src/main.ts`，应用目录不维护独立 `index.html`。

启动（端口以工作区当前服务策略为准，默认配置 8795）：

```sh
pnpm --dir apps/vue-support-template-starter dev
```

访问根地址即进入组件文档，`/#/?component=ReTable` 可深链到指定组件并在刷新后保留。
文档依赖 `docs.plugin.ts` 提供 `virtual:re-component-docs`，其它应用的 Vite 服务没有该插件。
`@repo/core` / `@repo/utils` / `@repo/theme` 等 workspace 包沿源码图加载，不要加入 `optimizeDeps.include`，
否则会复制单例、造成基础路由与主题注册表缺失。

## 契约提取（docs.plugin.ts / docs.extractor.ts）

- **安装清单是唯一事实来源**：`packages/ui/src/install.ts` 的 `componentLoaders` 键与 `src/uiAll.ts` 逐项比较；缺项、多项或重名会在开发加载阶段直接抛错。
- **只用 TypeScript AST**：不导入、不执行组件运行时代码；Vue SFC 脚本块映射到虚拟 `.ts` 后再分析。
- **读取范围**：`defineProps`（类型声明式与运行时对象式）、`withDefaults`、`defineEmits`（类型与运行时两种写法）、`defineSlots`、`defineExpose`、`defineModel`、Options API 的 `props` / `emits` / `methods`，以及模板里实际引用的 `slots.xxx`。
- **说明文字**：合并 symbol 文档与 JSDoc 正文时去重（同一句话常常两处都有）；`@default` / `@type` 一类元数据不会冒充参数说明，`@deprecated` 会标为「已废弃」。
- **继承与来源**：继承成员保留原始声明位置；来自 `node_modules` 的声明（例如 Element Plus 的 Props）只显示包内路径。
- **事件负载**：优先使用 `emit("x", value)` 的实参类型补全「只声明名称」的事件；对象/函数类型仍以声明的接口为准。
- **插槽**：`defineSlots` 给出 TypeScript 作用域类型；模板里 `v-bind` 到 `<slot>` 的字段单独记入 `bindings`，两者分开显示、分开搜索，不把模板表达式冒充类型。
- **透传边界**：源码显式转发 `$attrs` / `$slots` 时写入 `passthrough` 说明，未声明的原生属性与监听由实际根节点或底层组件接收。
- **特例**：`ReTags` 是独立的叠放图标标签实现（同时兼容旧工作区页签契约），源码直取 `ReTags/ReTags.vue`；`ReCharts` 才是 `ReChart` 的兼容别名。`ReSegmented` 以 `segmentedProps` 运行时对象装配，文档从 Element Plus 自己的声明读取默认值，不在文档侧硬编码。

覆盖率口径：`ReFormItem`、`ReRadio`、`ReRadioGroup`、`ReOption`、`ReAvatar`、`ReRow`、`ReCol` 等是 ReKit 组合件，不是独立安装键，示例代码通过 `@repo/ui/re-kit` 导入；`ReCharts`、`ReRouterTopology` 没有独立目录，但仍是安装入口。

## 文档交互

`src/views/docs/catalog.ts` 维护本地示例数据（不发业务写入请求）。所有已提取 Props 都有对应编辑器：基础值、保留原始类型的字面量、JSON、日期和函数源码；JSON 插槽与组合示例会同步到预览和代码草稿，函数源码只写入生成结果、不在文档页执行。
联合类型参数可切换「JSON 编辑」来输入不同类型的值，失焦后提交；切回表单时按当前值选择控件，不把字符串与布尔值混为同一类型。无效 JSON 保留上次有效的预览与代码值，并就地提示错误。
组件真实事件记入事件日志；参数与预览分栏用 `ReRailSplit`（宽度持久化、键盘微调、双击复位），预览背景可在容器 / 页面 / 填充之间切换。
`ReKit` 是安装插件、`ReElementPicker` 会捕获页面点击、需要宿主服务的组件只展示契约与接入前提，不伪造数据。

组合插槽的预览与代码共用节点校验：`name` 使用已登记的公共组件 / ReKit 组合件，或
`div`、`span`、`p`、`button`、`label`、`input`；`props` 必须是对象，`slot` 是文本，
`children` 是节点数组。最多 20 层、300 个节点，不接受事件源码或 HTML 注入属性；
无效 JSON 整体按文本显示，不会挂载部分组件树。组合节点中的 `modelValue` 可交互，
修改后同步回 JSON 与生成代码，组件按需加载。
JSON 组件树用于默认插槽，ReTabs / ReCarousel 同样支持；具名插槽使用下述作用域文本。

命名插槽支持 `{{ node.label }}` 一类点路径，预览和生成结果均按同一规则取值，
不执行 JavaScript 表达式；普通默认插槽里的花括号保留为文本。
日期编辑器与生成代码按本地时间处理，Date 克隆保留时间与毫秒。
ReAsync / ReThree 的示例回调保留独立可复制源码，避免生产压缩后的变量名泄漏进示例。

## 目录

```
src/main.ts                 装配入口与全局依赖
src/DocsApp.vue             locale + 展厅导航
src/ShowcaseNav.vue         展厅顶部导航
src/router/index.ts         路由表与展厅清单（单一来源）
src/views/docs/             组件文档、预览、API 展示、契约类型与示例目录
src/preview-components.ts  文档与分组示例共用的按需组件解析器
src/views/Gallery.vue       分组示例渲染器（按需组件 + 错误边界）
src/views/Overview.vue      组件总览
src/previews/re-components  设计对比与表格固定列验证
src/views/Charts.vue        图表与骨架示例
docs.plugin.ts              虚拟模块、清单一致性检查与源码映射
docs.extractor.ts           构建期契约读取器
```

组件尺寸、主题与 API 说明以 `packages/ui` 源码为准；图表见
[ReChart](../../packages/ui/src/components/ReChart/README.md)。

## 验证

```sh
# 类型 + 生产构建（同时校验文档虚拟模块与清单一致性）
pnpm --dir apps/vue-support-template-starter build

# 生成代码回归：安装清单、公共导入路径、SFC/模板编译与关键草稿行为
pnpm --dir apps/vue-support-template-starter test:docs
```

只做静态检查时也可单独跑 `vue-tsc --noEmit`（与 build 的第一步相同）。
