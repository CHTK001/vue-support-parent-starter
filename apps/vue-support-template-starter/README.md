# Vue 组件文档站（Vite）

所有通用前端组件的展示、参数文档、设计对比和回归示例统一维护在此项目。
组件实现和安装契约仍由 `packages/ui` 提供，模板通过 `@repo/ui` 复用，避免复制实现。

| 页面 | 路由 |
| --- | --- |
| 全量组件分组 | `/template/overview` 及其分组入口 |
| 组件统一样式（共享默认样式） | `/template/style` |
| 组件文档（默认首页、实时预览 / 参数 / API / 代码） | `/` |
| 参考图松鼠 SVG 动作、逐帧下载与拓扑效果 | `/template/squirrel` |
| 五套组件设计对比 | `/template/design` |
| 全部图表与小鸟 / 熊猫骨架 | `/template/charts` |
| ReTable 固定列与虚拟滚动验证 | `/template/table-alignment` |

唯一应用入口为 `src/main.ts`。文档应用用 `createApp`、Vue Router hash 路由与共享 `installUi` 安装组件，不经过 `createContextApp`、业务路由、Koi 工作台布局、导航菜单或用户资料请求。根路由直接挂载 Vue 文档视图；共享 Vite 入口仍加载 `/src/main.ts`，不维护额外 HTML。

根页面由 `createVite` 的公共模板提供，应用目录不维护独立 `index.html`；开发与构建均从同一个 `src/main.ts` 启动。

项目通过自己的 `vite.config.ts` 启动，不依赖其他应用的 `/@fs` 路径。标准启动方式（端口以工作区当前服务策略为准，默认配置为 8795）：

```sh
pnpm --dir apps/vue-support-template-starter dev
```

访问本项目 Vite 服务的根地址即可直接进入独立文档，例如 `/#/?component=ReTable` 可定位表格并在刷新后保留。不要通过其它应用的 `/@fs` 访问源码来代替正常应用入口。

组件文档需要本项目 Vite 插件 `docs.plugin.ts` 解析 `virtual:re-component-docs`，其他应用 Vite 服务不会自动拥有该插件。`app.yaml` 关闭鉴权、远程配置、天气等后台能力，并留空 `urlConfig.me` 关闭启动时的用户资料刷新，不依赖业务后端。

开发依赖预构建只处理第三方库。`@repo/core` / `@repo/utils` / `@repo/theme` 等工作区包沿源码图加载，共用配置、主题与路由注册表；不要将它们加入 `optimizeDeps.include`，否则会复制单例，造成基础路由缺失。

文档从 `src/uiAll.ts` 加载真实组件；Vite 文档插件会对照 `packages/ui/src/install.ts` 检查清单完整性，遗漏任一安装组件都会在开发加载阶段报错。Props、默认值、必填标记、注释、Events 和 Slots 以解析出的组件源码契约为准；TypeScript 类型继承、未静态声明的插槽及透传属性按实际源码说明，不会伪称完整。`ReKit` 是插件，不作为普通页面组件预览；元素选择器和需要真实宿主服务的组件展示其接入前提。

覆盖率口径：`packages/ui/src/install.ts` 中的 `componentLoaders` 键名是安装事实来源，`src/uiAll.ts` 与其逐项比较，不按组件目录名推断。ReKit 中的 `ReFormItem`、`ReRadio`、`ReRadioGroup` 等组合项不属于独立安装键，文档示例代码通过 ReKit 子入口导入；`ReCharts`、`ReRouterTopology` 无独立目录但仍有安装入口。

`src/views/docs/catalog.ts` 维护本地示例数据。所有已提取 Props 都有对应编辑器：基础值、保留原始类型的字面量、JSON、日期和函数源码；JSON 插槽与组合示例也会同步到预览和代码草稿。函数源码只写入生成结果，不在文档页执行。组件真实事件记入事件日志；Dialog / Drawer / FilePicker 可反复打开，JSON 校验、加载失败、重置、异步切换和深链接分别处理。新增安装组件需通过清单一致性检查，并补充合理尺寸、本地数据和插槽。

`/template/style` 展示 ReDialog（标准 / Modern / Koi）、ReDrawer（标准 / Koi）、
ReTable、ReInput、ReSelect 和加载状态的共享默认样式，不加载设计对比页覆盖 CSS。
进行中按钮保留旋转，提交底栏显示移动进度线，表格显示旋转与文案。
全部使用 koi 令牌；减少动画偏好下保留静态状态提示。

源码位置：`src/views/docs` 为组件文档、预览与 API 元数据，`src/previews/re-components`
为原 monitor 独立入口的设计对比与表格验证，`src/views/Charts.vue` 为图表和骨架示例。
示例数据仅限此模板应用，不发业务写入请求。

ReChart 是唯一图表源码目录，`@repo/ui/re-chart` 和兼容名 `@repo/ui/re-charts`
指向同目录，不再维护 ReCharts 目录。图表使用说明见
[ReChart](../../packages/ui/src/components/ReChart/README.md)。
