模块：@repo/ui｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/packages/ui｜构建：package.json｜最后更新：2026-12-17

## 1. 模块说明

- 一句话定位：Vue 组件库（`@repo/ui`），提供 Re* 系列组件（ReTable、ReDialog、ReDrawer、ReFlowGraph、ReSvgPreview 等）与统一主题表面，是全部前端应用的公共 UI 底座。
- 依赖方向：上游依赖 `vue`、`element-plus`、`@repo/core`、`@repo/utils`、`@repo/theme`；下游为 `vue-support-parent-starter/apps/*`、`pages/*` 与 `turbo/*` 的全部应用。
- 边界：归属本模块的是通用组件契约与实现（props/emits/插槽/样式令牌消费）；不归属的是具体页面业务流（路由、权限、接口编排由页面包负责）。见规则.md R1/R2：组件不反向依赖页面包，页面只消费组件契约。
- 装配入口：包入口 `src/index.ts`（聚合导出）；子路径由 `turbo/vite/createVite.ts` 的 `uiExplicitAliases()` 从 `src/components/*/index.ts` 动态生成（新增组件目录含 `index.ts` 即自动注册，别名需重启 vite 生效）。主题组件经 `defineThemeComponent` 按需加载。新组件子路径如 `./re-svg-preview` 需同步写 `package.json` exports。
- 协作契约：提供 SPI：无；消费 SPI：无（ServiceProvider.of 命中 0 处）
- 协作契约（与相邻模块）：与 `@repo/theme`（koi 令牌 `tokens.css`：颜色/阴影/圆角/缓动唯一来源）、`@repo/core`（`useDataSource`、http、路由）、`@repo/utils`（调度/工具函数）协作；组件样式只用 `var(--...)`/`--el-*`，禁止硬编码色值，缺令牌先下沉到 `tokens.css`。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 包入口 ./src/index.ts | 支持 | package.json 入口（./src/index.ts） |
| ReDialog/ReDrawer 窗口壳（最大化/最小化浮标；全屏已合并为兼容别名） | 支持 | `components/shared/koiWindowShell.ts`；报告 `06-设计系统与组件/ReDialog与ReDrawer窗口壳生产级验收/ReDialog与ReDrawer窗口壳生产级验收.md`（189/189） |
| 拖到视口顶边最大化、双击标题栏最大化 | 支持 | `ReDialog.vue:onDocumentMouseUp/onHeaderDblClick`；同报告 h16/h17 |
| 浮标「全部恢复」+ 数量角标、浮标 × 关闭 | 支持 | `shared/koiWindowShell.ts:restoreAllDocks`、`KoiShellMinimizedDock.vue`；同报告 h13b/h16 |
| 几何与最大化态持久化（windowStorageKey） | 支持 | `ReDialog.vue:readWindowState`；同报告 h17 |
| 抽屉宽度记忆（windowStorageKey） | 支持 | `ReDrawer.vue:saveStoredDrawerSize`（关闭时落盘）；同报告 h17 |
| 抽屉内侧边缩放（resizable/minSize/maxSize，四向） | 支持 | `shared/koiWindowResize.ts`（弹窗八向与抽屉共用）、`ReDrawer.vue:drawerResizeDir`；同报告 h23/h24 |
| 最大化/还原几何过渡（180ms，接 reduced-motion） | 支持 | `ReDialog.vue`/`ReDrawer.vue` 的 `.koi-*-shell` transition；同报告 h18/h19 |
| 全屏合并为最大化（兼容别名：fullscreen/showFullscreen/toggleFullscreen/isFullscreen 转发最大化） | 支持 | `koiWindowShell.ts`（初值 `||` 合并，勿用 `??`）、`KoiShellHeaderActions.vue`（弹窗侧显式 `show-fullscreen=false`）；同报告 h4/h22 |
| 最大化前几何备份（还原回原自由矩形） | 支持 | `ReDialog.vue:preMaximizeRect`；同报告 h21 |
| Ctrl/Cmd+M 快捷键最小化 | 支持 | `ReDialog.vue/ReDrawer.vue:onShellKeydown`（需开最小化按钮才生效）；同报告 h21 |
| 多实例置顶与层级回落重排 | 支持 | `koiWindowShell.ts:KOI_WINDOW_Z_CEILING`（到顶回落不切到在场浮层之下）；同报告 h7 |
| ReMap3D 三引擎（mars3d/maplibre/google3d） | 支持 | `components/ReMap3D/ReMap3D.vue` 三引擎共用 pins/location/事件契约；google3d 经 Cesium `createGooglePhotorealistic3DTileset`，密钥仅由宿主 `googleApiKey` 注入 |
| ReMap3D 多坐标系自动转换（wgs84/gcj02/bd09/webmercator） | 支持 | `components/ReMap3D/coord.ts`（`toWgs84/fromWgs84/convertCoord`，组件级 `coordType` 默认 + 单点 `coordType` 覆盖，入口统一转 WGS84） |
| ReMap3D 底图源矩阵（街道/卫星/暗黑/天地图/高德/Google） | 支持（含缺 Key 降级） | `components/ReMap3D/mapStyles.ts` 六样式 + `buildTiandituStyle/buildGaodeStyle/buildGoogleStyle`；天地图缺 tk 时回退高德路网（页脚明示），高德底图自动 WGS84→GCJ02 投影标记 |
| ReMap3D Google 3D 无 Key 降级（卫星栅格地球） | 支持 | `initGoogle3D` 无 `googleApiKey` 时以 Esri 影像挂球面真画面+拾取，页脚明示降级；有 Key 自动走 Photorealistic 三维瓦片 |
| ReMap3D 2D/3D 内部维度切换 | 支持 | 头部维度分段 `selectedDimension` → `applyDimension`（MapLibre pitch/地形/建筑、Cesium SceneMode、Mars3D 状态同步）；`dimension` prop + `setDimension()` 双向 |
| ReMap3D 底图与标记色令牌化 | 支持 | `components/ReMap3D/mapStyles.ts`（真实底图源 + `MAP_PIN_TOKEN_MAP` → koi 令牌运行时解析）；样式只用 `var(--...)` |
| ReMap（@repo/re-map，Leaflet 二维）底图矩阵与跨源切换 | 支持 | `re-map/composables/MapObject.ts` 六源图层 + 天地图后端代理（`tileProxyBase`，tk 只在服务端）；`index.vue` expose `switchBaseLayer`；隔离宿主真点 23/23 + 天地图真实出图补验 3/3（36 张瓦片解码）；报告 `06-设计系统与组件/ReMap二维地图` |
| ReMap 飞线面板与工具栏全项 | 支持 | `index.vue` handlers 补 `flightLine` 显隐、适配器数组口径；`FlightLineObject` echarts default 互操作；同报告 §3 |
| ReSelect 最近历史 + card #430 + 创建行 #473 | 支持 | `ReSelect.vue`（存 id、key 解析 historyKey>name>id、远程历史按会话内 id→label 记忆回显真实名称、多选批量跳记、createdValues 落盘、square 多选选中补记）、`layouts/CardDropdown.vue`（搜索词回传父层统一口径）；真点验收 31/31，增强复验 16/16，窄形态与历史回显复验 16/16，报告 `06-设计系统与组件/ReSelect等四组件历史与锁定验收` |
| ReInput 历史记忆 + ghost 自动补全 | 支持 | `ReInput.vue` + `layouts/Modern.vue`（类型白名单、Tab 接受、el ghost 框内叠字、modern Enter 补记、act 滚动跟随；窄形态按**输入框自身宽度**由 ResizeObserver 驱动 `is-narrow`，不再用视口媒体查询）；同报告 C01–C05，快捷条框内右侧复验 G01–G08 8/8，增强 H02–H06，窄形态 13/13 |
| ReRadio locked 锁定 | 支持 | `ReKit/index.ts` + `re-kit.css`（恒选中、锁徽标角标不挤字、点击摇头）；同报告 D01–D04，增强 H11 |
| ReSelect square 布局键盘与读屏 | 支持 | `layouts/Square.vue`（容器 `radiogroup`/`group` + `aria-multiselectable`，项 `radio`/`checkbox` + `aria-checked`，roving `tabindex`，`↑↓←→`/`Home`/`End` 移焦、`Enter`/`Space` 选中，禁用整组 `tabindex=-1`）；报告「键盘与读屏」章节 44/44（A11Y 段 19 项） |
| ReInput 历史浮层 combobox 语义 + 清空全部 + 跨标签页 | 支持 | `ReInput.vue`（el 布局用 `container-role="combobox"`——EP 的 `role` 属性会被 `containerRole` 覆盖；`aria-expanded/controls/activedescendant` 指向唯一的历史容器与项 id；面板加「清空」；`onFieldHistoryChange` 重读）、`layouts/Modern.vue`（同套 aria + 清空）、`@repo/utils` 的 `onFieldHistoryChange`（storage 事件，收到即清内存镜像）；同报告 A11Y 段 |
| ReInput ghost 只看「可写」输入框（`ghostVisible`） | 支持 | `ReInput.vue` 新增派生值 `ghostVisible = historyEnabled && !disabled && !readonly && ghostSuffix`，el 的 `v-if` 与 modern 的 `:ghost-visible` 共用；报告「只读 ghost」章节 13/13（退回旧条件实测 9/13 变红） |
| ReText 剧透遮罩（`spoiler`） | 支持 | `ReText.vue` spoiler 分支（按行盒铺颗粒正文透明占位，点击/回车飞散揭示，「再次隐藏」收回；`v-model:spoiler-revealed` 受控开合；优先级 `ocr > focus > spoiler > obfuscate`）；浏览器真点 17/17，报告 `06-设计系统与组件/ReText剧透遮罩` |
| ReText 逐句聚焦（`focus`） | 支持 | `ReText.vue` 聚焦分支（当前句清晰 + 指示条、方向键切句）；与 ocr/obfuscate/spoiler 互斥降级 |
| ReRailColumns 多栏主从容器（2~4 栏、每栏插槽、栏间复用 ReRailSplit 手柄、宽度记忆/双击复位、`hideBelow` 隐藏次要栏、`stackAt` 窄屏堆叠） | 支持 | `components/ReRailColumns/ReRailColumns.vue` + `types.ts`；浏览器真点 21/21（报告 `06-设计系统与组件/ReRailColumns多栏布局/ReRailColumns多栏布局.md`），`AssetsView` 三栏样板同批验收 |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | @repo/ui | 不支持 | 扫描依据：前端包源码 516 个文件内 @Spi/ServiceProvider 命中 0 处、无 META-INF/extensions 索引；本模块无 SPI 提供与消费 |

## 4. 任务：已完成

- ~~ReTable 搜索开关 auto 位置 + 分页行间距 + 拖拽选择开关 + 卡片/视图虚拟化~~（2026-12-07，证据：`ReTable高性能改造验收` 报告 24/24，提交 `1908f47fb`）
- ~~ReTable `minLoadingTime` 按取数方式判断（不同步强制异步）~~（2026-12-13，证据：`ReTable加载体验` 报告 10/10，提交 `4003286b7`）
- ~~ReTable 加载骨架行 + `load` 首批时间戳~~（2026-12-13，证据：同报告 13/13，提交 `4ad71c0e3`）
- ~~骨架按列宽比例/高度估算行数 + `load-more` 时间戳 + element 骨架~~（2026-12-13，证据：同报告 11/11）
- ~~ReSvgPreview 沙箱预览组件（前端净化 + sandbox iframe，空令牌渲染 `sandbox=""`）~~（2026-12-14，证据：前端探针 17/17、vue-tsc `EXIT=0`；后端 `SvgSanitizerTest` 10/10；验收报告 `01-AI控制台/Qwen-SVG生产级验收`）
- ~~ReTable 骨架与时间戳增强收尾（最后一列上限、错峰封顶、本地追加时间戳、缓存浅拷贝）+ Ctrl+A 全选当前页~~（2026-12-14，证据：同报告「增强收尾」17/17；骨架 `[60,240,90,260]`、错峰 ≤600ms、两路 `load-more` 时间戳、Ctrl+A 60/0 与输入框避让）
- ~~ReTable 虚拟表追加骨架不重现 + 缓存浅拷贝~~（2026-12-14，证据：同报告「增强续验」6/6；虚拟追加 363ms 且骨架恒 0、缓存刷新时间戳两次不同）
- ~~ReTable 快捷键增量（Esc 清空本页、Home/End 首/末页）+ 高表骨架按实测高估算~~（2026-12-14，证据：同报告「快捷键增量」8/8；Ctrl+A 10/0、End→51/Home→1、高表骨架 26 行）
- ~~ReTable 多表键盘归属全局仲裁（焦点优先、hover 兜底，只处理激活表）~~（2026-12-15，证据：同报告「多表归属」3/3；焦点 A 只翻 A、Ctrl+A 只选 A、失焦后 hover B 兜底）
- ~~ReTable 骨架全高自适应（容器 `height:100%` 撑满空块 + 双引擎贴顶对齐 + `measureSkeletonHeight` 并入 RO 跟高链）~~（2026-12-15，证据：同报告「骨架全高自适应」5/5；vxe/element 高表 skelH=bodyH gap=0、小表按实高、暗色成立）
- ~~ReTable 五项增强（滚动定位/rowStyle/刷新条/空态动作/加载失败双路提示/exportCsv）~~（2026-12-15，证据：同报告「五项增强」10/10；双引擎行样式、定位/回顶、刷新条明暗、失败条+重试恢复、CSV 下载实证）
- ~~ReTable 剩余增强（数字格式化/固定列贴边阴影/选择范围 loaded/帮助面板四条同步/设置面板分组）~~（2026-12-15，证据：同报告「剩余增强」5/5；`1,234,567.89`+右对齐、固定列阴影、Ctrl+A 选 40 条已加载、帮助面板全集）
- ~~ReTable 列头过滤 + 单元格键盘导航（本地/远程双路过滤；cellNav opt-in ↑↓/Space）~~（2026-12-15，证据：同报告「列头过滤 + 单元格键盘导航」4/4 + 5/5；异常行 10 行过滤、远程 statusIn 参数、焦点行移动与空格勾选）
- ~~ReTable/ReSearch 全量回归复测（四批统一验收 + 定向类型检查 + 编码校验）~~（2026-12-15，证据：同报告「全量回归复测」10/10；定向 vue-tsc 本轮文件零新增、BOM=0/FFFD=0）
- ~~ReTable 继续增强三项（日期格式化/element 滚动触底/分组小计 vxe 多行 footer）~~（2026-12-15，证据：同报告「继续增强三项」3/3；日期双形态、分组三行求和、element 真实滚轮 20→60 追加）
- ~~ReTable 下一批增强（过滤全选/反选、汇总跳日期列、exportExcel 原生 xlsx）~~（2026-12-15，证据：同报告「下一批增强」5/5；badge=3 全选、反选对称差、日期格留空、xlsx 解包验 sheet）
- ~~ReTable/ReSearch 再下一批（slot 记忆、汇总跳 id 列、表头全选联动 loaded、导出 scope=all 本地全量）~~（2026-12-15，证据：同报告「再下一批增强」5/5；slot 回填、footer 仅金额、表头全选 30 与全清、CSV 31 行全量）
- ~~ReTable/ReSearch 第三批（列过滤按 tableId 记忆+一键清空、导出文件名带范围、记忆只存非空）~~（2026-12-15，证据：同报告「第三批增强」6/6；存档落盘/重挂恢复、设置面板计数、清空删键、文件名 `当前页`、空值删键）
- ~~ReTable/ReSearch 第四批（过滤候选带行数、空态清除筛选同时清列过滤、设置面板恢复默认、同 id 记忆告警）+ 修复 ReEmpty plot 布局不渲染默认插槽（空态动作/重试按钮此前从不显示）~~（2026-12-16，证据：同报告「第四批增强」6/6；面板 `正常 (10)`、空态 0 行按钮在并一键恢复、恢复默认回 props 快照）
- ~~ReTable 布局切换动画（table / view / card 三向 FLIP：切前按行序取矩形与实际圆角、切后按同索引位移+双轴缩放(夹 0.6~1.6)+圆角补偿+淡入、索引错峰 25ms、时长 560ms、最多 40 单元；watch 钩住所以工具栏与受控 `layout` 双路径都覆盖；`prefers-reduced-motion` 与无 `Element.animate` 时直接切）~~（2026-12-16，证据：同报告「布局切换动画」5/5；三向单元动画各 20 条、首帧 scale 双参数与 borderRadius 补偿实测、reduce 下 0 条；截图 `48/49/50` 飞行中+落定）
- ~~全组件布局切换过渡与启停（`components/shared/switchAnimation.ts`：`installUi` 装全局 mixin，凡声明 `layout` 的 Re* 组件在 layout 变化后对根元素做淡入+上移 6px+微缩；全局开关 `koi:ui:switch-animation` + 组件级 `switch-animation` prop + `cancelAllSwitchAnimations`；`animateSwitch` 返回 `Animation` 并打 `__koiSwitch` 标记，ReTable FLIP 经 `trackSwitchAnimation` 纳入同一撤销集合）~~（2026-12-16，证据：同报告「全组件布局切换过渡与启停」7/7 + 第二批 5/5 + ReTags 补测 3/3；11 个组件 + ReButton/ReForm/RePassword/ReEmpty/ReStatCard/ReImageGroup/ReTags 各起过渡、ReTable FLIP 10 单元、prop=false 覆盖全局、全局关后 0 条且重开即恢复；截图 `51/52/53/54/55`）
- ~~ReSearch 按 id 记忆回填（`id` 定命名空间 + `remember` 默认开，受控非空值优先、重置清存档）~~（2026-12-15，证据：同报告「ReSearch 按 id 记忆回填」4/4；落盘/关记忆不落/重进回显/重置清档）
- ~~功能矩阵与 SPI 矩阵扫描填充~~（2026-12-14，证据：源码扫描 SPI 索引/@Spi/端点/依赖，汇总 temp/module-fill-report.txt；gen-module-docs -Verify）
- ~~ReChart `type="isometric"` 柱面按行色回退~~（2026-12-14，证据：报告 `04-系统/在线用户/在线用户.md` chart 14/14；每柱写 `--iso-color`，`color-mix` 不可用时正面/右侧面按行纯色区分）
- ~~窗口壳最大化/还原几何过渡（180ms）+ reduced-motion 关闭规则~~（2026-12-14，证据：浏览器 h18 6/6、h19 1/1（全套 117/117）；报告 `06-设计系统与组件/ReDialog与ReDrawer窗口壳生产级验收`）
- ~~最大化前几何备份（还原回原自由矩形）+ Ctrl/Cmd+M 快捷键最小化 + 浮标标题完整显示~~（2026-12-14，证据：浏览器 h21 7/7；报告同上）
- ~~koi 全屏合并为最大化（A 方案：无独立全屏按钮，旧 props/emits 保留兼容别名，default/modern 主题不动）~~（2026-12-14，证据：浏览器 h4 3/3、h22 3/3，全套 131/131；行为探针 42/42；报告同上）
- ~~ReDrawer 内侧边缩放（resizable）：共享缩放核心弹窗/抽屉共用，抽屉按 direction 只开内侧边，松手经 windowStorageKey 落盘~~（2026-12-14，证据：浏览器 h23 5/5，全套 136/136；行为探针 42/42；报告同上）
- ~~抽屉四向缩放与上下限验收（h24）：ltr 东/ttb 南/btt 北三向贴边不动 + minSize/maxSize 钳制到界外停界上~~（2026-12-14，证据：浏览器 h24 8/8，全套 149/149；报告同上）
- ~~浮标键盘激活通道复验（h25）：Enter/Space 按键能送达按钮但两条 CDP 通道不合成为原生 click，属通道限制非产品缺陷，如实标注未实测~~（2026-12-14，证据：浏览器 h25 1/1（仅可聚焦断言），全套 150/150；报告同上；状态=未实测待真键盘，按钮为原生 `<button type="button">` + `@click`）
- ~~窗口壳无障碍与一致性增强（h26）：焦点环盒内化（工具栏/浮标/热区 outline-offset -2px）、浮标读屏名带标题、最大化 `aria-pressed`、最小化 `aria-keyshortcuts`、缩放热区键盘步进（方向键 10px/Shift 1px + aria-valuenow 钳位）、抽屉 `resize`/`resize-end` 事件与 `windowStorageKey` 最大化态记忆（共享钩子 `getStoredMaximized` 同步落位）~~（2026-12-15，证据：浏览器 h26 12/12，全套 163/163、68 张截图；定向 vue-tsc EXIT=0；报告同上）
- ~~窗口壳 P1 增强（h27）：焦点归还（共享 `koiWindowFocus`：打开进窗/关闭还打开者/最小化转浮标恢复钮）、最大化视觉提示（标题左缘 3px 品牌色条）、浮标溢出折叠（共享栈上限 8 条、「+N 更多」↔「收起」互斥切换）、未保存指示（`hasUnsavedChanges` 标题圆点 + 浮标脏点）~~（2026-12-15，证据：浏览器 h27 14/14，全套 177/177、76 张截图；定向 vue-tsc EXIT=0；报告同上）
- ~~窗口壳 P1 剩余两项（h28）：多窗级联偏移（弹窗 `cascade` prop，进程级打开序右下阶梯 24px×8 档回绕钳回视口，抽屉贴边不参与）、已最大化抽屉标题拖动还原（`dragOnMaximized` 默认开，越过 28px 阈值还原贴边并跟手，false 时保持最大化）~~（2026-12-15，证据：浏览器 h28 8/8，全套 189/189、81 张截图；定向 vue-tsc EXIT=0；报告同上；旧登记 187 系逐段加和笔误，2026-12-15 已订正为 189）
- ~~ReSelect/ReInput/ReRadio 历史与锁定改造（最近存 id、card #430、create #473、ReInput 历史+ghost、ReRadio locked #410）~~（2026-12-15，证据：浏览器真点 31/31；报告 `06-设计系统与组件/ReSelect等四组件历史与锁定验收`，截图 19 张）
- ~~ReInput 快捷提示收进输入框右侧（历史条由 body Teleport 整宽浮层改为 wrapper 内 absolute 右对齐紧凑条，el/modern 两布局统一）~~（2026-12-15，证据：框内复验探针 G01–G08 8/8；截图 `01-01-el-inside-right.png`/`02-02-modern-inside-right.png` 同目录）
- ~~四组件增强三批（ReSelect 批量跳记/远程历史回显/card 搜索回传/createdValues 落盘/多选已选计数；ReInput el ghost 框内叠字/modern Enter 补记/act 滚动/窄框全宽；ReRadio 锁徽标角标；MessageBox lucian 关闭钮+prompt 校验）~~（2026-12-15，证据：增强探针 16/16；报告同上「增强复验」章节）
- ~~监控 8848 UI/功能增强（RePanelError 错误文案归一，禁止类名直出）~~（2026-12-15，证据：`state.ts` 定向类型检查零命中目标文件；浏览器复验数据源/主机页无裸 AxiosError，报告《监控管理平台生产级验收》§2026-12-15）
- ~~ReCostText 大数自动进位（运行记录耗时不再裸报毫秒）~~（2026-12-16，证据：真实运行记录 2 条显示 `19s` / `56m 12s`、无 `\d{5,}ms` 裸值、`.re-cost-text` 6 个；探针 `temp/monitor-run-direct.mjs` 3/3，结果 `截图-20261215/results-run-direct.json`）

- ~~ReText 剧透遮罩（`spoiler`）：颗粒噪声盖住正文、点击/回车飞散揭示、再次隐藏、「再次隐藏」按钮、键盘焦点转移、`prefers-reduced-motion`、与 focus 互斥降级~~（2026-12-16，证据：浏览器真点 17/17（探针 `test/ui-retext/spoiler.mjs`，截图与 results.json 入报告 `06-设计系统与组件/ReText剧透遮罩`）；定向 vue-tsc 本轮文件零新增错误）
- ~~ReText 第二轮增强（契约与体验）：`spoiler.revealed` 初始揭示生效（用户交互后以交互态为准）、长文颗粒按行盒面积分摊上限、`spoiler` 与 `focus` 同口径剥离 `truncated`/`lineClamp`、默认插槽文本递归展开、`focus` 分句保留段落换行并支持 `language`、`spoiler.selectable`（默认不可选中）、`spoiler.mode: "dots" | "blur" | "block"`（blur/block 为纯 CSS 形态，不建 canvas/不起 rAF，`blurRadius` 可调）、「再次隐藏」改用 `ReButton`、键盘隐藏后焦点回遮罩、`role=status` 播报、canvas 上下文与颗粒色缓存、尺寸变化 120ms 防抖重播~~（2026-12-17，证据：浏览器真点 26/26（探针 `test/ui-retext/spoiler.mjs`；长文 5 行 12455 像素、初始揭示 pixels=0、`user-select=none`、截断类被剥离、blur `canvas=0/filter=blur(6px)` 且揭示 `none`、block `canvas=0` + 遮盖条 `color(srgb …/0.78)` 揭示后底色淡出），截图与 results.json 在报告同名目录；按当日口径日常不跑 build/vue-tsc 门禁）
- ~~ReText spoiler 收尾三项：`spoiler.tone` 自定义 block 遮盖条颜色（支持 `var(--token)`，缺省 78% `--text-tertiary`）；触摸链路（`hasTouch` 上下文 `touchscreen.tap` 真实命中）；多实例性能（12 实例 p95 16.8ms/60fps、离屏 IntersectionObserver 停帧、reduce 静止）~~（2026-12-17，证据：独立宿主 `temp/retext-demo` 真点 7/7（P01–P07，探针 `temp/retext-demo/perf.mjs`），截图 `tone形态-自定义遮盖色/触摸-揭示/性能-离屏停帧.png` 与 `results-perf.json` 在报告同名目录；**探针坑**：性能段必须先 `scrollIntoViewIfNeeded` 再测「可见时动画」，否则离屏停帧会被误判成「不呼吸」）
- ~~ReText focus 翻页控件（opt-in）：`focus.controls=true` 时正文下方渲染「上一句 / N / M / 下一句」，首末句禁用对应按钮，与悬停/键盘同一套 `setFocus`；默认关闭保持纯阅读面~~（2026-12-17，证据：浏览器真点 29/29（新增 R27–R29：`1 / 3` 起始 + 上一句禁用、点下一句到 `2 / 3` 且高亮 `data-re-sentence=1`、点上一句回 `1 / 3`），截图 `focus翻页-起始.png` 与 results.json 在报告同名目录）
- ~~ReText 截断增强：`tooltip`（`truncated`/`lineClamp` 且内容确实溢出时全文挂原生 title）与 `expandable`（溢出时出现「展开/收起」，展开后剥离截断，`expandLabel`/`collapseLabel` 可配）；同时统一「`text` 属性与默认插槽二选一、显式 text 优先」~~（2026-12-16，证据：独立宿主 `temp/retext-demo`（15799，自带 `el-text.css` + 320px 约束容器）真点 7/7（`scrollW=2602>clientW=302`、`titleLen=158`、展开/收起往返、短文本无入口），结果 `results-trunc.json` 与截图 10/11 在报告同名目录；**文档宿主 8795 未引 `el-text.css`，截断在该站测不出来，勿据此判缺陷**）
- ~~ReLayout 增强四项（描边图标集、页签贴合宽度/文件夹后缀/预览斜体、文件树长路径折叠与悬停展开、编辑区 highlight.js 提供者与配置落盘）~~（2026-12-15，证据：`VITE_EXIT=0`；类型复跑本轮文件零命中（余为他方在途 `ReTableEnhLab.vue`）；浏览器真点：状态菜单行尾 LF/编码 GBK 回读、查找 1/6 且 36 字符高亮、配置字号 16px 落盘 `lab.re-layout.config.v1` 并重载恢复 16px、页签关后宽度锁定 180、大纲分形 SVG 24）
- ~~ReLayout 其余增强（页签命令真实落点复制/树定位/只读回执=工具条回执 `已复制：…` 且剪贴板回读、搜索历史下拉与树/列表切换、ReTable 头槽写法修复使整站重新可构建）~~（2026-12-15，证据：`VITE_EXIT=0`；浏览器真点：复制路径回执与剪贴板一致、文件树选中 `DebeziumPolledDirectory.java`、搜索回车 `polled` 入历史下拉且点选回填、布局切换平铺 6 行带文件名；正式截图见 `temp/docs-mount/prod/` 各轮存档，本轮 CDP 截图超时未新增图）
- ~~ReLayout 正式演示纠正（底部配置锚定浮层、大纲行单行、页签菜单回执、实验室点左侧切右侧）~~（2026-12-15，证据：`VITE_EXIT=0`；浏览器真点：点 `pom.xml` 右侧首行变为 XML 声明、点 `DebeziumPolledDirectory.java` 右侧变为包声明且 16 行、底部配置浮层锚定按钮上方（底边 ≤ 按钮顶）、大纲图标与文字同行（行高 20、图标 y 与文字 y 差 ≤3）、页签条五项不重叠且长名截为 `DebeziumPolledDirectory.`、页签右键 15 项可点且复制路径回执浮卡+剪贴板一致；正式截图 `temp/docs-mount/prod/shots-virtual/enhanced-restored-2.png`）
- ~~页签最大宽可配 + 大纲箭头同行修复（`maxWidth/minWidth` props 与配置滑杆落盘；compact 节点行改 flex 同行）~~（2026-12-15，证据：`VITE_EXIT=0`；浏览器真点：调最大宽 180→260 后长页签宽变 260 且 `lab.re-layout.config.v1` 含 `tabMaxWidth:260`、大纲首行箭头/图标/文字中心线同行（612/613/612）；正式截图 `temp/docs-mount/prod/shots-virtual/tab-outline-fix.png`）
- ~~ReLayout 收口三项（页签宽度下沉外壳 `tabMaxWidth/tabMinWidth`、语言手动覆盖与副窗格独立语言、右侧分屏真实打开）~~（2026-12-15，证据：`VITE_EXIT=0`；浏览器真点：外壳根变量 `260px`、状态菜单选 TypeScript 后状态栏回读 TypeScript、向右拆分副窗格出现（x=835,w=1138）且可关闭；正式报告 `06-设计系统与组件/ReLayout工作区实验室正式演示验收`，截图 3 张同目录）
- ~~ReLayout 分屏补全（向下拆分与移到新窗格真实落点）~~（2026-12-15，证据：`VITE_EXIT=0`；浏览器真点：向下拆分副窗格以 column 打开且回执 `已拆分到下方窗格`、关闭即收；移到右侧后主窗格不含 README 且副窗格标题为 readme；大纲复测中心线 612/613/612、标题与数据同列 45px）
- ~~ReInput 历史条窄形态改按「输入框自身宽度」判定 + ReSelect square 多选补记历史 + 远程历史显示真实名称~~（2026-12-15，证据：复验 16/16（`temp/history-accept/probe-narrow.mjs`）——视口固定 1280 只改宿主宽度 720→200→720，el/modern 两布局 `is-narrow` 正确切换且可逆、窄态贴边 6px；square 多选点选两项后 `field-history:square-accept` 落 `["sq-c","sq-a"]`、取消选中不删历史；远程 loader 第二次起不再返回 r-2 时，「最近」区仍显示「远程乙」而非裸 id；定向 vue-tsc 本轮文件零命中，截图与结果 JSON 入报告同名目录）
- ~~ReSelect square 键盘/读屏 + ReInput 历史 combobox 语义、清空全部、跨标签页同步~~（2026-12-16，证据：浏览器真点 44/44（`temp/history-accept/probe-a11y.mjs`，Playwright 自带 Chromium——vite dev 页 Obscura 跑不起来）——square 单选 `radiogroup`/三项 `radio`、`aria-checked` 与模型同步、roving tabindex 恰 1 项、Tab 落已选项、`ArrowRight` 只移焦不改值、`Enter`/`Space`/`End` 选中、禁用组全部 `tabindex=-1`；多选 `group`+`checkbox` 切换；ReInput el/modern 两布局 `role=combobox`、`aria-expanded` 随面板、`aria-controls` 等于面板 id、`aria-activedescendant` 指向 `role=option` 的项、「清空」后 localStorage 条目归零且面板收起、另一标签页清空后本页在无交互下 1.2s 内自动收敛（`panel=false/items=0/stored=0`）；定向 vue-tsc `packages/ui` 本轮文件零命中（余 15 条来自他人在途 ReChart/ReTable/ReLayoutSearch 等）、`packages/utils` tsc `EXIT=0`；截图 8 张与 `a11y-results.json` 入报告同名目录）
- ~~ReInput ghost 不再出现在只读/禁用输入框（`ghostVisible` 统一判定，el 与 modern 两布局共用）~~（2026-12-17，证据：浏览器真点 13/13（`temp/history-accept/probe-ghost.mjs`）——把旧条件退回后同一探针实测 9/13 变红（只读 el 与只读 modern 各两处 `ghost=true`），修复后只读两布局 ghost 与面板都不出现、`ArrowDown`+`Enter` 值仍为 `al`、可写实例 ghost 后缀仍为 `pha`；截图 4 张与 `ghost-results.json` 入报告同名目录；vue-tsc `packages/ui` ReInput 零命中）
- ~~搜索多文档与历史落盘（遍历全部打开页签分组、点选切页签定位、按文件替换与全部替换、历史落盘重载恢复）~~（2026-12-15，证据：`VITE_EXIT=0`；浏览器真点：查 `Debezium` 得 4 文件 10 结果、回车 `polled` 后 `lab.re-layout.search-history.v1` 含 `polled` 且重载聚焦下拉可见；正式截图 `search-multi-doc.png` 同报告目录）
- ~~搜索组图标与历史下拉修正（组图标统一走描边、历史下拉定位改 `calc(100% + 2px)` 不再盖住输入框、Markdown 记号改为 Winc `#`）~~（2026-12-15，证据：`VITE_EXIT=0`；浏览器实测 4 组图标 `strokeIcon=true`、历史 top=259 与输入 bottom=259 相接不重叠；截图 `search-final.png` 同报告目录）
- ~~页签条布局与图标修正（外层 `has-slot` 去双重内缩、`ReLayoutTabs` 改 `flex:1`、空 `.re-layout__tab-actions` 不再白占 16px；页签图标改 Fluent 文件图标 `ReFileIcon` 15px）~~（2026-12-16，证据：`VITE_EXIT=0`；浏览器实测页签条宽 568 与外壳一致（fills=true）、首签内缩 8px、5 个图标均为 `IMG` 15px（非笔画字符）；截图 `tabs-fixed.png` 同报告目录）
- ~~纯图标控件扁平化与状态栏逐项点验（`ReButton` 新增 `flat`：覆盖 EP 变量实现无边框无底色、hover 铺 `--ws-hover`；侧栏配置/收起、大纲展开、分屏关闭、状态栏配置改 `flat`；大纲标题行 hover 不铺按钮底色；状态栏 8 项真点）~~（2026-12-16，证据：`VITE_EXIT=0`；浏览器实测 4 个 `rs-btn--flat` 边框/底色均 `rgba(0,0,0,0)`；状态栏 8 项：分支浮层 5 项、时间 15:19→10:05、行尾 LF 生效、编码/缩进菜单齐全、语言选 TypeScript 后保持（映射表补 typescript）、配置浮层打开；截图 `flat-icons.png` 同报告目录）
- ~~ReLayout P0 交互补齐（侧栏开关与 `Ctrl+B/Ctrl+Shift+F/Ctrl+W/Ctrl+P` 四组快捷键、`Ctrl+P` 快速打开列已打开页签+未打开文件、大纲 `node-click` 跳行、分屏 4px 分隔条可拖 + 双击交换主副）~~（2026-12-16，证据：`VITE_EXIT=0`；浏览器实测 Ctrl+B 侧栏 true→false→true、Ctrl+P 列 9 项并打开 `DebeziumEnvironment.java`、点大纲 `start` 光标 行1→行13列17、拖分隔条主/副 627→363 / 623→886、双击后副窗格标题切到原主窗格；截图 `p0-interactions.png` 同报告目录）
- ~~ReLayout P1 交互补齐（页签拖拽排序 + 溢出下拉、编辑区拖拽选择、替换/输入标脏 + `Ctrl+S` 单页签保存）~~（2026-12-16，dev 实例实测：拖第 1 页签到第 4 位顺序变化且回执；17 页签时 `⌄` 出现并列出 17 项；第 3→9 行拖选生成 7 个选区块、光标 `行9列51`；全部替换 4 页签变脏、`Ctrl+S` 后活动页签 `is-dirty=false` 其余 3 个仍脏；截图 `p1-interactions.png` 同报告目录。构建被他会话在途 `ReSwitchAnimLab.vue` 语法错误阻断，本轮按「日常不 build」口径改用 dev 验证）
- ~~ReLayout P2 补齐（搜索 ↑↓ 键盘选择与 Enter 跳转、配置浮层补行高与缩略图开关、状态栏 `aria-haspopup`）~~（2026-12-16，dev 实测：状态层 `activeRow` 1→2 且 Enter 切到高亮行文件（DOM 高亮类因 dev 实例被看门狗回收未复测，如实标注）；配置浮层 5 行含 `行高 25px（自动）`/`缩略图`；状态栏 7 项 `aria-haspopup` = dialog/dialog/-/menu×4）
- ~~ReLayout 工作区实验室生产级全控件验收（构建产物 + 逐控件真点，42/42）与其暴露的 4 个真实缺陷修复~~（2026-12-17，证据：`VITE_EXIT=0` 后 `dist` 静态服务实测 **42/42 PASS**，结果 `results.json` + 42 张断言截图在 `D:\ch\验收报告\06-设计系统与组件\ReLayout工作区实验室正式演示验收\生产级验收\`，探针 `temp/lab-prod-accept/accept.mjs`。修复：① `ReLayoutSearch` 列表布局残留 `rowFlatIndex(file, match, index)` 导致切列表即 `TypeError` 整面板消失 → 改 `flatIndex` 并新增 `activeMatches`（列表=全量 / 树形=可见序列）；② 实验室「复制路径」只调 `navigator.clipboard` → 补 `execCommand('copy')` 兜底；③ `ReButton` square 分支硬写 `:aria-label="labelText"` 覆盖调用方显式 `aria-label` → 新增 `ariaLabel` 计算（显式优先、缺省回落 `tip`）；④ `ReLayoutMapCode` 作为 flex 子项默认 `flex:0 1 auto` 被内容宽度卡住（1600 视口下 map 宽 420 / 窗格 1278、缩略图浮在代码右缘）→ 实验室 `:deep(.re-layout-map){flex:1 1 auto;min-width:0}`。浏览器归属：Obscura 0.2.9 实测异步块（`Square.vue`）与编辑区不解析（`.re-button__tip-wrap` 子节点为空、`.rs-btn=0`、`map__line=0`），按仓规回退 Playwright 自带 Chromium 1.64.1；编码 `BOM=0/NOT_UTF8=0/FFFD=0`）
- ~~ReRailColumns 多栏容器 + AssetsView 三栏样板（声明式栏目、栏间复用 ReRailSplit 手柄、`flex` 吃剩余、宽度记忆与双击复位、`hideBelow` 隐藏次要栏、`stackAt` 窄屏堆叠；AssetsView 改「主机栏 | 工作区 | 快捷操作栏」，折叠 44px 与右栏收起重映射到栏目声明）~~（2026-12-16，证据：真实登录 + 浏览器真点 21/21（三栏/两条手柄/拖拽 268→348 并落 `assets.rail.width.v1`/双击复位/折叠 44px/右栏收起展开/反向手柄 208→288 独立持久化/800px 隐藏右栏/560px 堆叠/刷新沿用记忆/无 JS 异常），结果 `results.json` 与 6 张截图在报告 `06-设计系统与组件/ReRailColumns多栏布局/ReRailColumns多栏布局.md`；定向 vue-tsc 本轮文件零新增（基线 9 条 AssetsView TS7006 结果集一致），改动文件 BOM=0/FFFD=0；验载具为他会话 `serve-dist-osgi.cjs` 托管的同源 `dist`（09:57 构建，含本次 chunk）并反代 194:8082）
- ~~ScServiceManage 抽屉改第三栏（P2P 房间 / FRP 映射从 ReDrawer 内联到 `#col-aux`：ReTags 页签 + `v-show` 保活 / 关页签才卸载，烘焙 `service-manage.aux.width.v1` 宽度记忆）~~（2026-12-16，证据：真实登录 + 浏览器真点 20/20（初始两栏 320/1109 → 打开 FRP 三栏 320/658/440、两条手柄、ReTable 规则表、反向拖宽 440→520 并持久化、两页签切换仅 FRP 可见、全部关闭回两栏、重开沿用 520、夹具 `acc-aux-frp/room` 建后按 id 删除并回读归零、0 JS 异常），结果 `scsm/results.json` 与 7 张截图在报告同目录；定向 vue-tsc 仅剩既有 `importResult.items.filter(i => …)` TS7006，本轮零新增）
- ~~ReProgressDialog 进度动效统一（轨道抽成 `ProgressTrack.vue`：双段扫描 → 双段淡出 + 定值淡入，淡出后停帧；floating 运行中改用同一轨道并保留右侧真实百分比、终态仍用 `el-progress` 对勾；弹窗日志行浮入、状态胶囊换色过渡、reduce-motion 静止指示条）~~（2026-12-17，证据：文档宿主真实组件浏览器真点 **28/28**、0 页面异常、28 张断言截图 + `results.json` 在 `D:\ch\验收报告\06-设计系统与组件\ReProgressDialog进度动效与过程浮层\`；Obscura 0.2.9 打 vite dev 页 `navigation exceeded 30000ms deadline` + Worker import 失败（证据 `obscura-evidence.txt`），按仓规回退 Playwright 自带 Chromium；定向 vue-tsc 触碰文件 `EXIT=0`，三文件 `BOM=0/STRICT_UTF8/FFFD=0`）

## 5. 任务：进行中

- Argus 主机画像像素级复刻重构（2026-12-14 开始）：性能五卡/详情、进程右栏、底部浮层按 Argus 参考图密度重排到 Vue koi 令牌体系，接口走自有后端；ReChart 类目轴补 `categories` 数据修复已落地（`engines/echarts.ts`）；当前阻塞：工作区无 Argus 源码、仅有参考图与现有实现，且浏览器验收受共享 8848/8082 抖动阻塞；下一步：8082 就绪后在共享 8848 上逐控件复测右键恢复/横轴/刷新重试并截图
- ~~ReLayout 家族按 Winc 源码直译几何（文件树/大纲/面板标题行列位与描边细节对齐 koi 令牌体系）~~（2026-12-15，证据：`VITE_EXIT=0`；浏览器实测：状态栏高 26、页签条高 40、首页签高 26；文件树以侧栏左缘为基准箭头中心 18 / 图标起点 28 / 文字起点 48 且每层 +16；大纲首行中心线 645/646/645、面板标题文字与数据文字同列 45px；正式截图 `temp/docs-mount/prod/shots-virtual/geometry-verify.png`）
- IDEA 页签增强补缺（2026-12-15 开始）：副栏只调用一次懒加载器、溢出计数改「只数右侧 + 滚动停止补算」、右键显式加入/取消多选、全局页签 dirty 契约及右键关闭保护；已落码并完成登录后真实浏览器复验（亮/暗、dirty 确认取消后页签保留、右键加入分屏选择、分屏副栏无 `[object Promise]`、退出分屏；溢出计数 2026-12-16 在 15789 源码实例复验：最左 `+2` → 点击滚到最右且按钮消失，最右计数归零）。
- ~~ReMap3D 增强 + Google 3D 引擎（2026-12-14，证据：隔离宿主浏览器验收 21/21（双实例隔离、pin-click、四系同点规一化、2D/3D 维度、六底图切换含天地图无 Key 错误态+高德/Google canvas、Mars 三模式）；vue-tsc 定向零新增；秘密文件仅已失效旧 AIza 与 Gemini AQ. Key（实测 401），未写入源码）~~
- ~~2D 地图（@repo/re-map）底图与坐标对齐 + 双门户测试（2026-12-14，证据：re-map Google 瓦片改 https mt2、getCoordSystemByMapType 补 GOOGLE/TENCENT/CUSTOM→WGS84/GCJ02；ReMap3D coord.portal.test 10/10、re-map coord.portal.test 4/4；编码 BOM=0/FFFD=0）~~
- ~~ReMap 二维地图天地图层/跨源切换/飞线面板三缺陷修复 + 隔离宿主逐控件验收（2026-12-15，证据：浏览器真点 23/23、19 张截图；coord.portal.test ReMap 4/4 + ReMap3D 10/10；vue-tsc 本轮文件零新增；编码 BOM=0/NOT_UTF8=0/FFFD=0；报告 `06-设计系统与组件/ReMap二维地图/ReMap二维地图.md`）~~

## 6. 任务：未完成

- ~~全高填充大表骨架只占上部~~（2026-12-15 已落地全高自适应，证据同 §4「骨架全高自适应」5/5；DOM 安全上限保留 60 行）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`ReTable.vue`（主组件，vxe/element 双引擎 + 卡片/视图布局）、`types.ts`（`RePageResult`/`ReTableLoader`）、`ReTableCardView.vue`/`ReTableView.vue`（虚表行带窗口化）；`ReSvgPreview/index.vue` 与 `sanitize.ts`（SVG 沙箱预览与前端净化）；窗口壳唯一实现在 `components/shared/koiWindowShell.ts`（`createKoiWindowShellStack`/`sharedKoiWindowShellStack`/`koiWindowRaiseZ`）与 `KoiShellMinimizedDock.vue`，两侧主题只绑钩子。
- 三栏及以上主从布局用 `components/ReRailColumns`（声明式 `ReRailColumn[]` + `#col-<key>` 插槽）：它只管理栏宽/手柄/记忆/隐藏/堆叠，栏内容（ReTabs 头、ReTable、详情）由宿主决定；`ReRailSplit` 仍是手柄本身，页面不要再自拼「N 个 grid 列 + N 个宽度 ref」。**约定**：同一容器最多一个 `flex` 栏；`resizable:false` 的栏按 `width` 固定且不写偏好（折叠态 44px 就靠它）；`hideBelow`/`stackAt` 按**视口宽度**判定（与页面历史断点一致），容器宽度只用于算拖拽上限；栏内**不要**再写固定 `width`，否则会与栏位冲突（`AssetsView` 的 `.as-rail`/`.as-dock` 与 `ScServiceManage` 的 `.svm-rail`/`.svm-aux` 已改为由栏位控制）。不再用抽屉承载并列内容：`ScServiceManage` 的 P2P 房间 / FRP 映射就是 `#col-aux` + ReTags 页签（`v-show` 保活、关页签才 `v-if` 卸载）的样板。
- 当前有效口径：加载三信号只认 `loading`（外部）与 `dataLoading`（远程 loader），不认 vxe 的列重建伪 loading；`minLoadingTime` 只补同步取数差额，异步原样放行；缓存命中按同步处理并在浅拷贝上写时间戳（存档对象不改写）；骨架行用 div 占位不用 `<tr>`，双引擎同口径，末列骨架按 `minWidth` 钳制 ≤320、错峰延迟封顶 600ms，行数按表体高估算（容器 `height:100%` 撑满空块、双引擎内容盒贴顶对齐，DOM 安全上限 60）；颜色只用 `--el-*`。键盘快捷键走 `onShortcutKeydown`（全局唯一 owner 仲裁——`window.__reTableKeyboardOwner` 单例，焦点优先、hover 兜底，点行聚焦根建立归属；输入框避让、表格设置可关）：←/→ 翻页 + Ctrl/Cmd+A 全选/取消当前页（与表头全选框同口径，跨页已选保留）；本地模式翻页须回写 `update:page`（否则 v-model 读不到）。加载失败分两路：表体空走空态「加载失败+重试」、有旧数据走顶部错误条+重试（`loadError` 状态，`reload()` 开头清错）；`settings.refreshHint` 默认开（有数据静默刷新顶部细条）；`rowStyle` 与 `rowClassName` 同口径双引擎（与拖排序 cursor 合并）；实例方法 `scrollToRow/scrollToTop/scrollToColumn/exportCsv/exportExcel` 已暴露（行已在视口内直返成功、虚拟行按行高估算）。列级数值格式化走 `format{decimals,thousand,suffix,percent,negativeParens,date}`（formatter 优先、未写 align 时数值默认右对齐、日期默认居中）；固定列贴边渐变阴影常驻 wrapper/列上（零 JS）；`config.selection.scope` 只管快捷键路径（loaded 含滚动追加批次，状态层先行落盘）；快捷键帮助面板四条全（←/→、Home/End、Ctrl+A、Esc）随 scope 变文案。列头过滤（列级 filterable + 漏斗多选）本地切片前过滤、远程并入参数；`settings.cellNav` 默认关（opt-in，↑↓/格内 ←→/Space，焦点行 inset 主色框）。
- 易踩坑：`useDataSource` 的 `yieldToMain`（rAF+setTimeout）在 Obscura 下被严重节流、页内 `evaluate` 不执行，时序断言不能在 Obscura 判（真实 Chromium 跑）；vxe 暗色须同步 `data-vxe-ui-theme` 属性；骨架在 `#empty` 插槽渲染，宿主自带 `#empty` 时骨架不生效（插槽优先）；置顶层级到 `KOI_WINDOW_Z_CEILING` 回落时若 DOM 峰值已到顶必须仍超过在场浮层（`38b2ad415`），浮标栈必须共用一条（各建一条会在同一停靠位互相压住，`1239816f0`）；koi 全屏已合并：`fullscreen`/`showFullscreen` 等旧入参在两组件都有默认值 `false`，共享钩子初值必须用 `||` 合并（用 `??` 会被默认 false 短路，h22 实测），弹窗侧须显式给 `KoiShellHeaderActions` 传 `show-fullscreen=false`，否则子组件默认 `true` 会让「关旧入口」仍冒出最大化按钮；缩放取根元素不能只信组件实例 `$el`（生产构建下可能是代理对象、没有 `getBoundingClientRect`，h23 首跑实测），`drawerEl()` 已加 `.koi-drawer-shell` DOM 兜底；Obscura 只发 mouse 不发后续 pointermove/up，共享缩放核心拖拽中同时监听 `mousemove/mouseup` 兜底；EP 标题栏是流式块、无定位上下文，会盖住贴在抽屉根顶边的北边热区（h24 首跑实测 `elementFromPoint` 命中 `__header`），`--n` 已用 `margin-top:68px` 让到标题栏下方正文顶边。
- 最近一次大任务结论：见 §4/§5——门闸、骨架行、时间戳三轮均已浏览器验收通过（10/10、13/13、11/11），报告统一在 `06-设计系统与组件/ReTable加载体验/验收报告.md`；ReSvgPreview 见 `01-AI控制台/Qwen-SVG生产级验收`。布局切换动画（table/view/card FLIP，5/5）追加在同报告「二十三」节：动画挂在 `watch(activeLayout)`（`flush='pre'` 才能读到切前 DOM），单元选择器 `vxe-body--row` / `.re-table__view-item` / `.re-table__card`，双轴缩放各自夹 0.6~1.6、圆角按 `旧圆角 ÷ sx` 补偿、单次上限 40 单元；after 取不到要重试两轮（vxe 列宽重排需两帧）。**两条实测否掉的方案**：均匀 `scale(s)` 单值在 view→card 会把整卡放大到互相重叠成白板；参考稿的「文字后到」延迟淡入前提是卡片有缩略图撑视觉，纯文字单元藏 300ms 会读成空白卡，只保留整单元淡入。全组件过渡（7/7 + 第二批 5/5 + ReTags 3/3）见同报告「二十四」节：机制在 `components/shared/switchAnimation.ts`，`installUi` 装全局 mixin 自动覆盖所有声明 `layout` 的 Re* 组件；**fragment 根沿锚点先向后、再向前找同父元素**（换分支后新根常被插到锚点之前，只向后找永远落空），并用开发态 `__vueParentComponent` 链校验该元素确属本组件（防误伤相邻组件）；`ReSwitch` 这类 `component :is` 会连换两次根，必须等「同一元素连续两帧且 isConnected」再下动画，早一帧会落在被替换掉的节点上（表现为「没动画」），并补一次「换根就把动画改挂到新根」；组件级 `switch-animation` 只能读 **vnode 上的原始 prop**（类型化 boolean 未传时会被归一成 false，读 `props` 会把「没传」当「显式关闭」）；**主题化包装组件的 `layout` 落在 `$attrs`**，watch 要同时看 `$props.layout ?? $attrs.layout`，否则 `ReTags/ReForm/ReImageGroup` 这类异步外壳永不触发；文件名是 `index.vue` 的组件推断名不带 `Re` 前缀，开发态用 `type.__file` 兜底（并建议显式 `defineOptions({name})`）。同一元素被外壳与内层各触发时，`animateSwitch` 会先取消该元素上的旧过渡，避免两段叠一起抖动。
- ReLayout 家族三条可复用口径（2026-12-17 生产级验收 42/42 得出）：① **显式 `aria-label` 必须优先于 `tip`**（`ReButton` square 分支原先把 `tip` 硬写进 `:aria-label`，把「关闭配置」降级成「关闭」）；② **`ReLayoutMapCode` 是 flex 子项，宿主必须给它 `flex: 1 1 auto; min-width: 0`**，否则根宽=内容宽（短文件时编辑区只占 1/3、缩略图浮在代码右缘，1600 视口实测 420/1278）；③ **搜索结果的高亮索引要与当前布局同一份序列**——列表布局平铺全部匹配、树形布局跳过折叠文件，两者共用一套索引会在切布局时报 `Cannot read properties of undefined (reading 'id')` 并把整块面板卸载（`activeMatches` 已按布局分支）。另：`navigator.clipboard` 在无权限/非安全上下文必 reject，页面级复制一律带 `execCommand('copy')` 兜底。
