模块：@pages/release｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/release｜构建：package.json｜最后更新：2026-12-22

## 1. 模块说明

- 一句话定位：发布管理前端页面包，提供发布台账、项目详情、主机文件、观测入口与真实任务进度展示。
- 依赖方向：上游依赖 `@repo/core`、`@repo/utils`、`@repo/ui`、`@pages/server` 与后端 `/ms/server/release/**` 契约；下游由 monitor 宿主通过 `createReleaseRoutes()` 挂载。
- 边界：页面只做交互、请求和展示；项目归属、权限、脚本编排、文件投放和 StreamPark 应用状态由后端业务模块负责，页面不读库、不生成假数据。
- 装配入口：`src/routes/index.ts` 的 `createReleaseRoutes()`，项目详情为 `/projects`，菜单隐藏但由发布管理入口打开。
- 协作契约（与相邻模块）：主机文件选择与文件管理复用 `@pages/server`；StreamPark 只读状态经 `releaseStreamPark.ts` 调用发布模块代理端点。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 发布列表与项目列表 | 支持 | `ReleaseView.vue`、`ProjectsView.vue`、`/ms/server/release/list` 与 `/{releaseId}/projects` |
| 项目详情与观测入口 | 支持 | `ProjectInfoPanel.vue`、`ProjectObservePanel.vue` |
| 主机文件与发布产物 | 支持 | `HostFileManager`、`releaseHostFile.ts`、后端 host-file 端点 |
| StreamPark 连接状态与 Flink 应用只读列表 | 降级 | `releaseStreamPark.ts`、项目详情 StreamPark 卡片；未配置/鉴权失败/不可达时展示真实原因 |
| StreamPark 生命周期写操作 | 不支持 | 第一阶段只读接入，发布/启停/Savepoint 由 StreamPark 原生控制台负责 |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 本模块无 SPI 提供与消费 | - | - | @pages/release | 支持 | 前端包无 `META-INF/extensions`、`@Spi` 或 ServiceProvider 消费点 |

## 4. 任务：已完成

- ~~StreamPark 只读接入（2026-12-22，真实状态卡、Flink 应用名称/版本展示、未配置与失败态）~~（2026-12-22，证据：`releaseStreamPark.ts`、`ProjectInfoPanel.vue`、后端 release 编译 EXIT=0）

## 5. 任务：进行中

- 发布模块真实浏览器复验（2026-12-22）：用户要求恢复后续验；194:8082 与共享 8848 代理均已 200，继续文件投放/内容/MD5/删除取消及清理，以及停止态项目安全操作验收。源文件 `release-accept-20261222.txt` 为上轮专用夹具，处理前须核实内容；不启动、升级或 Attach 项目。

## 6. 任务：未完成

- StreamPark 真实上游链路未实测（原因：当前未配置 StreamPark 地址、访问令牌和团队；需部署侧提供配置后验证 200、鉴权失败、空列表与分页）。
- 前端生产构建与浏览器逐控件验收未执行（原因：当前用户要求不启动前后端；需用户提供可验收窗口后复用 8848）。

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`ProjectsView.vue`、`ProjectInfoPanel.vue`、`releaseStreamPark.ts`、`src/routes/index.ts`。
- 当前有效口径：StreamPark 卡片按用户动作按需读取；后端代理只接受部署配置中的地址、令牌和 `teamId`；失败时 `total=null`，空列表只在真实 ready 响应下显示。
- 易踩坑：项目详情由 ReTabs 动态挂载；快速重复打开 StreamPark 会 abort 旧请求。StreamPark 官方访问令牌直接放 `Authorization`，不是 `Bearer` 拼接；Fl​​ink 列表是 POST 表单，不是 GET/JSON。
- 最近一次大任务结论：完成通用发布项目与 StreamPark 专用计算应用的第一阶段接线；通用项目生命周期仍由现有发布模块负责，StreamPark 生命周期写操作暂不代理。
