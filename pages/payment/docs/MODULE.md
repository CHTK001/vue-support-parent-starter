模块：@pages/payment｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/payment｜构建：package.json｜最后更新：2026-12-15

## 1. 模块说明

- 一句话定位：支付管理控制台页面包（`@pages/payment`），覆盖订单/流水/退款/提现/钱包/商户渠道/全局配置/对账/优惠券/分账/统计，数据全部来自后端 `spring-api-support-common-payment-starter` 管理端点（19127 宿主），无 mock。
- 依赖方向：上游依赖 `@repo/ui`（Re* 组件）、`@repo/core`（http/socket/确认框）、`@repo/theme`（koi 令牌）、`element-plus`；下游由宿主壳 `apps/vue-support-payment-starter` 挂路由承载，本包亦可被其它宿主按路由工厂引入（`src/router/index.ts`）。
- 边界：归本模块的仅是展示与交互（列表/筛选/详情抽屉/确认与表单）；资金规则、状态机、券冻结口径、提现限额归后端，不得在前端另算一份（规则.md R1/R2）。名称只显示业务名称，缺失统一占位文案，不回退裸 ID（`payCommon.ts:NAME_PLACEHOLDERS`）。
- 装配入口：包入口 `src/index.ts`（导出页面组件与 `api/paymentApi`）；样式入口 `src/styles/payment.css`（`pay-` 前缀，颜色只用 koi 令牌）；实时订阅 `src/composables/usePaymentRealtime.ts`。
- 协作契约（与相邻模块）：后端端点统一 `/api/*`（vite 剥 `/api` 前缀转发 19127），实时走 `@repo/core` SocketTemplate（优先全局 socket，支付壳回退 SSE `/sse/connect`）。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 订单列表状态次级文案（来源/时点）、整行点击开详情、详情钮单抽屉 | 支持 | `PaymentOrdersView.vue:statusSubText/onOrderRowClick`；第六轮验收 V6-02~V6-04（`prod-round6-enhance.json` 16/16） |
| 窄屏默认「客服简洁」列集（≤600px 无本地偏好时） | 支持 | `useColumnPreset.ts` 的 `opts.narrowDefaultValue="service"`；V6-05（375 列表头实测无渠道列） |
| 窄屏详情描述单列（≤760px，含状态日志描述） | 支持 | `PaymentOrdersView.vue:detailColumnCount`（随 resize）；V6-06（标签纵向堆叠，截图 `V6-04-375详情单列.png`） |
| 渠道空值占位、全额退款实收说明 | 支持 | `PaymentOrdersView.vue:channelDisplay` +「全额退款后实收 0」；代码核对 |
| 统计中心导出 CSV、面板下钻、预测免责、实时未连接降级 | 支持 | `StatsView.vue:exportStats/PANEL_DRILL` + `usePaymentRealtimeConnected()`；V6-07~V6-11（下载事件命中、下钻 hash 切 `#/orders`、文案「实时未连接，显示当前快照」） |
| 全局配置保存二次确认、支付宝公钥默认掩码与显隐切换 | 支持 | `GlobalConfigView.vue:submit/publicKeyVisible`；V6-12/V6-13（取消确认零 PUT） |
| 钱包充值/转账/提现订单标题区分「待确认」与直接入账 | 支持 | `WalletsView.vue:CREATE_TITLES` + 弹窗口径说明；V6-14 |
| 生产渠道真实资金、对账真实触发结果 | 不支持 | 无凭据与无沙箱通知，不伪造；支付宝退款异步真实推送沙箱不发（见验收报告 §三十二） |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 本模块无 SPI 提供与消费 | - | - | @pages/payment | 不支持 | 前端页面包：无 `META-INF/extensions`、无 `@Spi`；实时通道经 `@repo/core` 的 SocketTemplate 契约消费（`usePaymentRealtime.ts`），非本模块扩展点 |

## 4. 任务：已完成

- ~~统计中心接后端时间轮 + 操作人归属 + 交易流水导出（增强 P0）~~（2026-12-17，证据：① `StatsView.vue` 新增 `fetchPaymentStatSummary("payment-orders"/"refunds"/"wallet-accounts"/"products")` 与 `fetchPaymentStatConfigs()`，KPI 改「服务端优先、缺失回落最近 200 条」，页头显示真实窗口（实测「今日 · 后端时间轮每 60 秒重算（口径在「统计配置」调整）」），KPI 实测 钱包可用余额 ¥319.84、在售商品 15/15；② 操作人不再写死 `admin`：`payCommon.currentOperatorName()` 走框架 `resolveUserDisplayInfo()`，订单/退款/钱包充值/开户四处改用它，弹窗实测操作人为「管理员」；③ 交易流水新增「导出 CSV」（过滤栏顶行，导出当前筛选全量，`collectAll` 分页拉取，实测下载 `交易流水-20261217-171348.csv`），商品管理与销售商管理同一套接法（商品 `.prod-toolbar`、销售商 `.seller-toolbar`，销售商状态筛选按列表同口径前端过滤），**点击均已实测真实下载**：`商品-20261217-204750.csv`、`销售商-20261217-205817.csv`；④ `vue-tsc -p pages/payment` 对六个改动页零新增错误（仅余 `packages/theme` 的 `vue-sliding-puzzle` TS7016 基线；同轮修掉 `PaymentOrdersView` 的 `CHANNEL_TYPE_TAG[null]` 索引类型错误与导出列的类型不匹配）；⑤ 回归 `prod-human-all-11-11.json`（商品）8/8、`-12-12.json`（销售商）8/8

- ~~凭据自检结论展示补 `UNAVAILABLE`~~（2026-12-17，证据：`credentialCheckTagType` 新增 `warning`（UNAVAILABLE），toast 对 `UNAVAILABLE`/`UNSUPPORTED` 走 warning、不再用 danger——上游系统异常不是「密钥错了」，避免误导用户重填凭据；真实链路在渠道 1 连续 8 次自检中命中 1 次 `UNAVAILABLE`）

- ~~渠道弹窗支持配置支付宝「沙箱卖家账号」~~（2026-12-17，证据：沙箱位开启时高级配置追加「沙箱 AppID / 沙箱卖家商户号 / 沙箱应用私钥 / 沙箱支付宝公钥」四字段，写 `extConfig.sandbox*`（与生产凭据分开存，后端加密、回显打码 `******`，留空=保持）；同区提示「买家账号由支付宝沙箱控制台提供、不在本页配置」。验证：后端临时渠道创建/自检/清除/删除全链路（`CREDENTIAL_INVALID` 证明用沙箱私钥；清除后 `extConfig={}`、自检回落缺生产凭据；DB `LIKE 'ACC-%'` 归零），`MerchantChannelsView.vue` SFC 解析 SCRIPT_OK/TEMPLATE_OK。**清除入口**：说明行右侧方形按钮（`Delete`，仅已配置可点）标记清除、`RefreshLeft` 撤销；标记后保存会删除沙箱非密钥键并下发密钥空串（四个 sandbox 输入在标记后禁用））

- ~~支付控制台增强清单落地~~（2026-12-14，证据：定向 vue-tsc 支付页错误 0（全仓基线 10 条 theme/ui 既有）；第六轮浏览器验收 `prod-round6-enhance.json` 16/16，截图 `V6-01~V6-10`；代码随 chore sync `645f561ef` 入库）
- ~~人眼级全控件生产验收~~（2026-12-14，证据：`prod-human-all.json` 132/134 + `prod-human-fix2.json` 7/7，截图 `H-*.png` 80 张落 `D:\ch\验收报告\05-支付\支付验收文档\生产级交付验收\`；统计配置启停往返已还原，写入口边界零写）
- ~~人眼级全控件深挖验收~~（2026-12-14，证据：`prod-human-deep.json` 76/76，截图 `HD-*.png` 35 张；详情浮层内动作钮已枚举，复制/查询重置链真点，六卡状态实读，写开口零落库）
- ~~「仍未实测」真写收口~~（2026-12-14，证据：`prod-unmeasured-writes.json` 22/23 + `prod-unmeasured-fixg4.json` 6/6，截图 `U-*`/`UG*` 28 张；发券 `CPN179723011784669A1F7`、提现双终态单号、对账 `RCS1797230232018E749FA`、配置 `61→68→61` 均已回读）
- ~~会员管理与商品预览左右分栏~~（2026-12-14，证据：`prod-member-preview.json` 18/18，截图 `MB-*` 共 12 张；Lucian #056 周期切换+套餐环选+权益清单，#051 左属性右商品预览；重复购买开关开启续期叠加、9 折试算 `100→90` 均回读，验收数据精确清理归零）
- ~~会员折扣接入普通下单计价（前端渠道口径统一）~~（2026-12-15，证据：`prod-member-order-discount.json` 14/14，截图 `MBD-*`；会员页渠道下拉改传后端枚举 `WALLET/WECHAT/ALIPAY…`，普通下单 100 元命中 9 折回读 90/10，无会员对照 100 原价）
- ~~会员折扣多商品明细逐行命中（前端明细类型）~~（2026-12-15，证据：`prod-member-lines-discount.json` 13/13，截图 `MBL-*`；`paymentApi.ts` 新增 `OrderItemCreateDTO`，两行下单仅命中行优惠 6、未命中行 0 回读一致）
- ~~支付宝渠道补退款通知地址字段~~（2026-12-15，证据：`prod-alipay-refund-notify.json` 9/9，截图 `RN-01~RN-03`；保存回读为验收地址、重开回显一致、清空还原后回读原值，探针 `restore-alipay-refund-ui` 5/5 证明渠道 4 已还原为空）
- ~~支付功能补齐增强（预付/支付分/分账可见/路由懒加载/会员分页与多行试算/渠道 serverUrl 可见/裸按钮与令牌收敛）~~（2026-12-15，证据：`prod-enhance-20261215.json` 10/10（截图 `ENH-*`）、`prod-member-lines-discount.json` 13/13（截图 `MBL-*`，验后精确清理归零）、定向 vue-tsc 本轮文件 0 新增错误；ReTable TDZ 与支付壳语言包排除同轮修复）
- ~~修复订单分表配置页 `computed` 未导入导致整页白屏~~（2026-12-16，证据：`OrderPartitionConfigView.vue` 导入补 `computed`；浏览器复验 `prod-human-all.json` 中 P17 由 FAIL 转 PASS 段，页面恢复渲染业务策略/自动建表/自动迁移三项计数并发出真实 GET）
- ~~人眼级全控件生产验收（第十七轮）~~（2026-12-16，证据：`prod-human-all.json` MTIME `2026-12-16 15:14` 全量 130/134，截图 `H-*.png` 今日新增 66 张；按钮级深挖 `prod-human-deep.json` 74/77。未通过均已知：商品/库存/统计配置三页在验收段遇 19127 中断（9 个候选端点全 502、随后 health 连续 15 次 000），落「重新加载」错误态；支付配置为纯表单页无详情类控件（`prod-human-fix2` 已覆盖）；商户支付方式实测扩到 10 张，原「恰好 6 张」断言过时已改为下界+状态可读）
- ~~商品/库存/统计配置三页复验（第十八轮，后端缺端点恢复后）~~（2026-12-17，证据：三页真实数据零 4xx——库存 `rows=10`、商品 `rows=20`（商品总数 15/在售 15/待审核）、统计配置 `rows=12`；逐页人眼级分段 `prod-human-all-11-11.json` 8/8、`-12-12` 8/8、`-13-13` 8/8、`-14-14` 8/8、`-15-15` 8/8（商品页「新增商品」弹窗开→未保存即关、零落库；库存页「设置库存」同口径），`-1-5` 36/36、`-6-10` 36/36、`-16-19` 29/29，合计 **141/141 全过**。根因是后端 `/product/**`、`/stat/**` 从未入库（12-16 重建丢失），已在 `spring-api-support-common-payment-starter` 反编译恢复并部署 19127；同轮修掉验收探针的浏览器泄漏——崩溃路径未关浏览器导致 76 个 headless 残留，`prod-human-all.mjs` 已在 `catch` 内 `browser.close()` 后退出）

## 5. 任务：进行中

- 库存 CSV 导出点击复验（2026-12-17 开始）：代码与类型检查已完成（`StockView.exportStock`，`.stock-toolbar` 导出按钮），**点击未实测**——194 自 2026-12-17 21:30 起登录被「人机验证」闸门锁死（`S0503C0000 请先完成人机验证`，登录页不渲染验证控件，真人同样登不进）；前置：关掉该闸门或恢复登录页验证控件

- 渠道页能力可用性增强（2026-12-16 开始）：#1 渠道弹窗按渠道渲染凭据字段并与后端必填同源（微信/支付宝/易支付/QQ/银联/京东/PayPal 各自的 label、密码框、私钥文本域与必填标记）、#2 目录加载失败态（不再把"没加载到"显示成"没有支付方式"，能力标签在目录未就绪时显示"支持情况未知"）、#3 新增「支付能力矩阵」弹窗（渠道 × 子类型 × 已实现/暂未实现 × 资金未实测，可按"仅未实现"筛选）、#4 新渠道补退款通知地址与银联网关高级项。代码与编码校验已完成（单文件 SFC 解析 SCRIPT_OK/TEMPLATE_OK）；按 2026-12-16 新规不做 build 门禁，浏览器点选验收待 dev 实例恢复后补跑
- UI/功能增强第二批（2026-12-15 开始）：#1 筛选 URL 同步补齐商品/库存/销售商/支付分/会员五页 #2 全局配置保存确认按已改字段分组列示 #3 库存/商品/支付分/会员订单状态时间次行。代码与编码校验已完成；浏览器 `prod-enhance-r14.json` 5 项已通过（销售商筛选写 URL、支付分 openId、会员 status 同步、配置确认分组正文+取消零写、登录水合），商品/库存两页因 19127 端点 404 与 `packages/ui` 他会话在途改动未跑通，待环境恢复补跑
- UI/功能增强三项落地（2026-12-15 开始）：#1 窄屏详情单列统一（提取共享 `useDetailColumnCount`，各抽屉描述列表绑定）、#2 钱包列预设窄屏默认 `balance`、#3 退款/流水状态时间次级文案；代码与编码校验已完成，浏览器验收待 19127 恢复后以 `prod-enhance-r13` 复跑锁定（首跑 E-01 已命中，余项因后端不可达未跑通）
- 筛选 URL 同步与实时状态补齐（2026-12-15 开始）：#1 钱包/商户/对账（stmt_/diff_）/券（tpl_/cpn_）/分账（ord_/rcv_，含 reactive 模型）五页接入 `useSearchUrlSync`、#2 `PaymentStatSummary` 统一渲染实时连接状态、#3 支付分与预支付详情接入 `useDetailColumnCount`；代码与定向类型检查已完成（支付页错误均为他会话既有），浏览器验收待 19127 恢复后补跑

## 6. 任务：未完成

- 生产渠道真实资金未验收（原因：无生产凭据，不得伪造；前置：生产渠道凭据到位）
- 支付宝退款异步真实推送未验收（原因：沙箱不发退款通知，验签/幂等代码路径已回放收口；前置：生产渠道真实推送）
- 其余列表页 CSV 导出未补齐（对账 / 分账 / 用户优惠券 / 券模板 / 运维看板；交易流水、商品、销售商、库存已接，照抄 `TransactionsView.exportTransactions` 的 `buildQuery + collectAll + downloadCsv`；对账与分账是多页签/派生视图，按页签各自口径先定列再动手）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`PaymentOrdersView.vue`（列表/详情/二维码/客服动作）、`StatsView.vue`（统计大屏 + 下钻 `PANEL_DRILL`）、`GlobalConfigView.vue`（全局配置 + 支付宝接入参数）、`WalletsView.vue`（账户 + 三类订单建单）、`useColumnPreset.ts`（列预设 + 窄屏默认）、`usePaymentRealtime.ts`（`usePaymentRealtimeConnected` 暴露连接状态）。
- 当前有效口径：状态次级文案唯一来源 `statusSubText()`（列表与详情共用）；详情列数唯一来源 `detailColumnCount`（≤760 单列）；统计预测仅供参考、非结算依据；实时未连接在统计页显式降级「实时未连接，显示当前快照」，禁止假装实时；钱包详情内三入口是 PENDING 待确认建单，行内「账户充值」才是直接入账。
- 易踩坑：列表状态列在主题异步组件未就绪时取样为 `<!---->`，须等标签节点出现再断言（非产品缺陷）；375 详情打开后先是加载遮罩，量测描述行须轮询到行出现（2s 单次采样得 `null`）；下钻点击后路由切换须轮询 hash（2.5s 单次采样假红）；列预设入参名 `opts` 不得与内部 `options` 列表重名（vue-tsc Duplicate identifier）。
- 最近一次大任务结论：增强六项全部落地并经第六轮浏览器验收 16/16 收口；第七轮全控件 132/134+补测 7/7、第八轮深挖 76/76、第九轮「仍未实测」真写收口主轮 22/23+补测 6/6、第十轮会员管理与商品预览左右分栏 18/18、第十一轮会员折扣接入普通下单 14/14、第十二轮多商品逐行命中 13/13、第十三轮状态机静态表流转、第十四轮支付宝退款通知字段 9/9、第十五轮支付功能补齐 10/10；第十七轮（2026-12-16）人眼级全控件 130/134 + 按钮级深挖 74/77，同轮修复 `OrderPartitionConfigView` 缺 `computed` 导入导致的整页白屏；当前 19127 上 商品/库存/统计配置 三端点 404 已修（2026-12-17：后端 `/product/**`、`/stat/**` 从未入库、12-16 重建丢失，已反编译恢复并部署，三页复验零 4xx）。生产真实资金与支付宝退款真实推送仍按 §6 结构性未实测。**探针侧坑（2026-12-17 修）**：`prod-human-all` 系列历史「Target page/browser has been closed」不是页面缺陷——崩溃路径没关浏览器，本机累积 76 个 headless 残留（同组 39 个）后新分段一开跑即被拖崩；脚本已补 `catch` 里 `browser.close()`，残留按 `CommandLine` 含 `playwright_chromiumdev_profile` 精确清理后商品页 8/8。`/actuator/health` 回 503 时业务端点与三页数据仍正常，判活看业务接口。**口径变更（2026-12-17）**：统计中心 KPI 优先后端时间轮摘要（`/stat/summary` + `/stat/config` 决定窗口/间隔），摘要缺失才回落「最近 200 条」；写操作的「操作人」统一走 `payCommon.currentOperatorName()`（框架用户展示口径），不再写死 `admin`。
