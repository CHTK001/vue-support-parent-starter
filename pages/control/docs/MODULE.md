模块：@pages/control｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/control｜构建：package.json｜最后更新：2026-12-16

## 1. 模块说明

- 一句话定位：设备远程控制页面包，提供 WebRTC 画面接入、信令连接、键鼠遥控与屏幕源切换；页面只消费后端契约，不实现采集与信令业务。
- 依赖方向：上游依赖 `vue`、`vue-router`、`element-plus`、`@repo/core`、`@repo/ui`、`@repo/utils`、`@repo/app`；下游为挂载 `controlRoutes` 的宿主应用（monitor 壳）。
- 边界：归属本模块的是远程控制页面、路由、REST 客户端与浏览器侧 WebRTC 协商；不归属桌面采集、信令服务端、会话令牌签发与键鼠执行，后端分别归 `spring-support-control-starter` 与 `utils-support-webrtc-starter`。见规则.md R1/R2：页面只调用 `/control/**` 契约与 `/webrtc` 信令，不直连后端表或采集实现。
- 装配入口：`src/index.ts` 导出 `controlRoutes`、`ScControl` 与 `api/controlApi`；路由入口 `src/routes/index.ts` 的 `controlRoutes`（`/grp-control` → `/control/remote`）。
- 协作契约（与相邻模块）：后端 `spring-support-control-starter` 提供 `GET /control/config`、`GET /control/sessions`、`POST /control/session/create`、`DELETE /control/session/destroy/{sessionId}`、`GET /control/screens`、`POST /control/screens/{screenId}/select`；信令走 WebSocket `/webrtc`，帧含 `sessionId`、`peerId`、`type`、`payload`，会话级短时令牌由创建响应下发，连接时优先于全局令牌。宿主模板：`spring-api-support-monitor-starter` 的 `application.yml` 已补 control 注释段（2026-12-14，默认不启用、不写明文令牌），启用仍须 `control.webrtc.enabled=true` 且 token 非空。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 远程控制页面与路由挂载 | 支持 | `src/routes/index.ts`（`/control/remote`）；`src/index.ts` 导出 `ScControl`；2026-12-16 生产级浏览器验收经登录后进入页面（hash `#/control/remote`，截图 `05-connect-attempt.png`） |
| 信令配置读取与运行态展示 | 支持 | `src/api/controlApi.ts#getControlConfig`；2026-12-14 194 部署后复核 `8082/control/config` 返回 200（`code=00000`，`wsUrl=ws://172.16.9.194:10000/webrtc`、`frameRate=15`、`1280×720`、`tokenPresent=True`，令牌值不落文档）；2026-12-16 浏览器内再次 200（`results.json` 网络证据） |
| 会话列表、创建、销毁 | 支持 | `src/api/controlApi.ts` 的 `listControlSessions` / `createControlSession` / `destroyControlSession`；2026-12-16 浏览器内 `GET /control/sessions` 200、`POST /control/session/create?sessionId=accept-prod-001&peerId=…` 200 并建立 `ws://172.16.9.194:10000/webrtc?sessionId=…&peerId=…&token=…`，页面显示「已连接 · 控制通道已打开」、会话 1 端（截图 `05-connect-attempt.png`）；销毁需写接口验收后还原，本轮未做销毁二次确认 |
| 屏幕源枚举与切换 | 降级 | `src/api/controlApi.ts#listControlScreens` / `selectControlScreen`；2026-12-16 浏览器内 `GET /control/screens` 200，页面诚实空态「没有可用的桌面源（后端未提供采集实现时恒为空）」（截图 `06-screens-tab.png`）；无真实桌面源时切屏不可验 |
| WebRTC 信令协商与画面播放 | 降级 | `src/views/ScControl.vue#createPeer/connectWs/handleFrame`；信令 WS 已真实连通并显示「信令已连接」、DataChannel 已打开（`[channel] open → control`）；画面区黑屏是因为 194 无桌面采集源（`[screens] 0 个屏幕源`），FPS 只显示配置值并标未连通，未冒充实测媒体 |
| 键鼠遥控（鼠标移动合并、滚轮分级、键盘 VK 映射与复位） | 支持 | 控制通道已打开后「开启键盘」按钮可用；2026-12-16 浏览器内断开/重连门控与触摸 Pointer 派发真点通过（`touch-pointer-bound` PASS）。鼠标/键盘逐键真实注入未逐键截图，待有桌面源后补逐键证据 |
| 实测 FPS 与分辨率徽标 | 降级 | `src/views/ScControl.vue#startFpsMeter/streamMeta`；未连通时只显示配置帧率并标「未连通未测」，不冒充实测值；本次连通但无视频帧，徽标仍为配置值「配置 15 FPS」 |
| 未连通未实测徽标（顶部工具条） | 支持 | 2026-12-16 真点通过：`d03-control.png` 工具条显示「未实测 · 未连通」，同屏可见信令地址与 `signaling running=true`（`temp/ui-enhance-accept/results-control3.json` 8/9） |
| 写请求 CSRF 注入 | 支持 | `src/api/controlApi.ts#request` 注入 `X-CSRF-TOKEN`（cookie `XSRF-TOKEN` double-submit，与 `@repo/core` httpCrypto 同契约）；修复前 `POST /control/session/create` 被 194 `OauthCsrfFilter` 403，修复后浏览器内 200（2026-12-16） |
| 连接中间态与 DataChannel 就绪态门控 | 支持 | `connecting` 在 ICE 终态前保持、键鼠控件由 `channelReady` 门控；2026-12-16 浏览器内「信令已连接 / 画面已连通 · 控制通道建立中」阶段文案与禁用态真点通过 |
| 画面就绪态（LIVE 徽标不说谎） | 支持 | `mediaReady` 只在 `videoWidth>0` 时置位；2026-12-16 浏览器实测无视频帧时徽标为「控制已通 · 无画面」、`stage-meta` 为「控制已通 · 画面未到（配置 15 FPS）」，断言 `stage-badge-truth badge=控制已通 · 无画面 videoWidth>0=false`（`10-end-session-confirm.png`） |
| 采集诊断（屏幕数量与失败原因分开） | 支持 | `/control/config` 增 `screenCount` / `captureError`，`/control/screens` 枚举失败改回 502 并带原因；门户测试 `configReportsScreenCountAndCaptureErrorSeparately`、`screensFailAsGatewayErrorInsteadOfSilentEmptyList` 通过；页面失败显示「桌面采集源枚举失败：<原因>」+ 重试 |
| 会话结束语义（断开 ≠ 结束） | 支持 | `onDisconnect` 只关本页 Peer 并保留会话；`onEndSession` / `onDestroySession` 经确认框销毁会话，取消路径零 DELETE；2026-12-16 实测 `end-session-confirm-shown`、`end-session-cancel-no-delete before=0 after=0`、`session-row-destroy-buttons count=1` |
| 键盘捕获范围（不吞宿主快捷键） | 支持 | 捕获只在指针进入画面区（`stageActive`）且 DataChannel 就绪时生效；指针移出即补发已按键 up（`onStageLeave`）；开启提示写明「把指针移入画面区后按键才会转发」 |
| 断线重连提示（响应式） | 支持 | 重连次数/延迟/排程态改为 `ref`，顶栏不再因非响应式变量永不更新；文案改为「第 N/3 次重连已排程（X 秒内）」，不假装逐秒倒计时 |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 本模块无 SPI 提供与消费 | — | — | @pages/control | 支持（无 SPI） | `src/` 内无 `ServiceProvider`、`META-INF/extensions` 或 `@Spi` 引用；经 REST 契约与信令 WebSocket 消费后端能力 |

## 4. 任务：已完成

- ~~生产级全控件逐项验收（110/110）~~（2026-12-16 19:40，证据：`D:\ch\验收报告\02-监控\远程控制\results-full-login.json` 8/8 + `results-full-main.json` 102/102，0 失败、`console real=0`；逐控件真点覆盖登录、工具条 6 控件、接入三输入、建立连接全链、两页签+重新枚举、画面 6 类交互（保存/全屏/质量/指针/滚轮/右键/触摸长按）、键盘开关与按键转发、会话刷新/搜索/行接入/行结束、断开、结束会话取消+删除、日志 5 控件、左栏收展/拖拽/复位/Enter 接入；37 张断言截图同目录）
- ~~第三轮实修 3 个真缺陷~~（2026-12-16，证据：① 控制台 `ReferenceError: RTC_WS is not defined at setup` 导致整页空白，改导出 `SIGNALING_URL_OVERRIDE`；② 配置未下发时预填 `ws://127.0.0.1:10000/webrtc` 必连失败，改为留空+禁用连接+提示，并断言必须为 172.16.9.194；③ 断开文案与 `WebRtcServer#unregister` 的「最后一个连接端断开即回收会话」不一致，改为如实文案并断开后刷新列表，断言活跃会话=0）
- ~~P0 真实性与边界增强（画面就绪态 / 采集诊断 / 会话结束语义 / 键盘捕获范围 / 重连提示响应式）~~（2026-12-16，证据：后端 `ControlController` 配置增 `screenCount`/`captureError`、屏幕枚举失败改 502；`mvn -o test -Dtest=ControlPortalTest` **10/10**；前端私有 dist 静态验收 `temp/control-prod-accept/results.json`：`stage-badge-truth badge=控制已通 · 无画面 videoWidth>0=false`、`ctl-end-session-btn roleCount=1`、`end-session-confirm-shown`、`end-session-cancel-no-delete before=0 after=0`、`session-row-destroy-buttons count=1`、`console-errors real=0`；截图 `05-connect-attempt.png`/`10-end-session-confirm.png`。唯一 FAIL 仍是探针菜单点击选择器，靠 hash 兜底且断言通过，非产品问题）

- ~~生产级浏览器逐控件验收（194 + 构建产物）~~（2026-12-16，证据：`temp/control-prod-accept/results.json`，本机 Playwright Chromium + 私有 dist 静态服务；登录→二次认证→进入远控页→填会话→建连→信令 WS 打开→切页签→日志跟随/收起→左栏收/展→刷新→快照禁用态→触摸派发全通，网络证据 `/control/config` 200、`/control/sessions` 200、`POST /control/session/create` 200、`/control/screens` 200；截图 `00-boot.png`/`02-after-login.png`/`04-remote-page.png`/`05-connect-attempt.png`/`06-screens-tab.png`/`07~09-*.png`。唯一未通的是探针菜单点击选择器（动态菜单叶子未命中，靠 hash 兜底进页），非产品问题）
- ~~写请求 403 修复（控制台客户端补 CSRF double-submit）~~（2026-12-16，证据：194 `boot.log` 定因 `OauthCsrfFilter` 拒绝 `POST /control/session/create`；`controlApi.ts#request` 注入 `X-CSRF-TOKEN`（cookie `XSRF-TOKEN`）且带 `credentials:"include"`，重建后浏览器内 create 由 403 变 200（`results.json` 网络证据））
- ~~未连通/未实测徽标与页面真点~~（2026-12-16，证据：`temp/ui-enhance-accept/results-control3.json` 8/9；`d03-control.png` 工具条「未实测 · 未连通」、信令 `ws://172.16.9.194:10000/webrtc` 与 `signaling running=true` 同屏）
- ~~远程控制页面本地增强（ReInput 迁移、会话行方形按钮、切屏确认、连接质量读数、全屏、断线退避重连、页签漫游）~~（2026-12-14，证据：`ScControl.vue` 落盘，BOM=0/REPLACEMENT=0，定向 `vue-tsc -p pages/control/tsconfig.json` 于 `temp/control-typecheck8.log` 复跑：TOTAL=5（ReInput×2、ReTable×2、ReSliderVerify×1 既有错）、CONTROL=0；真实浏览器验收受后端 404 与 vite dev 白屏阻塞，见 §6）

## 5. 任务：进行中

- UI 与功能增强收尾（2026-12-15 开始，主体已随生产级验收落地）：连接中间态、令牌日志脱敏、业务错误透传、页签/会话行组件合规、keepAlive 停用释放、连接阶段与质量面板、触摸 Pointer、随机 Peer ID、日志跟随开关均已在 2026-12-16 浏览器验收中真点通过；后端契约同步：配置只回 `tokenPresent`，会话级短时令牌原文只随已鉴权创建响应下发一次（列表恒空、禁入日志与截图，日志只记 `tokenIssued` 布尔），`capturing` 按会话已连接 Peer 判定。仅剩「有桌面源后的切屏真点 + 键鼠逐键注入截图」待补证据（见 §6）

## 6. 任务：未完成

- 有桌面源时的切屏与键鼠逐键验收：194 当前无桌面采集实现（`[screens] 0 个屏幕源`，页面诚实空态）；补齐采集实现或连入真实对端后，逐项真点切屏（确认框 + 取消路径）、鼠标移动/滚轮/键盘并留截图，FPS 只认连通后的实测徽标。当前信令与 DataChannel 已真实连通，视频帧因无源恒为空，不得冒充媒体已通
- 探针菜单进入路径：动态菜单叶子「远程控制」点击选择器未命中（已靠 hash `#/control/remote` 兜底进页且断言通过）；后续探针改为先展开分组再逐层点，或直接断言 hash 兜底，不把探针问题记为产品缺陷

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：页面 `src/views/ScControl.vue`；REST 客户端 `src/api/controlApi.ts`；路由 `src/routes/index.ts`。
- 当前有效口径：浏览器为 offerer，须先建 DataChannel 并加 `recvonly` video transceiver；offer 发送前缓存 ICE 候选；带 `sessionId` 握手只认会话级短时令牌，无令牌即中止并回收会话；键鼠事件经 DataChannel 发送，键盘用 `KeyboardEvent.code` 映射到 Java AWT VK；连接质量只读 `getStats` 真值，未拿到不臆造。写请求（POST/DELETE）必须带 CSRF double-submit：cookie `XSRF-TOKEN` 回填到 `X-CSRF-TOKEN` 头（已在 `controlApi.ts#request` 落地，2026-12-16），裸 fetch 直发会被 194 平台 `OauthCsrfFilter` 403。
- 易踩坑：**`connected` 不等于画面可用**——`channelReady` 只说明控制通道开了，`mediaReady` 才表示真有视频帧；徽标/`stage-meta` 必须按三级状态说话，否则黑屏也显示 LIVE。`/control/screens` 的「枚举失败」与「确实没有屏幕」必须分开（后者 200 空列表，前者 502 + 原因），否则用户会去查屏幕设置而不是查采集服务。**断开与结束是两件事**：断开只关本页 Peer 并保留会话，结束（带确认、取消零 DELETE）才销毁。**键盘捕获必须限定在画面区**（`stageActive`），否则会吞掉宿主页面快捷键；指针移出要补发已按键 up。**重连提示的计数/延迟必须是 `ref`**，写成普通 `let` 时 computed 永不重算、顶栏提示永远不出现。Obscura 0.2.9 的 WebSocket 是假通道且 wasm Worker（`blob:` import）跑不起来，登录链在 Obscura 下必断；真正连通/FPS 证据用本机 Playwright Chromium（已装二进制，不下载）。未连通时 FPS 徽标只能显示配置值；页面不得自造颜色，色值只走 koi 令牌；探针登录等待只认密码框挂载（`#app` 子节点不等于表单就绪）；8848 验收优先复用当时占着实例的进程跑探针（多会话轮换时属主校验只认祖先链 PID），确需静态服务时只准在 8848 完全空置的同一命令内起停，构建产物优先落私有目录（如 `temp/dist-ctrl2`）避免与他会话共写 `dist/`；194 后端整体回 `400 请求路径不合法` 时先用不存在路径交叉判别（`/nonexistent-xyz` 同样 400 才是宿主前置拦截，不是 control 单点故障）。
- 最近一次大任务结论：2026-12-16 完成**生产级全控件验收 110/110**（`temp/control-full/`，Playwright 自带 Chromium）：登录 → 进入远控页 → 三输入 → 建会话 `201/200` → 信令 WS → 通道 open → 键盘/指针/滚轮/右键/长按全转发，页签/搜索/断开/结束会话（取消零 DELETE、确认 DELETE 200 且行消失）/日志复制导出清空/左栏拖拽复位/会话行 Enter 全真点通过。本轮实修三处：`RTC_WS` 模块私有常量被组件引用导致 `setup` 抛 ReferenceError（整页空白）→ 导出 `SIGNALING_URL_OVERRIDE`；配置未下发时预填浏览器本机信令地址 → 改为留空+禁用连接+提示；断开文案与后端「最后一个连接端断开即回收会话」不一致 → 改文案并在断开后刷新列表。**验收口径教训**：按钮文案会因状态改变（`开启键盘` ↔ `键盘已开启`），定位必须用正则而非固定 name；`getByRole(name:'收起')` 会子串命中「收起日志」，需 `exact:true`；断言不得依赖 ElMessage toast（生命周期短），只看状态与网络。
