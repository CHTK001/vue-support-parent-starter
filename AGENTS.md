# AGENTS.md — vue-support-parent-starter

> **模块边界与依赖铁律：[`../规则.md`](../规则.md)（`D:\ch\project\规则.md`），动手前必须先读并遵守。违反 R1/R2 = S0 严重 bug。**
> 全局规则：`C:\Users\Administrator\.config\opencode\AGENTS.md`；源码编辑红线：`C:\Users\Administrator\.agents\GLOBAL-SOURCE-EDITING-RULES.md`。

## 本仓库定位

Vue3 Turbo monorepo（`apps/` + `packages/`）前端工程。

## UpdateProvider 页面定位（2026-12-01 用户定版）

- **动态库页（下载与修复）以本机库检索为主**：默认进入 Native 文件检索，扫描本机动态库；只有服务器缺库时才走在线下载/部署。部署记录是辅助入口，不是首页主轴。
- **软件目录是软件备份库**：页面负责把安装包下载并留存到软件目录，操作文案用“备份/已备份/下载备份”，不要按“安装更新器”定位。
- **已安装页更新直接安装**：更新包先落到系统设置的可配置临时目录，安装阶段串行（一次一个），安装完成后由用户在设置页清理临时文件；临时目录不得等于软件目录或其父目录。

## AI 应用 UI 重构范围（用户 2026-11-28 明确）

- `vue-support-ai-starter` 的整体框架保持原样；只重构各菜单进入后的内部页面和组件。
- 不重设计全局导航、全局侧栏、顶栏、框架布局及设置侧栏的装配方式；不得套新的双栏壳或全站覆盖样式。
- 视觉方案比较、布局优化与逐控件验收均落在内部页面/组件范围，保留真实接口、权限与业务功能。

## 三条铁律（摘要，全文以 `规则.md` 为准）

1. **R1 禁止业务穿插**：前端不得实现后端业务规则；判重、级联、归属、校验等以后端为准，前端只做展示与交互。
2. **R2 禁止穿透**：只调用后端契约接口，不假设表结构、不绕过接口直连数据。
3. **R4 复用优先**：通用组件/工具先进 `packages/`，不在各 `apps/` 里复制一份。

## 应用装配入口（PC / 小程序统一）

- 唯一入口 `@repo/app` 的 `createContextApp`，新增 `platform`：`"web"`（缺省）/ `"wechat-miniapp"`。
- Web 分支 = `createVueApp`（vue-router / pinia / axios / localStorage）；小程序分支 = `@repo/app/wechat-miniapp`（uni storage / uni.request / token / `ctx.sse`），源码在 `turbo/app/src/wechat-miniapp`。
- 小程序上下文的出口是固定的：`storage` / `token` / `http`（只有 `request`）/ `sse`（只有 `stream` + `supported`）/ `unwrap`。**不做令牌续期**（无 refresh、无常驻定时器，401 直接清令牌回登录页）、**存储不加解密**（小程序沙箱本身隔离）；流式只能经 `ctx.sse`，业务层不得自己解析字节流或另开 `uni.request`。
- 重载收窄：`{ platform: "wechat-miniapp" }` 字面量 → `MpAppBuilder`，其余 → `VueAppBuilder`；PC 应用保持不写 `platform`。
- 平台差异用「接口 + 实现」表达：`turbo/app/src/platform/types.ts`（`AppPlatformAdapter`）+ `web.adapter.ts` + `registry.ts`（查表一行分发），入口不写 `if (platform === ...)`。**包根只装配 web**：小程序适配器不进包根注册表（静态引入会把 uni 运行时拖进所有 Web 应用的模块图），小程序走 `@repo/app/wechat-miniapp` 专用入口 + vite alias（与 React 移到 `@repo/app/react` 同一先例），Web 侧误传 `platform: "wechat-miniapp"` 运行时指路报错。新增 Web 平台 = 新增实现文件 + 注册一行。
- 小程序工程 `apps/vue-support-ai-miniapp-starter` 也只写 `import { createContextApp } from "@repo/app"`（与 PC 同一行）；构建期用 vite alias + tsconfig paths 把 `@repo/app` 解析到 `turbo/app/src/wechat-miniapp`，避开包根的 `virtual:uno.css` 等 Web 副作用，不新增 workspace 依赖链接。
- 业务服务层复用 `@pages/ai/src/services/modules/*.api.ts`（只依赖 `this: ApiContext`），**不要**再建 `pages/wechat-miniapp-core`；平台差异只允许落在传输适配（`_request` / SSE）。
- 小程序 UI 用 `wot-design-uni`，组件走 `pages.json` 的 easycom 通配符（`^wd-(.*)`）：模板里所有 `wd-*` 零 import 可用，按模板用量打包；**不要**用 `import.meta.glob` 收集全量组件（小程序编译器要求 `components` 静态可解析，glob 结果进不了 `usingComponents`）。需要严格校验某组件 props 时可单独局部 import，两者可共存。PC 用 `@repo/ui`；两端只共享设计令牌，**不要**把 `wd-*` 组件或 `@repo/ui` 组件互相搬。
- 小程序自建组件放 `src/components/<name>/<name>.vue`（同样由 easycom 自动登记，模板零 import）；AI 输出的富文本走 `src/utils/markdown.ts` 的轻量子集 AST + `markdown-body`/`md-inline` 渲染，**不要**引入产出 HTML 的 Markdown 库（`mp-weixin` 无 DOM，`v-html` 不可用）。
- **独立页面应用绕过 `@repo/app` 引导时必须自收首屏 loader**：createVite 共享模板注入的 `#app-loader`（`public/loader.js`，fixed 全屏、z-index 9999）平时由 `createVueApp` 的 `hideAppLoaderWhenReady` 收起；不走共享引导的裸 `createApp` 应用（如 `pages/logger`）若不自行「路由 ready → 双 rAF → `window.hideAppLoader()`」，遮罩会永久盖在页面上拦截一切点击（表现：应用功能全部正常，但浏览器自动化所有 click 因 "sys-loader-shell intercepts pointer events" 超时）。写法参照 `pages/ai/src/main.js`。

## 渠道管理口径（跨仓库硬约束）

- 渠道管理**整体**属于后端 `spring-support-account-starter`；页面只调用 account 提供的渠道管理 API（如 `/api/channels`、`/api/providers`）。
- 后端 ai-starter 只是 `FreeChatClient` 消费方，前端不得依赖 ai 侧的渠道实现细节。
- 模型数量、开关、连接等展示口径必须与「已开启渠道 × 已开启模型」一致，不得用前端兜底掩盖后端数据问题。

## 样式与主题口径（koi 设计令牌，2026-11-24 用户定版）

- 页面/组件样式中的颜色、阴影、圆角、缓动等**一律引用系统 vue 体系的 koi 变量**；禁止在业务样式里硬编码 hex/rgb 色值或自造局部颜色变量。
- 令牌唯一来源：`packages/theme/src/styles/tokens.css`——`--brand-*`（品牌）、`--bg-*`/`--border-*`/`--text-*`（中性）、`--status-*`/`--pulse-*`（状态）、`--sev-p*`（告警级别）、`--metric-*`（指标）、`--proto-*`（协议）、`--shadow-*`/`--radius-*`/`--focus-ring`/`--ease-out` 等；Element Plus 组件变量使用 koi 主题映射后的 `--el-*`（`packages/theme/src/themes/koi/styles/`）。
- 需要新令牌时先进 tokens.css 的 koi 体系再在页面引用，不要页面私设；主题相关改动须在明暗两套主题下都验证。
- **嵌入组件不再外加边距（2026-11-24 用户定版）**：Re* / Element Plus 等组件自带内边距与留白（如 el-card 的 body padding、ReTable 的容器留白、el-form 的项间距），把组件嵌入页面/卡片/区块时，**不要在外层容器再叠一层 padding/margin 把它包起来**——双重边距是布局发虚、对不齐的常见根因。调整间距只在布局层用 flex/grid `gap` 排布，或用组件自身暴露的间距变量；禁止「组件自带边距 + 包裹 div 再加边距」的写法。
- **多栏布局优先复用 `packages/ui` 组件（2026-11-30 用户定版）**：列表 + 详情主从分栏统一用 `@repo/ui/re-rail-split` 的 `ReRailSplit` 处理拖拽、双击复位与宽度持久化，页面只负责左右栏内容；需要多面板 / 页签拆分的工作台用 `ReSplitLayout`。不得在业务页用自定义 grid + 拖动逻辑重做同一套分栏能力，否则宽度持久化、键盘微调、窄屏折叠等功能会反复缺失。

## 备份中心与失败状态（2026-11-30）

- 8848 当前后端的 `/ms/datasource/database-backup/*` 返回 404，历史兼容路径 `/ms/monitor/database-backup/*` 返回 200；备份中心 API 统一使用后者，后端新实现继续兼容该路径。
- 面板/页面级失败、服务器不可用、网络失败、鉴权失败与资源不存在统一使用 `@repo/ui/re-error-state`；不要再手写错误文案加裸重试按钮，也不要求一次性替换所有存量页面。
- 备份中心左侧操作区不再保留独立方形刷新按钮；目标、任务状态与历史失败时由 `ReErrorState` 提供就地重试。

## 交付闸门

`pnpm build` / 类型检查通过；改动页面的关键控件必须真点验证（含删除类：点到确认框后取消）；写入类操作验证后必须还原数据。

- **定向类型检查跑法**：node 直跑 `node_modules/.pnpm/vue-tsc@*/node_modules/vue-tsc/bin/vue-tsc.js -p <包级tsconfig> --noEmit`；tsconfig 放工作区 `temp/`（include 触碰文件 + `pages/ai/src/types/**/*.d.ts`，extends `pages/ai/tsconfig.json`），勿跑 pages/ai 全量（3GB 内存红线）。`pnpm --dir <app> exec vue-tsc` 会误报 Command not found；本机 `bash` 解析到无发行版的 WSL，不可用。（2026-11-24 pages/server 实证两坑）`temp/<子目录>/` 下的 tsconfig：include 相对路径要写 `../../vue-support-parent-starter/...`（从 temp 子目录起算，写 `../` 会 TS18003 无输入）；须显式 `"types": []`——extends 链带来的 `vite/client` 按 typeRoots 从 temp 目录向上解析，找不到 vue-support-parent-starter/node_modules 即 TS2688。验证「零新增错误」用基线对照：备份改动文件 → `git checkout -- <改动文件>` 还原 HEAD → 同一 tsconfig 复跑 → 从备份恢复，两轮错误集一致即本改动零新增（基线里 packages/theme、packages/ui 源码有既有 TS7006，会经 paths 映射被拉进程序，属背景噪声）。注意（2026-11-25 实证）：新增行会使后续报错行号整体后移，两轮错误集应按「文件＋错误码＋消息」归一后再比（忽略行列号）；include 只含触碰文件时，被传递 import 而未入 include 的 .vue 会报 TS7016（同为背景噪声，全量 include 下不存在）；.vue 改动的基线还原可用「逆向 edit 叠加 + SHA256 前后复核」替代 git checkout（不碰工作区 git 状态，同工作区 AGENTS.md 2026-11-24 口径）。
- **pages/server 定向检查必须借宿主配置**（2026-11-30 实证）：`pages/server/tsconfig.json` 只继承根配置，缺 `@pages/room` 等宿主 paths；直接拿它检查 `ScServiceManage.vue`（内含 `import { RoomView } from '@pages/room'`）会报 `TS2307: Cannot find module '@pages/room'`。正确做法是 temp tsconfig `extends apps/vue-support-monitor-starter/tsconfig.json`（真实宿主，含 room / filesystem / server 映射），再按上面的 include + `types: []` 规则跑；判断目标文件是否真的进了程序用 `vue-tsc --listFilesOnly`，不要只看诊断数。
- **模板 el-switch 回调必须显式标型**：`@update:model-value="(v: string | number | boolean) => ..."`，否则 vue-tsc noImplicitAny 报 TS7006（口径同 LocalTools.vue）。
- **Element Plus 图标名先查包再写**：`@element-plus/icons-vue` 没有 `HotOutlined` 这类 Ant 风格名，热门类图标是 `HotWater`；写错会构建失败，且多会话同文件并发时易互相覆盖（2026-11-23 价格页实证）。拿不准先查 `node_modules/@element-plus/icons-vue/dist/types/components/`。

## 浏览器验收组件 DOM 速查（packages/ui）

Playwright/E2E 选择器按组件真实 DOM 写，别按 Element Plus 惯例猜（2026-11-23 collect 调度台 P1 验收实证）：

- **ReTable** 默认引擎是 vxe-table：行选择器用 `.vxe-body--row`，`.el-table__body tr` 落空；除非页面显式传 `engine="element"`。
- **ReTable 勾选列默认长出（dragSelect 默认开启）**：`selectionEnabled = config.selection.enable ?? (dragSelectEnabled || showSelection || selection===true)`，而 `dragSelect`（左键拖框复选）默认 true——只传 `:show-selection="false"` 压不住，表头仍渲染勾选列。不要勾选列必须显式 `:config="{ selection: { enable: false } }"`（2026-11-24 设备同步双页签实证：执行记录页签残留表头勾选框）。
- **ReButton** `layout="square"` 走自绘 Square 布局：真实类名 `button.rs-btn.rs-btn--<type>`（如 danger → `.rs-btn--danger`），没有 `el-button--danger`；`tip` 不保证落成 aria-label，优先按类名定位。
- **ReInputNumber** 默认 modern 布局：输入框是 `.rm-number__input`，aria-label 落在根容器上。
- **ReTable 内置自动刷新**默认关闭（`autoRefresh` 不传 `defaultOn: true` 就不起轮询）：开关是 ReSwitch popover（`.re-switch-popover__trigger` 触发、`.re-switch-popover` 浮层），档位文案「不自动刷新 / 每 5 秒 / 每 10 秒 / 每 30 秒 / 每 1 分钟」；「已开启」徽标在浮层内，浮层关闭后读不到，验开启态要在浮层打开时读或用行为断言（不刷新页面等行数增长）。
- **hash 路由应用内导航别用 `page.goto('#/x')`**：首次落点可能停在骨架屏、误用 history 路径会把应用拽回首页；像用户一样点侧边栏 `.el-menu-item`，失败再退 `location.hash`。`page.goto` 对「仅 hash 不同」的同文档导航**不保证**触发 vue-router（route watch 不触发、`addTab` 不执行，URL 却已变）——需要真实路由副作用的导航直接 `location.hash = h` 赋值（触发 hashchange/popstate）再轮询。
- **菜单点击后 hash 不变 ≠ 菜单坏了（2026-11-30 collect 集成验收实证）**：宿主菜单是 `@click="router.push(path)"`，而 `router.push` 在目标页 chunk 按需编译完成前不会更新 hash——`location.hash` 赋值同理，会停在旧页（表现为「点了没反应」）。探针必须「点菜单后轮询 60s 等 hash/目标根节点」，或先 `router.push` 焐热一次再断言；判点击是否投递用 document 捕获阶段监听 `closest('.el-menu-item')`，不要凭 2~3 秒内 hash 未变就判缺陷。
- **pinia 持久化 state 的 E2E 造数/读数必须走应用 store 实例（2026-11-25 命令面板边界验收实证）**：`@repo/pinia` 经 `pinia-plugin-persistedstate` + `StorageWrapper` 落盘，真实键是 `<namespace>:<userId>:<storeKey>`（如 admin 登录态下 tabs = `system:2:tabs`，值为明文 JSON）；裸 `localStorage.setItem('tabs', …)` 对应用不可见，读也读不到应用写回的数据。探针造数走 `document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('<store>').setXxx(...)`、读数同路取 store 字段，reload 后断言 store 从该键水合，才算落在真实持久化链路上。
- **pages/device 厂商接入页验收坑（2026-11-23 云曜凭据验收实证）**：设备壳 `apps/vue-support-device-starter` 的 src 只有 main.ts，真身在 `pages/device`；19092 免登录直进工作台。侧边栏菜单点击在 vendors 描述符加载出来之前不触发导航，退 `location.hash = '#/device/provider'` 可靠；`DeviceProviderView`（138KB）冷编译慢，等「新增凭据」按钮要放宽到 90s；该按钮 `:disabled="!vendors.length"`——`fetchVendors` 失败会静默置空（按钮永远禁用），重试手段是整页 reload 后再等；海康云曜平台的显示名是「海康云**耀**」（code=cloud-yao），按「云曜」文本匹配下拉项会落空。
- **插件市场四面板 v-show 全挂载坑（2026-11-23 标题 tip 验收实证）**：pm-tab 切换的四市场面板常驻挂载，`page.locator('.pm-card').filter({ has: ... }).first()` 按 DOM 序会取到**隐藏面板**里的元素（resolved 但不可见，hover/click 30s 超时）；必须用 `.pm-card:visible` 作用域，或在 `page.evaluate` 内按 `offsetParent !== null` 过滤后再断言。
- **vxe 多副本行 + teleport popper 的 :visible 作用域（2026-11-24 SSO 用户管理页验收实证）**：部分页面（如 UserManage）会在 DOM 挂多份 vxe 表格副本——行级都「可见」，但固定列单元格在主渲染里 `visibility:hidden`。行内按钮定位必须按「含可见目标按钮」过滤行（`.filter({ has: page.locator('button[aria-label=...]:visible') })`）；`:visible` 加在行上不够，仍会命中隐藏副本里的按钮而 click 超时。el-dropdown 的 popper teleport 到 body 且每份副本各一个，菜单项同理必须 `.el-dropdown-menu__item:visible`，否则 `.first()` 命中隐藏 popper 的同名项。另：ReSwitch 方块布局的开关状态在 `button[role="switch"]` 的 `aria-checked` / `re-switch-square--active` 类上，不是 el-switch 的 `input.el-switch__input`。
- **EP 2.14 `el-table` 的 `fixed="right"` 是 sticky 单表，没有镜像行（2026-11-23 update-provider 验收实证）**：页面里 `.el-table__fixed-right` 数量为 0，旧「镜像层兜底点击」套路落空。行内操作按钮点不到时先查按钮是否真的渲染——`v-if` 谓词传错形参（如把行对象传给期望 string 的 `jobCancellable(row)`）恒为 false，按钮根本不出现，点击超时再被 `.catch` 吞掉就会误判成「点击被镜像层拦截」。判别手段：`page.evaluate` 数 `.el-table__fixed-right` 个数 + 列出行内按钮文本。
- **pages/ai 人脸库批量/登记验收三坑（2026-11-23 face2 段 11/11 实证）**：① 批量弹窗「重试失败」按钮受 `v-if="!batchRunning && batchFailCount"` 控制，而 `runBatchImport` 的 finally 里 `await load()` 刷列表滞后于失败明细——断言必须轮询等按钮出现，结算即查必假红；② `@repo/core` 的 message 底层是 ElMessage（duration 2s 且先 `closeAll()`），194 上 detect 单张可 30s+ 才返回——捕获提示要 1s 一拍长轮询到 detect 返回为止，固定短窗必漏；③ detect 按会话隔离：浏览器登录会话 detect=200/count=0（detector 模型未启用但能力门禁放行），无 cookie/Bearer 一律 S0503C0000——curl 对照不能替代浏览器断言。
- **EP 2.14 开关/选择器/隐藏抽屉与确认框验收坑（2026-11-23 osgi 控制室 C 探针实证）**：① `el-switch` 的 `aria-checked` 在内层 `input.el-switch__input` 上（`.el-switch` 根 div 无该属性，读根元素恒 null）；断言开关态用 `sw.locator('input.el-switch__input').getAttribute('aria-checked')`。② `el-select` 的禁用类 `is-disabled` 落在内层 `.el-select__wrapper`（根 div 无 disabled 属性，`isDisabled()` 恒 false）。③ koi 应用壳常驻挂载「主题配置」隐藏抽屉（同为 `.el-drawer`）——裸 `.el-drawer` / `.el-drawer__header` / `.el-drawer__close-btn` 定位会命中隐藏抽屉而超时，必须先 `.el-drawer:visible` 作用域再取 header/close-btn。④ 带确认框的按钮（如框架 Refresh）点击后必须先等 `.el-message-box` 可见再点 `.el-message-box__btns button` 最后一个（确认键），否则 POST 不发出、模态框还拦截后续一切点击（表现为无关元素 click 超时）。
- **pages/ai 设置/会话接口验收坑（2026-11-24 自动继续双开关 6 段实证）**：① `/v2/settings/session/merged` 与模型目录 snapshot 共用 `listLocalModelDetails` 的 synchronized 锁——有线程持锁进入 ChatClient SPI 构造器（如 DOUBAO-PROXY 实例化卡死/下载 Playwright）时，**所有 merged（设置读取）排队挂死**，设置页开关不渲染；判活用 providers/roles 等旁证端点，等锁释放即恢复，勿急着重启。② 页内 `fetch('/v2/sessions', { headers: { 'x-oauth-token': t } })` 按匿名处理查不到新会话——node 侧直连后端带 `authorization: Bearer`（可加 `x-oauth-token`）按标题匹配取 id。③ `POST /v2/sessions` 既有缺陷：models 为空时 payload `modelId:null`，后端 `getOrDefault("modelId","")` 对「键存在值 null」返回 null → 500 NPE（`AiSessionController.create` L1317）；验收前先确认模型列表能加载。④ 角色接口是 `/v2/roles` 且 `loadCharacters` 无重试：芯片停在「选择角色」时点发送只弹 toast，发送前必须轮询等芯片变真实角色。⑤ 会话设置鉴权认 `authorization: Bearer`，匿名也 200+系统默认值——开关断言必须登录态，且 merged 刷新后可迟到 1~3s 再读。
⑥ **会话待办面板验收坑（2026-11-24 会话/待办/目标链路验收实证）**：web 端是 history 路由（`main.js` `mode: isElectron ? "hash" : "history"`），会话页 URL=`/chat/<md5(sessionId)>`，别按 hash 形态改 URL；待办面板挂在 `WorkspaceSidebar`（ChatPage.vue `v-if="layoutStore.workspaceVisible && mainSession"`），`workspaceVisible` 不持久化——reload 后应用重新水合，单次「工作目录」Enter 可能落在水合完成前而丢失、侧栏不挂载，探针必须「轮询 `.session-todo-list` 出现、未现则补按 Enter」；8787 冷启动慢窗口页面就绪实测可到 ~40s，`waitFor` 预算别沿用 30s 惯例。全链路口径见 `D:\ch\验收报告\AI会话待办与目标链路验收.md`。
- **ReInput 透传原生监听会双触发（2026-11-24 服务发现页 diag 实证）**：`ReInput.vue` 与 `layouts/Modern.vue` 都设 `inheritAttrs: true`，却又显式 `v-bind="$attrs"` 向内转发（ReInput L225→ModernLayout、L265→内层 el-input；Modern L201）——`@keyup.enter` 这类原生监听同时挂在组件根 div 与内层元素上，keyup 冒泡逐级触发 handler，**一次回车发出两个相同请求**（同毫秒双请求；对照按钮 click 仅 +1；ReInput L381 注释自称「根节点不重复继承」与 L19 代码矛盾）。页面侧用时间窗去重规避（DiscoveryView `onUriSpecEnter`）；治本 = 两层 `inheritAttrs: false` + 保留显式转发，需专项修复并回归所有透传原生监听的表单页。
- **ReDialog modern 布局真实 DOM 根是 `.rm-dialog`，不是 `.el-dialog`（2026-11-25 组件展示页实证）**：弹窗 `waitFor`/截图/关闭断言一律按 `.rm-dialog` 定位，关闭按钮是 `.rm-dialog__close`，按 el 惯例猜 `.el-dialog` 会落空超时。**ReBadge 模板 ref 拿到的是组件实例**：`ref="root"` 落在 el-badge 实例而非 DOM 元素上，`root.value.querySelector` 挂载即抛 TypeError、breath 类永不生效——已修（新增 `rootEl()` 兼容取 `$el`，a9e351dc8）；其余 Re* 包装组件的模板 ref 按同口径自查。**ReBadge breath 二次修复（2026-11-25）**：EP 红点真实类名是 `.el-badge__content.is-dot`，**不存在 `.el-badge__dot`**——`applyBreath()` 用旧类名 querySelector 恒 null、CSS `.re-badge--breath.el-badge__dot` 同样落空，呼吸动画整体失效（a9e351dc8 只修了 ref 解包，选择器仍错）；已改为 `.el-badge__content.is-dot` + `.re-badge--breath.el-badge__content`。
- **ReTag 真实 DOM 是 ElTag，不是 `.rm-tag*`（2026-11-25 组件展示页实证）**：ReTag 的 `layout="modern"` 变体已废弃（layouts/Modern.vue 仅存档未挂载），默认渲染走 el-tag 透传——标签根是 `.el-tag`、关闭按钮是 `.el-tag__close`，按 modern 布局惯例猜 `.rm-tag__close` 会落空误判「组件坏了」。
- **ReFlowGraph 箭头断言取 `.x6-graph-svg`（2026-11-30 服务管理验收实证）**：根容器里第一个 `<svg>` 往往是「适应画布」按钮的图标，按 `root.querySelector('svg')` 会得到 0 箭头假红；正确靶点是 `root.querySelector('.x6-graph-svg')`，断言 `.x6-edge` 数量、每条边内 `path[marker-end]` 与 `marker` 定义。X6 2.19 的箭头是 `<marker>` + `marker-end="url(#...)"`，不是独立 polygon。
- **update-provider 验收：联网检查任务整段持 `writeLock`，期间保存类写入排队数分钟（2026-11-24 六页指挥台验收实证）**：`update-provider/.../WebServerMain.java` 的 `submitCheckJob` 用 `synchronized (writeLock)` 包住整个 `provider.checkUpdates(dir)`（联网解析 2.5~4 分钟），于是 `POST /api/providers`（保存）、`/api/installed/sync`、`updateAll` 等同样取 `writeLock` 的写接口**在检查任务运行期间一律排队不返回**，前端按钮无 loading、页面无提示 → 表现为「点了没反应」，任务结束后立刻恢复 200（线程转储里看不到 BLOCKED，因为等待者与持有者都停在 `HttpFetch` 重试上）。验收口径：**把「联网检查更新」提交放到写入段之后**（或写入前轮询 `/api/jobs` 等 RUNNING 清空）；不要据此判页面假红。建议（未实施）：后端把锁收窄到清单落盘一段，前端保存按钮补 loading + 「保存中…」。
- **宿主壳按 fullPath 重建页面组件，组件内 UI 状态活不过一次检索（2026-11-24 logger P2 验收实证）**：页面 `doSearch()` 里 `router.replace` 改 query 后，route-view 会**重挂载页面组件**（实例 uid 变化）——`activeQuick` 这类组件内激活标记随旧实例销毁，表现为「点击快捷项后 URL 已带时间参数、但激活态 ~400ms 内消失」，watch/一次性标记等组件内修法全部无效。诊断手段：`page.evaluate` 直读 `el.__vueParentComponent.setupState` 对比点击前后的 uid 与状态值。修法：UI 派生态改为由「已提交条件」推导的 computed——提交条件经 URL 回写并在新实例 `presetFromRoute` 还原，激活态跨重挂载/刷新/分享链接成立。另：hash 参数值被宿主壳 codec 加密（`enc1~…`、键名明文，加密在依赖壳层），URL 断言只查键名，真实值断言落在业务接口的明文请求参数上。

- **系统壳两个「配置」页别混（2026-11-24 Socket 实例明细验收实证）**：`/system/config` = SystemConfig 产品级配置控制台（`.console__search-input` / `.srow`，codec 开关在这页）；`/manage/setting` = SettingManage 参数配置页（分组导航 `.group-nav__item` + 清单表，SocketUrl 来源徽标 / 实例明细抽屉等特性在这页）。hash 导航前先确认特性落在哪个页面真身，别按「配置页」想当然。另：ReTable 克隆层会把行内业务单元格复制成多份（cell/按钮 DOM 计数 ×3），断言按「存在 ≥1 + 真点走通功能链路」口径，别断言 `=== 1`。
- **createVite `serveAppPublic` 必须剥 base 前缀（2026-11-24 系统控制台头像 404 实证，已修）**：configureServer 自定义中间件早于 vite baseMiddleware，请求 URL 仍带应用 base——system 壳（base=/system/，全仓唯一非根 base）的 `/system/avatars/*` 被解析成 `<appPublic>/system/avatars/*` 恒 404。修复与 `serveSharedAiImages` 的 stripBase 同口径（读 `server.config.base` 剥前缀），根 base 应用为无操作。非根 base 应用的 app public 资源 404 先查这里；monitor 壳自带双目录 public 解析不受影响。
- **el-slider 按钮本 EP 版本不落 `aria-valuenow`（2026-11-25 koi 壁纸调节验收实证）**：`getAttribute('aria-valuenow')` 恒 null，`Number(null)=0` 会产出假数据；值断言读值标签文本（如 `.wp-tune__value` 的 `2px`），写入断言抓 PUT 请求体——`page.on('request')` 回调的 `r` 是 Request 本体，没有 `r.request()`。koi 个人中心路由是 `personagePath`（默认 `/personage`）不是 `/mine`，侧栏无入口，用 `location.hash='#/personage'` 导航后等目标页签可见。另：194 好窗口判活必须同时验 http_code——curl `000`（连接拒绝）时 `time_total` 也 <2.5s，只看时延会把坏窗口误判 GOOD；坏窗口可 ~9 分钟自愈，只等不重启。
- **vxe-table 暗色切换必须同步根元素 `data-vxe-ui-theme` 属性（2026-11-25 组件展示页实证）**：vxe 只认该属性切明暗配色（真实宿主由 `packages/theme/src/useTheme.ts` 统一同步），脱离 useTheme 的独立页面/测试壳只加 `html.dark` 时，表头会跟 Element Plus 变深而数据行仍停在 light 白底。切暗色两者都要设：`classList.add("dark")` + `setAttribute("data-vxe-ui-theme","dark")`。
- **ReTable 非 fill 模式内联 minHeight 440px 兜底（2026-11-25 组件展示页实证）**：未传 `height/maxHeight` 且非 fill 时，`heightMinStyle` 会给 vxe 表格内联 `min-height:440px`（`tableMinHeight` 兜底值），5 行小表卡片底部空出 ~150px。内容自适应的页面显式传 `:layout-table="{ fill: false, minHeight: 0 }"` 压掉。另：`node_modules/.pnpm/vue-tsc@*/...` 这类通配路径 PowerShell 不展开（node 收到字面 `*` 报 MODULE_NOT_FOUND），直跑要写具体版本目录（如 `vue-tsc@2.2.12_typescript@5.9.3`）。

- **长验收用常驻 Chrome + CDP 分段（2026-11-30 实证）**：Playwright `connectOverCDP` 连接后 Node 进程**不会自行退出**（CDP WebSocket 保活），脚本末尾必须显式 `process.exit(0)`，否则外部只看到「命令超时被停」而误判为脚本卡死；端口看门狗只清 node/java，`chrome.exe --remote-debugging-port=9222 --user-data-dir=<temp>` 不受影响，适合作为跨分段保持登录态的载体（登录一次，后续分段复用 Cookie，不必反复提交凭据）；每段控制在 90 秒内，段间重新连接即可。

- **设备记录页写链路验收三坑（2026-12-01 第七轮实证）**：① EP `ElMessage` 的 toast 是 `position: fixed`，`offsetParent` 恒为 null——按 `offsetParent !== null` 过滤可见性会把 toast 全部漏掉，写操作后的「成功提示」恒假红；改判 `getComputedStyle` 的 display/visibility/opacity。② 门禁搜索 6 个筛选项超出 ReSearch 折叠上限时，关键词/时间被收起（input 在 DOM 但不可见，Playwright `fill` 25s 超时）——操作前先点 `.koi-search__expand`（文案「展开」）。③ 194 慢窗口下「PUT 已发出且库已更新，但列表刷新/KPI/toast 超过 20s 未落定」：写后断言预算放宽到 toast 20~30s、行态/KPI 30~40s，慢窗口只重跑该段、不放松判定口径。

## 提交

只提交自己的文件，避开其它会话的在途改动。

- **pathspec 只能隔离到文件粒度，隔离不了同文件内的他人 hunk**：若目标文件里混有其它会话的未提交改动，`git commit -F msg -- <path>` 会把整份工作区内容一起提交（真实事故：ScDataSourceView.vue 混入他会话 +182 行驱动库特性）。提交前先 `git diff --stat -- <path>` 核对改动量是否与自己的编辑一致；不一致时按「备份工作区文件 → `git checkout -- <path>` 回基线 → 只重放自己的修改 → 提交 → 复原备份」处理。
- 共享索引里可能残留他会话 `git add` 过的内容：裸 `git commit`（无 pathspec）会把整个索引一起提交；务必带显式 pathspec，并在提交后 `git show --stat HEAD` 复核文件清单。
- **验收临时件会被 chore(sync) 扫进仓库（2026-11-23 实证）**：放在 `pages/<pkg>/` 下的验收临时配置（隔离 cacheDir 的 `vite.config.accept-*.ts`、定向类型检查 `tsconfig.*.json` 等）会被 sync 清扫会话当「在途改动」提交入库；收尾清理前先 `git ls-files -- <path>` 确认归属，已被提交的临时件要用 `git rm` + 显式 pathspec 提交删除（只删工作区文件会留下与仓库不一致的删除态）。能放工作区 `temp/`（根目录非 git 仓库、不会被扫）的临时件一律放 `temp/`。
- **`test/` 整体在 .gitignore（2026-11-23 核实）**：ignore 末段先 `!test/`、`!test/**/*.mjs` 再 `test/` 收回，且注释明确「历史未 track 的 test/ 新增文件不要 `git add -f`」——验收探针/脚本放 `test/<领域>/` 保持**本地不入库**（`git ls-files test/` 为空可证）。带 `test/ai/...` pathspec 的 add/commit 会因「pathspec 未跟踪」直接失败，别把探针写进提交清单。
