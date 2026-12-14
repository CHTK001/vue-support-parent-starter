# @pages/server 模块上下文

模块：@pages/server｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/server｜构建：package.json｜最后更新：2026-12-14

## 1. 模块说明

- 一句话定位：服务器资产与服务节点管理前端包（主机工作台、服务管理、串口助手、证书与发布），供 monitor 宿主挂载；下游宿主为 `apps/vue-support-monitor-starter`。
- 依赖方向：上游（本模块依赖）`@repo/app`、`@repo/core`、`@repo/ui`、`@repo/utils`、`@pages/monitor`、`@pages/room`；下游（依赖本模块）monitor 宿主与 template 宿主的 server 路由。
- 边界：归属本模块——服务器主机/节点/服务管理的页面与 API 封装（`src/api/serviceManage.ts` 等）、节点表单与详情；不归属——后端规则与持久化（归 `spring-api-support-common-server-starter` 等后端模块，前端只展示与交互，见规则.md R1/R3）。
- 装配入口：`src/index.ts`（包入口 `./src/index.ts`，exports `"."` 与 `"./*"`）；路由由 `src/routes/index.ts` 提供，宿主在 `apps/vue-support-monitor-starter/src/router` 挂载。
- 协作契约（与相邻模块）：服务节点走 `GET/POST /ms/monitor/server/**` 与 `GET /ms/monitor/server/protocols`；协议目录与节点生命周期由后端 `ServerManageService` 提供，前端 `useServiceNodes` 门面统一取数/启停/删改（`ScServiceManage.vue` 注释口径）。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 组网面板（ScatterGroupPanel） | 支持 | `pages/server/src/views/ScatterGroupPanel.vue`；主次指标、健康展开、时间线筛选、服务池展开、分页跳页与 CSV 导出已落地 |
| 组网 API 封装 | 支持 | `pages/server/src/api/serviceManage.ts` 的 `getScatterMembersPage(sort/order)`、`ScatterHealth.checks` |
| 服务发现路由 | 支持 | `pages/server/src/routes/index.ts` 的 `createServerDiscoveryRoutes`（隐藏路由，`?view=scatter` 直达） |
| 服务管理协议目录（MODBUS 进目录、默认端口/需后端/引擎标注） | 支持 | `ScServerFormDrawer.vue` 的 `protocolOptions` 拼接提示；后端 `ServerManageServiceImpl.protocols()` + `spiDefaultPort`（Modbus 502、FTP 21）；门户测试 `ServerManageServiceProtocolTest` 4/4、Modbus 参数模板 `ModbusServerTest` 5/5；8082 运行态回读未实测 |
| 节点表单 Modbus 参数字段与校验 | 支持 | `ScServerFormDrawer.vue` 的 `MODBUS_FIELDS/MODBUS_TCP_FIELDS`（UDP 仅 `unitId`）；`serverNodeForm.ts` 校验 `unitId` 0-255、`poolSize≥1`；定向 `vue-tsc` 三文件零命中 |
| 右侧工作区空态引导 | 支持 | `ScServiceManage.vue` 空态文案（点左侧查看详情/右键过滤器配置/无服务直达新建）；详情页三要素已常驻（监听/访问/协议引擎） |
| 待扫描填充 | 未实测 | 其余页面待扫端点/入口后填真实功能行 |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 待扫描填充 | - | - | @pages/server | 未实测 | 待扫 `META-INF/extensions` 索引与 `@Spi` 后填 |

## 4. 任务：已完成

- ~~主机认证 SSH_AGENT：`HostFormDialog` 登录方式补 ssh-agent（提交 `ssh_agent`、编辑回填）、`hostDisplay` 后缀、`hostaccount/types` 标签/语气/分组、`HostAccountView` 选项/统计/说明条~~（2026-12-14，证据：定向 `vue-tsc` 触碰四文件零命中（背景 27 个错误均为既有 packages/theme 文件）；编码 BOM=0/NOT_UTF8=0/FFFD=0；浏览器逐控件验收未实测）
- ~~组网面板增强：主次指标、失败保留旧数据、告警定位、健康展开、时间线筛选、服务池展开、分页跳页、导出~~（2026-12-14，证据：定向 `vue-tsc` EXIT=0；后端门户测试 10/10）
- ~~服务管理协议目录增强：MODBUS 进目录、SPI 协议标注默认端口/需后端/引擎、右侧空态引导、Modbus 参数后端回填与前后端校验~~（2026-12-14，证据：modbus-starter `install` EXIT=0、`ModbusServerTest` 5/5、`ServerManageServiceProtocolTest` 4/4、monitor `clean compile` EXIT=0、定向 `vue-tsc` 三文件零命中、编码 BOM=0/FFFD=0；浏览器逐控件验收与 8082 真链路未实测）

## 5. 任务：进行中

- 暂无（SSH_AGENT 已完成，见 §4）
- 服务管理页生产级验收与截图（2026-12-14 开始；阻塞：共享 8848 冷编译/通道抖动，8082 时常超时；下一步：焐热挂载后串行跑 d0~d3 并逐项截图回读）
- 服务管理工作台全控件验收续跑（2026-12-14 开始；探针：`test/server/svc-workbench-accept/seg-full-control.mjs`；当前阻塞：8082 间歇 502/000、8848 预构建互踩；下一步：修协议匹配/移动竞态/编排轮询后整跑，目标 `RESULT_FULL=PASS` 并写回本节）
- ACME 证书逐控件生产级浏览器验收与截图（2026-12-14 开始；探针：`temp/acme-ui-check/accept.mjs`；当前阻塞：8082 间歇超时、Obscura 对 dev 页挂载不稳；下一步：8082 就绪后以构建产物复用会话逐控件真点并落图，完成后回写 §4）

## 6. 任务：未完成

- 功能矩阵与 SPI 矩阵待扫描填充（原因：模块文档新建；前置：扫端点/入口与 SPI 索引后逐行填依据）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`src/views/ScServiceManage.vue`（服务节点工作台）、`src/views/ScatterGroupPanel.vue`（组网态势面板）、`src/views/DiscoveryView.vue`（`?view=scatter` 直达组网）、`src/components/ScServerFormDrawer.vue`（新建/编辑抽屉，协议字段来自 `/protocols` 的 `params` 与前端字段表）、`src/api/serviceManage.ts`（`listProtocols` 等端点封装）。
- 当前有效口径：前端只展示与交互，不实现后端业务规则；节点启停删改只走 `useServiceNodes` 门面；组网成员排序由后端 `sort/order` 决定，前端不再本地重排。
- 易踩坑：`localhost:8848` 走 IPv6 会落空，必须用 `127.0.0.1:8848`；Vite dev 冷编译时长尾，探针需等挂载而非固定 sleep；探针裸调管理 API 无登录态会回 CSRF 403；组网面板直达必须等异步 chunk 挂载，hash 赋值后先轮询 `.scatter-panel`。
- 最近一次大任务结论：服务管理页结构已定版为左清单筛选 + 右 ReTags 工作区，详情/插件/日志同源取数（见 `ScServiceManage.vue` 头注释）；组网面板增强已落地（主次指标、失败保留、告警定位、健康展开、时间线筛选、服务池展开、跳页与导出），定向类型检查通过，浏览器逐控件验收仍未打通。
