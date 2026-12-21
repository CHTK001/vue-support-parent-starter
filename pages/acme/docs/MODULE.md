模块：@pages/acme｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/acme｜构建：package.json｜最后更新：2026-12-19

## 1. 模块说明

- 一句话定位：ACME 证书独立页面包——账户 / 证书 / 订单三块在同一页按页签切分，签发、续签、下载与「部署到主机」全部走真实 `/v1/cert/**` 端点。
- 依赖方向：上游 `@repo/core`（http / message / RouteConfigsTable）、`@repo/ui`（ReTable / ReDialog / RePageKit 等）、`@repo/utils`；`@pages/server` **仅**用于 `queryHosts`（申请证书时选目标主机），走包 exports 子路径 `@pages/server/api`。下游：宿主 app 展开 `createAcmeRoutes()`。
- 边界：**归本包**——证书页面渲染、对话框、列表/详情/订单视图、页面级 API 与类型；**不归本包**——证书后端业务（`spring-api-support-common-acme-starter`）、主机台账（`@pages/server` / common-server）。
- 装配入口：`src/routes/index.ts` 的 `createAcmeRoutes(options)`（路由 `/acme`，name `AcmeCert`，菜单「安全证书」）；`src/index.ts` 导出页面组件、路由工厂与 API。
- 协作契约：宿主 `apps/vue-support-monitor-starter` 的 `vite.config.ts` alias、`tsconfig.json` paths + include、`package.json` 依赖与 `router/index.ts` 的 `...createAcmeRoutes()` 四处；根 `tsconfig.json` 的 `@pages/acme` paths 同口径。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 账户管理（新增/编辑/删除、EAB、provider 类型） | 支持 | `views/acme/components/AccountDialog.vue` + `api/acmeApi.ts` |
| 证书申请（选主机 + 域名/SAN + 挑战方式） | 支持 | `views/acme/components/ApplyCertDialog.vue`（主机列表走 `@pages/server/api`） |
| 证书列表 / 详情 / 状态徽标 / 到期统计 | 支持 | `views/acme/index.vue` + `CertRowActions.vue` + `CertDetailDialog.vue` |
| 证书下载（PEM/链/私钥） | 支持 | `views/acme/components/DownloadDialog.vue` |
| 订单列表与状态 | 支持 | `api/acmeApi.ts` 的订单查询 + `index.vue` 订单页签 |
| 相对时间 / 日期格式化 | 支持 | `views/shared/datetime.ts`（本包私有副本，与 `@pages/server` 同实现） |
| 证书部署到主机的页面侧入口 | 支持 | `ApplyCertDialog` 选择主机后由后端 `AcmeCertificateAsyncService` 执行部署 |

## 3. SPI 支持矩阵

本模块无 SPI 提供与消费（依据：`rg -n 'ServiceProvider|@Spi|META-INF/extensions' src` 命中 0）；后端 SPI 由 `spring-api-support-common-acme-starter` 消费。

## 4. 任务：已完成

- ~~从 `@pages/server` 独立为 `@pages/acme`（路由工厂 + 页面 + API + 私有 datetime 副本）~~（2026-12-19，证据：`views/acme/*` 与 `api/acmeApi.ts` 整体迁入 `pages/acme/src`；`ApplyCertDialog` 改用 `@pages/server/api`；`@pages/server` 的 `/acme` 两处路由、`export * from './acmeApi'` 与 `views/acme` 目录已删；宿主四处装配（vite alias / tsconfig paths+include / package.json / router 展开）已补；`rg '/acme'` 在宿主无重复声明）

## 5. 任务：进行中

- **浏览器逐控件验收**：在共享 8848 上走一遍账户新增/编辑/删除、申请证书、下载、订单页签；当前只完成静态装配与编译级检查，未做真实点击验收。

## 6. 任务：未完成

- 打包体积与按需加载未测量（页面内对话框已是同包组件，暂未拆异步 chunk）。

## 7. 上下文说明

- **端点**：全部 `http().get/post('/v1/cert/...')`，由连接器统一加 `ms` 前缀的宿主代理转发；后端迁模块不改变路径。
- **跨包引用只有一个**：`ApplyCertDialog.vue` 的 `queryHosts` 来自 `@pages/server/api`。新增跨包调用必须走包 `exports` 的公开子路径，禁止深导入 `@pages/server/src/**`。
- **datetime 是副本**：`views/shared/datetime.ts` 与 `@pages/server` 那份内容一致，属项目「页面包之间不深导入内部文件」口径下的有意复制；两处要同步修改时一起改。
- **坑**：本包 `package.json` 声明了 `@pages/server` 依赖，但工作区未重新 `pnpm install` 时 node_modules 里没有该链接——dev/构建靠 vite alias 解析，`vue-tsc` 靠 tsconfig paths 解析，因此不安装也能跑；若将来改用 node 原生解析（如 SSR 直跑）需要先安装。
- **被 Nginx 控制台联动（2026-12-19）**：`pages/datasource/src/components/console/nginx/NginxGatewayPanel.vue` 直接复用本包 `api/acmeApi.ts`（`getAccountList / getCertPage / renewCert / retryValidation / triggerRenewCheck / certStatusInfo`）与 `ApplyCertDialog / CertDetailDialog / DownloadDialog`（`defineAsyncComponent` 按需加载）；对话框由对方先以关闭态挂载、在 `@vue:mounted` 后再置 `v-model=true`（其内部 `watch(dialogVisible)` 才会加载数据）。采集宿主（collect-scheduler）已补 `@pages/acme`、`@pages/server` 别名与 tsconfig paths。
