# Vue 组件文档站（Vite）

所有通用前端组件的展示、参数文档、设计对比和回归示例统一维护在此项目。
组件实现和安装契约仍由 `packages/ui` 提供，模板通过 `@repo/ui` 复用，避免复制实现。

| 页面 | 路由 |
| --- | --- |
| 全量组件分组 | `/template/overview` 及其分组入口 |
| 组件统一样式（共享默认样式） | `/template/style` |
| 组件文档（默认首页、实时调参 / API / 代码 / 接入说明） | `/template/docs` |
| 参考图松鼠 SVG 动作、逐帧下载与拓扑效果 | `/template/squirrel` |
| 五套组件设计对比 | `/template/design` |
| 全部图表与小鸟 / 熊猫骨架 | `/template/charts` |
| ReTable 固定列与虚拟滚动验证 | `/template/table-alignment` |

唯一应用入口为 `src/main.ts`，沿用 `createContextApp().ui().routes().mount()` 装配；文档、拓扑、松鼠配置等页面均为 `.vue` 组件，通过 Vue Router 懒加载并进入侧边栏。没有额外的 HTML 演示入口。

根页面由 `createVite` 的公共模板提供，应用目录不维护独立 `index.html`；开发与构建均从同一个 `src/main.ts` 启动。

项目通过自己的 `vite.config.ts` 启动，不依赖其他应用的 `/@fs` 路径。标准启动方式（端口以工作区当前服务策略为准，默认配置为 8795）：

```sh
pnpm --dir apps/vue-support-template-starter dev
```

访问本项目 Vite 服务的根地址即可进入 `/#/template/docs`，例如 `/#/template/docs?component=ReTable` 可直接定位表格并在刷新后保留。松鼠配置为 `/#/template/squirrel`，通用拓扑为 `/#/template/charts`。不要通过其它应用的 `/@fs` 访问源码来代替正常应用入口。

组件文档需要本项目 Vite 插件 `docs.plugin.ts` 解析 `virtual:re-component-docs`，其他应用 Vite 服务不会自动拥有该插件。`app.yaml` 关闭鉴权、远程配置、天气等后台能力，并留空 `urlConfig.me` 关闭启动时的用户资料刷新，不依赖业务后端。

开发依赖预构建只处理第三方库。`@repo/core` / `@repo/utils` / `@repo/theme` 等工作区包沿源码图加载，共用配置、主题与路由注册表；不要将它们加入 `optimizeDeps.include`，否则会复制单例，造成基础路由缺失。

文档目录以 `src/uiAll.ts` 为准，按需加载真实组件；API 从源码提取 Props、默认值、必填标记、注释、Events 与 Slots，在开发时随源文件变更刷新。已实现 TypeScript 宏、相对类型声明和少量 Options API 的解析，第三方继承或透传属性不伪装成已完整提取。`ReKit` 作为插件说明，带服务契约的业务组件展示接入要求。

覆盖率口径：`packages/ui/src/install.ts` 的 `componentLoaders` 是唯一事实来源（当前 98 项），`src/uiAll.ts` 必须与其逐项一致，缺一个组件安装契约就少一个可安装组件。`src/demos.ts` 的分组示例目前 101 条，多出的 3 条是 ReKit 组合件（`ReFormItem` / `ReRadio` / `ReRadioGroup`）——它们不是 install 键，只作为组合写法示例。`ReOption`、`RePageKit` 有独立目录但不是 install 键，不列入 `uiAll.ts`；`ReCharts`、`ReRouterTopology` 无独立目录但仍是 install 键（loader 在 `ReChart` 目录内），照常登记。组件实现目录中缺失的条目以 `install.ts` 为准，不以目录名推断。

`src/views/docs/catalog.ts` 维护本地示例数据。参数直接绑定真实组件，代码由当前示例参数生成；重置示例、JSON 校验、加载失败、深链接、异步切换均有独立处理。Dialog / Drawer / FilePicker 提供打开入口，加载遮罩可限时展示。新增组件需在 `src/uiAll.ts` 登记，并补充合理的非零尺寸、必要数据与插槽。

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
