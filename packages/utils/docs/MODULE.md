模块：@repo/utils｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/packages/utils｜构建：package.json｜最后更新：2026-12-21

## 1. 模块说明

- 一句话定位：前端基础工具包（HTTP、Dexie/IndexedDB、脚本缓存、离线缓冲、加密桥与通用格式化），供 core/ui/pages 复用。
- 依赖方向：上游依赖 `@repo/config`、Dexie、VueUse 与浏览器原生 API；下游由 `@repo/core`、`@repo/ui`、`@pages/*` 与各 app 壳消费。
- 边界：归本模块的是无业务语义的通用能力与浏览器存储/网络基础封装；不归本模块的是页面业务规则、后端契约判定与权限语义（见规则.md R1/R2）。
- 装配入口：`src/index.ts` 汇总导出；脚本缓存入口为 `src/modules/scriptLoader.ts`，底层为 `scriptCacheCore.ts`，离线入口为 `httpOffline.ts` / `httpOffline.worker.ts`。
- 协作契约（与相邻模块）：core 在 `createApp` 第①步加载 wasm 并安装加密桥；脚本缓存按应用 `systemCode` 隔离库名，主线与离线 Worker 共用同一脚本库。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 远程脚本 IndexedDB 缓存（同源、绝对键、TTL、single-flight） | 支持 | `src/modules/scriptCacheCore.ts` `getScriptCode`；浏览器验收 11/11（`D:\ch\验收报告\07-平台能力\远程脚本存储缓存\01-增强落地生产级验收.png`） |
| 脚本完整性校验与上下文错误 | 支持 | `ScriptCacheIntegrityError`；错 hash + 离线时拒绝返回旧代码并带拉取/完整性双原因 |
| 脚本缓存统计 / 列表 / 单条删除 / 强制刷新 | 支持 | `listScriptCache` / `getScriptCacheStats` / `removeScriptCache` / `refreshScriptCache`；11/11 验收含回读与单删 |
| 配额淘汰（条目数 + 总字节，过期优先） | 支持 | `pruneScriptCache`，默认 200 条 / 50MB；验收含 `quota keeps newest and prunes oldest` |
| 模块 Promise 缓存（32 条上限） | 支持 | `src/modules/scriptLoader.ts` `loadScriptModule` / `rememberModule`；失败自动淘汰 |
| 跨上下文失效广播 | 支持 | `BroadcastChannel`（`koi-script-cache-invalidate`），同库单例监听；分离收发通道 13/13 验收含 `broadcast channel observable`，专用 Worker 探针见 §6 |
| 配置就绪后的库名迁移 | 降级 | `initScriptCache` 在已初始化且目标库不同时迁移旧库条目；迁移失败保留旧库继续可用；核心两库复制 13/13 已验，真实 `createApp` 两阶段时序见 §6 |
| HTTP 离线缓冲与断网队列 | 支持 | `src/modules/httpOffline.ts`、`httpOffline.worker.ts`；既有探针 16/16（见全局规则 AGENTS.md HTTP 离线章节） |
| 字段历史存储（ReSelect/ReInput 共用） | 支持 | `src/modules/fieldHistory.ts`（MRU、默认 8 条、`getStorageKey("field-history:<key>")`；ReSelect createdValues 落盘复用同一存储；默认共享，配置 `storage.userScopeKeys` 加 `field-history` 前缀条目即按账号隔离；`onFieldHistoryChange` 订阅 `storage` 事件实现跨标签页同步，回调前先清内存镜像——否则别的标签页清空后本页会被镜像顶回旧值；`MAX_FIELD_HISTORY_FIELDS=40` 字段数配额 + 最久未用淘汰，LRU 索引在 `<前缀>field-history:__index`，淘汰连内存镜像一起清）；真点验收 31/31，增强复验 16/16，键盘/读屏与跨标签页 44/44（`temp/history-accept/probe-a11y.mjs`），配额 14/14（`temp/field-history-quota/probe-browser.mjs`），报告 `06-设计系统与组件/ReSelect等四组件历史与锁定验收` |
| 前端幂等动作（`createIdempotent` / `useIdempotentAction`） | 未实测 | `src/modules/idempotent.ts` + `src/composables/useIdempotentAction.ts`：同 key 并发共享一次执行、TTL 内重复调用返回 `replayed=true`（memory/session/local 可选，session 跨页面重挂载仍生效）、失败不写完成态可立即重试；签到/打卡已接（`pages/signin`、`pages/attendance` 命中时提示「请勿重复签到/打卡」）。定向 `vue-tsc` utils 与两包均零命中；浏览器逐控件真点未做 |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 本模块无 SPI 提供与消费 | - | - | @repo/utils | 不支持 | 前端工具包以包入口导出能力，无 `META-INF/extensions` 索引与 `@Spi` 实现；与后端的契约一律走 HTTP / Worker 消息协议 |

## 4. 任务：已完成

- ~~脚本缓存配额/LRU、模块缓存上限、跨上下文失效通知与完整性错误上下文~~（2026-12-14，证据：`UTILS_TSC=0`、`CORE_TSC=0`；真实入口验收 11/11，截图 `07-平台能力/远程脚本存储缓存/01-增强落地生产级验收.png`）
- ~~配置就绪后的库名迁移与跨上下文广播复验~~（2026-12-14，证据：真实入口验收扩展为 13/13，含 `two-DB migration copy visible` 与 `broadcast channel observable`；截图 `07-平台能力/远程脚本存储缓存/01-增强落地生产级验收.png`）
- ~~字段历史存储（fieldHistory 共用实现）~~（2026-12-15，证据：浏览器真点 31/31；报告 `06-设计系统与组件/ReSelect等四组件历史与锁定验收`，截图 19 张 + results.json）
- ~~字段历史跨标签页同步（`onFieldHistoryChange`：`storage` 事件触发，回调前清内存镜像，避免「别的标签页已清空、本页镜像顶回旧候选」）~~（2026-12-16，证据：两标签页真实链路——B 页点「清空」后 A 页面板在无交互下 1.2s 内收敛（`panel=false/items=0/stored=0`），整体 44/44（`temp/history-accept/probe-a11y.mjs`）；`tsc -p packages/utils` EXIT=0；报告同上「键盘与读屏」章节）
- ~~字段历史「字段数配额 + 最久未用淘汰」（`MAX_FIELD_HISTORY_FIELDS=40`、LRU 索引 `field-history:__index`；淘汰清 items + 内存镜像 + 实例缓存；`clearFieldHistory` 同步摘索引释放配额）~~（2026-12-16，证据：真实 localStorage/config 链路 14/14（`temp/field-history-quota/probe-browser.mjs`）——写到 40 条不超、第 41 条淘汰最久未写的 `f-1`、重写 `f-2` 后下一轮改淘汰 `f-3`、清空后条目 −1 且配额立即腾出、被淘汰字段读回空数组；`tsc -p packages/utils` EXIT=0；报告同上「字段数配额」章节）
- ~~前端幂等动作（`modules/idempotent` + `useIdempotentAction`）~~（2026-12-16，证据：`createIdempotent` 提供并发共享 + 完成态 TTL + `resetIdempotent`，`useIdempotentAction` 出 `run/pending/idle`；签到与打卡已接入并在命中去重时提示「请勿重复签到/打卡」；`vue-tsc -p packages/utils/tsconfig.json` 零命中，签到/考勤两包定向检查同样零命中）

- ~~过程任务中心下沉 `modules/processCenter.ts`（任务发布/动作注册/关闭忽略/宿主挂载标记）+ 数据中心模块级桥~~（2026-12-17，证据：离线探针中心 10/10（`temp/rpd-anim/center-probe.ts`）、桥接 7/7（`temp/rpd-anim/bridge-probe.ts`，含「无页面监听仍推进」与关闭不复活）；真实浏览器 **11/11**（登录 → 真实备份 `POST /run 200` → 全局卡片推进 → 同页签切到数据源中心后卡片仍在并从 `51%` 跑到 `81%`/终态 → 最小化/还原 → 终态与运行中关闭均不复活），截图与 `results.json` 在 `D:\ch\验收报告\06-设计系统与组件\全局过程任务层与数据中心桥接\`；顺带确认「宿主关闭必须 `dismissProcessTask`」口径并写入仓根 AGENTS）

## 5. 任务：进行中

- 离线 Worker 响应联合类型复验已完成（2026-12-21）：`httpOffline.workerClient.ts` 失败分支显式收窄响应；`vue-tsc -p packages/utils/tsconfig.json` EXIT=0，`packages/ui/re-map/tsconfig.json` EXIT=0。
- 参数配置页脚本缓存面板登录态复验（2026-12-14 开始）：面板代码已接入，待用真实登录态在设置页逐项真点刷新/删除/清空并截图。

## 6. 任务：未完成

- 真实 `createApp` 两阶段时序探针未单独复验（原因：已验核心两库复制与源码审计；前置：在登录态实例里先以默认库取脚本、再切真实 `systemCode` 并断言后续只读新库）
- 专用 Worker 进程的跨上下文失效探针未通过（原因：2026-12-14 探针里 Worker 报 `Cannot use import statement outside a module`，未拿到同库读取结果；前置：换与产品 `httpOffline.worker.ts` 同款的同源 worker 入口后复验）
- 功能矩阵其余工具（HTTP/Dexie/格式化等）未逐项浏览器复验（原因：本轮只收口脚本缓存与离线入口；前置：按模块能力逐项补探针后再标支持）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`scriptLoader.ts`（主线门面、库名、模块缓存）、`scriptCacheCore.ts`（Dexie 落盘、TTL、完整性、配额、统计/列表/删除）、`httpOffline.ts` + `httpOffline.worker.ts`（离线队列与 Worker 共用脚本库）。
- 当前有效口径：脚本按规范化绝对 URL + version 入键；默认 TTL 7 天、200 条 / 50MB 配额（过期优先、再按最旧淘汰）；写入始终存 SHA-256；模块 Promise 按 URL+version+integrity 缓存且上限 32；清理/删除通过 `BroadcastChannel` 同库失效。
- 易踩坑：配置与 wasm 并行启动时，首次取脚本可能先落到默认库；`initScriptCache` 现在会在目标库不同时迁移旧条目并切换后续读写，迁移失败保留旧库。内存缓存不能盖过持久化统计，`readAllCache` 必须合并持久化与内存。
- 最近一次大任务结论：2026-12-14 脚本缓存增强收口完成（核心 11/11 浏览器验收、类型检查通过；见 §4）。
