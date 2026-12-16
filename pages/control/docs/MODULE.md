模块：@pages/control｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/control｜构建：package.json｜最后更新：2026-12-14

## 1. 模块说明

- 一句话定位：设备远程控制页面包，提供 WebRTC 画面接入、信令连接、键鼠遥控与屏幕源切换；页面只消费后端契约，不实现采集与信令业务。
- 依赖方向：上游依赖 `vue`、`vue-router`、`element-plus`、`@repo/core`、`@repo/ui`、`@repo/utils`、`@repo/app`；下游为挂载 `controlRoutes` 的宿主应用（monitor 壳）。
- 边界：归属本模块的是远程控制页面、路由、REST 客户端与浏览器侧 WebRTC 协商；不归属桌面采集、信令服务端、会话令牌签发与键鼠执行，后端分别归 `spring-support-control-starter` 与 `utils-support-webrtc-starter`。见规则.md R1/R2：页面只调用 `/control/**` 契约与 `/webrtc` 信令，不直连后端表或采集实现。
- 装配入口：`src/index.ts` 导出 `controlRoutes`、`ScControl` 与 `api/controlApi`；路由入口 `src/routes/index.ts` 的 `controlRoutes`（`/grp-control` → `/control/remote`）。
- 协作契约（与相邻模块）：后端 `spring-support-control-starter` 提供 `GET /control/config`、`GET /control/sessions`、`POST /control/session/create`、`DELETE /control/session/destroy/{sessionId}`、`GET /control/screens`、`POST /control/screens/{screenId}/select`；信令走 WebSocket `/webrtc`，帧含 `sessionId`、`peerId`、`type`、`payload`，会话级短时令牌由创建响应下发，连接时优先于全局令牌。宿主模板：`spring-api-support-monitor-starter` 的 `application.yml` 已补 control 注释段（2026-12-14，默认不启用、不写明文令牌），启用仍须 `control.webrtc.enabled=true` 且 token 非空。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 远程控制页面与路由挂载 | 支持 | `src/routes/index.ts`（`/control/remote`）；`src/index.ts` 导出 `ScControl` |
| 信令配置读取与运行态展示 | 支持 | `src/api/controlApi.ts#getControlConfig`；2026-12-14 194 部署后复核 `8082/control/config` 返回 200（`code=00000`，`wsUrl=ws://172.16.9.194:10000/webrtc`、`frameRate=15`、`1280×720`、`tokenPresent=True`，令牌值不落文档） |
| 会话列表、创建、销毁 | 未实测 | `src/api/controlApi.ts` 的 `listControlSessions` / `createControlSession` / `destroyControlSession`；后端未挂载时页面进入可读错误态 |
| 屏幕源枚举与切换 | 未实测 | `src/api/controlApi.ts#listControlScreens` / `selectControlScreen`；需后端采集实现可用后真点验收 |
| WebRTC 信令协商与画面播放 | 未实测 | `src/views/ScControl.vue#createPeer/connectWs/handleFrame`；Obscura 的 WebSocket 为本地 shim，不作真实媒体证据 |
| 键鼠遥控（鼠标移动合并、滚轮分级、键盘 VK 映射与复位） | 未实测 | `src/views/ScControl.vue` 的 `flushMove/onWheel/CODE_TO_VK/releaseAllKeys`；需真实 DataChannel 连通后逐项真点 |
| 实测 FPS 与分辨率徽标 | 降级 | `src/views/ScControl.vue#startFpsMeter/streamMeta`；未连通时只显示配置帧率并标「未连通未测」，不冒充实测值 |
| 未连通未实测徽标（顶部工具条） | 支持 | 2026-12-16 真点通过：`d03-control.png` 工具条显示「未实测 · 未连通」，同屏可见信令地址与 `signaling running=true`（`temp/ui-enhance-accept/results-control3.json` 8/9） |

## 3. SPI 支持矩阵

本模块无 SPI 提供与消费：`src/` 内无 `ServiceProvider`、`META-INF/extensions` 或 `@Spi` 引用（2026-12-14 grep 命中均为路由导出、REST 接口与浏览器 `WebSocket`/`RTCPeerConnection`，无 SPI 索引）。本模块通过 REST 契约与信令 WebSocket 消费后端能力，不通过 SPI 取实现。

## 4. 任务：已完成

- ~~未连通/未实测徽标与页面真点~~（2026-12-16，证据：`temp/ui-enhance-accept/results-control3.json` 8/9；`d03-control.png` 工具条「未实测 · 未连通」、信令 `ws://172.16.9.194:10000/webrtc` 与 `signaling running=true` 同屏）
- ~~远程控制页面本地增强（ReInput 迁移、会话行方形按钮、切屏确认、连接质量读数、全屏、断线退避重连、页签漫游）~~（2026-12-14，证据：`ScControl.vue` 落盘，BOM=0/REPLACEMENT=0，定向 `vue-tsc -p pages/control/tsconfig.json` 于 `temp/control-typecheck8.log` 复跑：TOTAL=5（ReInput×2、ReTable×2、ReSliderVerify×1 既有错）、CONTROL=0；真实浏览器验收受后端 404 与 vite dev 白屏阻塞，见 §6）

## 5. 任务：进行中

- 194 宿主 control 逐控件复验（2026-12-14 开始）：后端已部署（`8082/control/config` 返回 200、信令绑 `0.0.0.0:10000`），待用构建产物或共享 8848 真点输入、连接、切屏、全屏、页签与日志并留截图；构建产物验收在重型队列槽位释放后以 `temp/control-prod-accept/run-dist.ps1`（8848 同命令起停静态服务）复跑，探针登录等待已改为只认密码框挂载
- UI 与功能增强（2026-12-15 开始）：连接中间态与 DataChannel 就绪态、令牌日志脱敏、业务错误透传、页签/会话行组件合规、keepAlive 停用释放、连接阶段与质量面板、触摸 Pointer 支持、随机 Peer ID 与日志跟随开关；后端契约同步：配置只回 `tokenPresent`（不再下发全局明文令牌），会话级短时令牌原文只随已鉴权创建响应下发一次（列表恒空、禁入日志与截图，日志只记 `tokenIssued` 布尔），`capturing` 改为按会话已连接 Peer 判定

## 6. 任务：未完成

- 真实信令/媒体交互（WebRTC 连通后的画面、FPS 实测、键鼠）：**页面与徽标真点已通过**（2026-12-16 09:00，`temp/ui-enhance-accept/results-control3.json` 8/9，`d03-control.png`：工具条「未实测 · 未连通」徽标可见、接入设置/目标设备/信令地址 `ws://172.16.9.194:10000/webrtc`、日志 `signaling running=true`、画面区「还没有选择目标设备」）；唯一 FAIL 是探针把断言文本截得太短（侧栏串味），非产品问题。剩余未实测仅「真实连通后的媒体与键鼠」——原因：Obscura WebSocket 为本地 shim、本机无可用远控对端；前置：真实对端设备连通后逐控件真点，FPS 只认实测徽标

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：页面 `src/views/ScControl.vue`；REST 客户端 `src/api/controlApi.ts`；路由 `src/routes/index.ts`。
- 当前有效口径：浏览器为 offerer，须先建 DataChannel 并加 `recvonly` video transceiver；offer 发送前缓存 ICE 候选；带 `sessionId` 握手只认会话级短时令牌，无令牌即中止并回收会话；键鼠事件经 DataChannel 发送，键盘用 `KeyboardEvent.code` 映射到 Java AWT VK；连接质量只读 `getStats` 真值，未拿到不臆造。
- 易踩坑：Obscura 0.2.9 的 WebSocket 是假通道，不能据此宣称真实媒体连通；未连通时 FPS 徽标只能显示配置值；页面不得自造颜色，色值只走 koi 令牌；探针登录等待只认密码框挂载（`#app` 子节点不等于表单就绪）；8848 不在跑时只准同命令内起停 `serve-dist-8848.cjs` 静态服务，已有监听先核命令行归属（他方 scatter 预览占用时不得复用）再决定是否同命令起停；194 后端整体回 `400 请求路径不合法` 时先用不存在路径交叉判别（`/nonexistent-xyz` 同样 400 才是宿主前置拦截，不是 control 单点故障）。
- 最近一次大任务结论：页面已具备会话回收、WS 关后状态收口、首载三态、键鼠复位、FPS/码率/RTT 徽标、全屏与断线退避重连（含失败终态与定时防重入）的本地实现；后端已于 2026-12-14 在 194 部署（`monitor.args` 启用 control、信令绑 `0.0.0.0:10000`，`/control/config` 返 200；同日晚进程退出后已经计划任务重新拉起并复核双端口监听），真实浏览器逐控件复验待重型队列槽位释放后执行；模块矩阵中未实测项不得提前标支持。定向类型检查已实测归零（`temp/control-typecheck8.log`：TOTAL=5 既有错、CONTROL=0）；`ScControl.vue` 与本文件当前仍为工作区未提交改动。
