模块：@pages/generator｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/generator｜构建：package.json｜最后更新：2026-12-14

## 1. 模块说明

- 一句话定位：浏览器端 SSH 密钥生成工具页，本地生成 Ed25519/RSA 密钥对、本机 `ssh-keygen` 命令、本机 `~/.ssh/config` 构建与平台指南，私钥不出浏览器。
- 依赖方向：上游依赖 `@repo/ui`（Re* 组件）、`@repo/core`（提示）、`element-plus`、`vue-router`；下游由 monitor 宿主与 template-starter 文档宿主挂路由 `/generator/ssh`。
- 边界：归属本模块——生成表单、结果展示、命令生成、SSH 配置构建与导入、平台指南、FAQ、包内纯 TS 哈希与 OpenSSH 编码；不归属——宿主全局导航/主题/语言（宿主壳负责）、账号与渠道业务（其它页面包负责）、后端接口（本页纯前端本地工具，无后端端点）。
- 装配入口：包根 `src/index.ts` 导出 `createGeneratorRoutes` / `sshGeneratorRoutes` 与 `generateKeyPair`；路由叶子 `/generator/ssh`（`GeneratorCatalogView.vue`）。
- 协作契约：宿主只按路由工厂挂载并提供 alias 与 tsconfig paths；本包不反向依赖宿主业务代码，密钥与主机元数据只存本机浏览器。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 浏览器端密钥生成（Ed25519/RSA2048/RSA4096，含口令） | 支持 | `src/components/KeyGeneratorForm.vue`、`src/core/ssh/*`；2026-12-14 真实 Chrome 浏览器验收 gen 26/26 |
| 结果展示（公钥/私钥掩码、指纹、Randomart、元信息） | 支持 | `src/components/KeyPairDisplay.vue`；gen 段断言覆盖复制/下载逐字比对 |
| 私钥保存状态追踪与未保存清除二次确认 | 支持 | `src/components/KeyPairDisplay.vue`、`CopyButton.vue`、`DownloadButton.vue`；save-state 12/12（2026-12-14） |
| 生成注释控制字符拦截 | 支持 | `src/components/KeyGeneratorForm.vue`；save-state `comment-control-blocked`（2026-12-14） |
| 本机终端命令生成（含完整配置、Windows agent 说明） | 支持 | `src/components/CommandGenerator.vue`、`src/core/ssh/sshCommands.ts`；cmd 段 9/9 |
| SSH 配置构建（增删改、ProxyJump、ForwardAgent） | 支持 | `src/components/SSHConfigBuilder.vue`、`src/stores/sshConfigStore.ts`；cfg 段 13/13 |
| SSH 配置导入已有 config 与重复别名跳转编辑 | 支持 | `src/stores/sshConfigStore.ts` 的 `parseSSHConfigText`/`importSSHConfigText`；save-state `cfg-import-ok-skips-rest`、`cfg-duplicate-edit-prefill-focus`（2026-12-14） |
| 平台指南与 FAQ | 支持 | `src/components/PlatformGuides.vue`、`FAQSection.vue`；guide 10/10、guide-docs 6/6、faq 5/5 |
| 本地偏好恢复（生成页与命令页，仅非密钥字段） | 支持 | `KeyGeneratorForm.vue`、`CommandGenerator.vue`；extra/enhance 段断言存储无私钥并回读 |
| 上游博客/SEO 营销区与多语言复刻 | 不支持 | 设计排除：无对应宿主页面；仅收录中文子集，换语言走宿主全局 i18n（`GeneratorCatalogView.vue` 文件头） |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 本模块无 SPI 提供与消费 | - | - | @pages/generator | 支持 | 包内 grep `META-INF/extensions`、`@Spi`、`ServiceProvider` 零命中（2026-12-14）；本包为纯前端 Vue 页面包，无 Java SPI 索引与发现路径 |

## 4. 任务：已完成

- ~~生成器照搬与九段生产级验收~~（2026-12-13，证据：110/110 PASS，115 张截图，报告《SSH密钥生成器》位于 `D:\ch\验收报告\07-平台能力\SSH密钥生成器\`）
- ~~生成偏好、口令强度、结果元信息、命令偏好、SSH 校验/编辑增强~~（2026-12-13，证据：extra 24/24、enhance 8/8，报告《SSH密钥生成器》）
- ~~私钥保存状态追踪、未保存清除防误点、生成注释控制字符拦截、SSH 配置导入与重复跳转编辑~~（2026-12-14，证据：save-state 12/12 + 九段复跑全绿，报告《SSH密钥生成器》）
- ~~键盘全遍历与读屏播报专项审计~~（2026-12-14，证据：a11y-theme 9/9，生成页 26 个落点、配置页 30 个落点，报告《SSH密钥生成器》）
- ~~宿主明暗主题按钮单独逐点切换验收~~（2026-12-14，证据：a11y-theme `theme-toggle-flips-tokens`/`theme-toggle-restores`，`--bg-page` 由 `#f6f7fb` 切为 `#0f1117` 后还原，报告《SSH密钥生成器》）
- ~~删除全部外网链接并集成到 `@pages/server` 自动开启~~（2026-12-14，证据：生成器源码 `https?://` 与 `_blank` 均为 0，server 路由含 `/generator/ssh` 叶子且 monitor 无重复注册，完整矩阵 135/135，报告《SSH密钥生成器》）

## 5. 任务：进行中

- 暂无

## 6. 任务：未完成

- 暂无

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`GeneratorCatalogView.vue`（四页签）、`KeyGeneratorForm.vue`（生成与偏好）、`KeyPairDisplay.vue`（结果与保存状态）、`CommandGenerator.vue`（本机命令）、`SSHConfigBuilder.vue` + `stores/sshConfigStore.ts`（配置与导入）、`core/ssh/*`（加密核心）。
- 当前有效口径：私钥与口令永不落盘，只存算法/注释等非密钥偏好与 SSH 主机元数据；拷贝/下载成功才标记私钥已保存，未保存清除必须二次确认；验收走构建产物托管（8796）+ 真实 Chrome CDP，Obscura 不支持 WebCrypto 生成，不得冒充通过；9333 已被 Obscura 占用时改用干净端口并校验真实 Chrome 签名。
- 易踩坑：页签状态只存组件本地 `mode`、深链只认首次 `query.mode`，回写 query 会被宿主 fullPath 重建冲掉；`IdentityFile` 路径只禁空格/控制字符，不禁斜杠；ReInput 的 `id` 落在根容器，label/探针定位必须用 `id`（包内无 `input-id` prop，勿误用）。
- 最近一次大任务结论：2026-12-14 保存状态与导入增强收口（122/122），同日补键盘全遍历与明暗主题真实切换专项 9/9，并完成 monitor 壳内登录后菜单点验 10/10，合计 135/135（guide-docs 已并入 extra 无外链断言），报告《SSH密钥生成器》。
