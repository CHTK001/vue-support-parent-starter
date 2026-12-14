模块：@pages/payment｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/payment｜构建：package.json｜最后更新：2026-12-14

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

- ~~支付控制台增强清单落地~~（2026-12-14，证据：定向 vue-tsc 支付页错误 0（全仓基线 10 条 theme/ui 既有）；第六轮浏览器验收 `prod-round6-enhance.json` 16/16，截图 `V6-01~V6-10`；代码随 chore sync `645f561ef` 入库）
- ~~人眼级全控件生产验收~~（2026-12-14，证据：`prod-human-all.json` 132/134 + `prod-human-fix2.json` 7/7，截图 `H-*.png` 80 张落 `D:\ch\验收报告\05-支付\支付验收文档\生产级交付验收\`；统计配置启停往返已还原，写入口边界零写）
- ~~人眼级全控件深挖验收~~（2026-12-14，证据：`prod-human-deep.json` 76/76，截图 `HD-*.png` 35 张；详情浮层内动作钮已枚举，复制/查询重置链真点，六卡状态实读，写开口零落库）

## 5. 任务：进行中

- 「仍未实测」真写收口（2026-12-14 开始）：发券真实发放+用户券回读、提现 PENDING→APPROVED→到账SUCCESS 终态与另一单失败/拒绝退冻回读、对账真实触发回读对账单号、全局配置其余字段往返保存回读；写入后按精确单号还原（券无删除端点则保留并回读计数、提现终态不可逆以 API 回读为准）。生产渠道真实资金与支付宝退款异步推送维持未实测（无生产凭据、沙箱不发）。

## 6. 任务：未完成

- 发券真实发放、提现终态确认（到账/成功）、对账真实触发的后端结果未在本轮真写验证（原因：本轮只验下拉真选与确认框取消零写；前置：专用账户数据与可还原窗口）
- 生产渠道真实资金与支付宝退款异步真实推送未验收（原因：沙箱不发退款通知、无生产凭据；维持「未实测」口径不得标支持）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`PaymentOrdersView.vue`（列表/详情/二维码/客服动作）、`StatsView.vue`（统计大屏 + 下钻 `PANEL_DRILL`）、`GlobalConfigView.vue`（全局配置 + 支付宝接入参数）、`WalletsView.vue`（账户 + 三类订单建单）、`useColumnPreset.ts`（列预设 + 窄屏默认）、`usePaymentRealtime.ts`（`usePaymentRealtimeConnected` 暴露连接状态）。
- 当前有效口径：状态次级文案唯一来源 `statusSubText()`（列表与详情共用）；详情列数唯一来源 `detailColumnCount`（≤760 单列）；统计预测仅供参考、非结算依据；实时未连接在统计页显式降级「实时未连接，显示当前快照」，禁止假装实时；钱包详情内三入口是 PENDING 待确认建单，行内「账户充值」才是直接入账。
- 易踩坑：列表状态列在主题异步组件未就绪时取样为 `<!---->`，须等标签节点出现再断言（非产品缺陷）；375 详情打开后先是加载遮罩，量测描述行须轮询到行出现（2s 单次采样得 `null`）；下钻点击后路由切换须轮询 hash（2.5s 单次采样假红）；列预设入参名 `opts` 不得与内部 `options` 列表重名（vue-tsc Duplicate identifier）。
- 最近一次大任务结论：增强六项全部落地并经第六轮浏览器验收 16/16 收口；第七轮人眼级全控件验收覆盖 19 路由（菜单进入→控件枚举→只读真点→写入口边界零写→检索复位）132/134+补测 7/7，第八轮深挖逐按钮/图标（含浮层内动作钮枚举、六卡状态实读）76/76，截图累计 `H-*` 80 张 + `HD-*` 35 张；真写终态与生产资金仍按 §6 口径未实测。
