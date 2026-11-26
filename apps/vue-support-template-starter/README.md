# Vue 组件模板应用

所有通用前端组件的展示、参数文档、设计对比和回归示例统一维护在此项目。
组件实现和安装契约仍由 `packages/ui` 提供，模板通过 `@repo/ui` 复用，避免复制实现。

| 页面 | 路由 |
| --- | --- |
| 全量组件分组 | `/template/overview` 及其分组入口 |
| 组件统一样式（共享默认样式） | `/template/style` |
| 组件参数与源码 | `/template/docs` |
| 五套组件设计对比 | `/template/design` |
| 全部图表与小鸟 / 熊猫骨架 | `/template/charts` |
| ReTable 固定列与虚拟滚动验证 | `/template/table-alignment` |

主应用沿用 `createContextApp().ui().routes().mount()` 装配；专项页面均懒加载并进入侧边栏。
`components.html` 是轻量预览入口，使用相同页面与路由，可直接切换专项页；
主应用和轻量入口共用源码，不另存截图或效果图文件。

当前已运行的开发服务也可直接打开工作区内的轻量入口：
<http://localhost:8848/@fs/D:/ch/project/vue-support-parent-starter/apps/vue-support-template-starter/components.html#/template/charts>。
此地址直接加载本项目源码，页面顶部可切换设计、图表、固定列验证和参数示例。

`/template/style` 展示 ReDialog（标准 / Modern / Koi）、ReDrawer（标准 / Koi）、
ReTable、ReInput、ReSelect 和加载状态的共享默认样式，不加载设计对比页覆盖 CSS。
进行中按钮保留旋转，提交底栏显示移动进度线，表格显示旋转与文案。
全部使用 koi 令牌；减少动画偏好下保留静态状态提示。

源码位置：`src/views/docs` 为原账号模块的参数示例站，`src/previews/re-components`
为原 monitor 独立入口的设计对比与表格验证，`src/views/Charts.vue` 为图表和骨架示例。
示例数据仅限此模板应用，不发业务写入请求。

ReChart 是唯一图表源码目录，`@repo/ui/re-chart` 和兼容名 `@repo/ui/re-charts`
指向同目录，不再维护 ReCharts 目录。图表使用说明见
[ReChart](../../packages/ui/src/components/ReChart/README.md)。
