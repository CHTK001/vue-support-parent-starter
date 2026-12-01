# 用量管理 Token 单位文案统一

Written against: `9f4a2db0a6986b5f7e0f275d48bfb750284ad5f8`

本计划对应用户选定的第 1 项发现。2026-11-30 已按用户“继续”指令落实四处文案修改；实际检查结果见 `D:/ch/验收报告/用量管理界面验收.md` 的本次补充记录。下述验证仍作为验收要求，未实测项不视为通过。

## Design language

- Audited surface: AI 控制台正式 `/usage` 页的模型详情和“全部模型”弹窗。
- Design sources: 本仓 `AGENTS.md:10-14,41-45`；正式页面实际加载的 `pages/ai/src/styles/tokens.css` 与 `styles/refactor.css`。
- Documented decisions: 保留总览、成本与预算、性能与质量、调用明细四分区，“全部”默认范围，以及常驻的单一明细表实例；保持 koi 外观和真实接口。
- Governing owners and consumers: `UsagePage.vue` 持有弹窗模板，`useUsageBoard.ts` 提供 Token 数据，`UsageDetailTable.vue` 提供同任务的术语对照。
- Explicit exceptions: None documented。

## Evidence chain

- Surface: `pages/ai/src/main.js:396-399` 将正式 `/usage` 路由懒加载到 `components/management/UsagePage.vue`。页面 `:431,449-455` 分别连接“全部”入口和模型色块点击事件。
- Problem: `pages/ai/src/components/management/UsagePage.vue:791,795,799` 将 `promptTokens`、`completionTokens`、`totalTokens` 标成“输入词数”“输出词数”“词数总计”；`:846,863` 将 `r.row.totalTokens` 列标成“词数”。字段属于 Token 计数，没有词数换算。
- Design evidence: 同页任务的明细浮层在 `pages/ai/src/components/management/UsageDetailTable.vue:96-109` 对同类字段使用“输入 Token”“输出 Token”“总 Token”，构成直接的用户可见单位矛盾。
- Runtime: `pages/ai/src/composables/useUsageBoard.ts:2177-2211` 将模型行或聚合色块中的 Token 字段原样传入 `treemapSelected`，随后打开模型详情；`:2215-2216` 打开“全部模型”。
- Owner: `pages/ai/src/components/management/UsagePage.vue` 的四处文本节点。
- Scope and affected surfaces: 正式页中单个模型详情、真实数据存在时的“其他 N 项”聚合详情，以及“全部模型”表头。
- Uncertainty: 本轮只有源码证据，没有重新启动或检查运行环境；新文案在窄屏弹窗中的实际呈现需实施后验证。

## Design decision

仅将四处标签依次改为“输入 Token”“输出 Token”“总 Token”“总 Token”。直接复用明细表现有术语；保留所有字段绑定、数值格式化、表格列顺序与交互。此次不引入翻译工具、单位转换或新的 UI 组件。

## Reuse

- 文案范例：`pages/ai/src/components/management/UsageDetailTable.vue:96-109`。
- 格式化：继续使用 `board.fmtToken(...)`，不将 Token 改为中文词数，不调整原始数值。
- 弹窗：继续使用页面已有 `ReDialog` 和 `ReButton`，不调整公共组件或全局主题。

## Changes

1. `pages/ai/src/components/management/UsagePage.vue`
   - Change: `:791` 的“输入词数”改为“输入 Token”；`:795` 的“输出词数”改为“输出 Token”；`:799` 的“词数总计”改为“总 Token”；`:846` 的“词数”改为“总 Token”。以字段绑定定位，行号只是本次审计坐标。
   - Preserve: `promptTokens`、`completionTokens`、`totalTokens`、`r.row.totalTokens` 绑定，`fmtToken` 格式化，Token/费用口径切换，成员列表，关闭和“查看该模型明细”操作。
   - Verify: 两类弹窗的四处标签与其绑定的真实计数一致；费用口径下总 Token 列仍表示 Token，不随当前费用口径改单位。

## Scope

- Inherit: `PageVariantPreview.vue:55,72` 的 usage A 直接复用正式组件，因而自然继承文案；不为预览复制实现。
- Verify: 总览与成本分区打开相同弹窗时，文案一致；单个模型和聚合模型详情共用的模板均覆盖。
- Exclude: `UsagePageB.vue` 至 `UsagePageF.vue` 为设计预览；不以其文案作为正式页缺陷，也不修改这些文件。不修改模型费用展示、失败分析图、SSE、Socket.IO、检测配置、后端、全局框架或其他页面。

## Validation

- Product: 用真实管理员会话和真实用量数据打开模型详情，按当前真实响应核对输入、输出、总 Token；不得按字符串长度推算 Token，不为验证写入假数据。
- Interface: 在总览或成本分区分别打开模型色块和“全部模型”，验证新标签、关闭操作和“查看该模型明细”的既有行为。若真实数据没有聚合块或对应样本，记录该条件未实测，不能造数冒充实测。
- Interface: 明暗主题、桌面与 390px 窄屏下检查标签和数值不互相遮挡；键盘可打开并关闭已有入口，关闭后可继续操作原页面。保持既有触控、减少动态效果支持，不将此次文案检查表述为这些能力的全面验收。
- System: 仅四处文本改动，字段绑定、请求、过滤条件、“全部”初值和单一明细表不变；无需新增测试文件来重复四个文本替换。
- Repository: 在仓库根执行 `git diff --check -- pages/ai/src/components/management/UsagePage.vue`，预期退出 0；执行 `rg -n '输入词数|输出词数|词数总计|>词数<' pages/ai/src/components/management/UsagePage.vue`，预期无匹配（rg 退出 1）。
- Repository: 用专用文件工具在 `D:/ch/project/temp/usage-token-copy-check/tsconfig.json` 建立以下配置，再从仓库根运行下面的定向类型检查；临时配置不得放入页面源码目录。

```json
{
  "extends": "../../vue-support-parent-starter/pages/ai/tsconfig.json",
  "compilerOptions": { "types": [] },
  "include": [
    "../../vue-support-parent-starter/pages/ai/src/components/management/UsagePage.vue",
    "../../vue-support-parent-starter/pages/ai/src/components/management/UsageDetailTable.vue",
    "../../vue-support-parent-starter/pages/ai/src/composables/useUsageBoard.ts",
    "../../vue-support-parent-starter/pages/ai/src/types/**/*.d.ts"
  ],
  "exclude": []
}
```

```powershell
node node_modules/.pnpm/vue-tsc@2.2.12_typescript@5.9.3/node_modules/vue-tsc/bin/vue-tsc.js -p ../temp/usage-token-copy-check/tsconfig.json --noEmit
```

- 类型检查预期退出 0；若存在仓库既有错误，使用实施前副本与实施后文件在同一配置下进行只读覆盖对照，按“文件＋错误码＋消息”归一并保留重复错误计数。不得 checkout/reset 共享工作区来取基线，不得把“零新增错误”写成“类型检查通过”。历史用量页检查曾有 `ElectronWebviewElement` 与 `Loading.vue` 声明错误，不能直接沿用历史错误数量。
- 编码检查：修改文件须为 UTF-8 无 BOM，逐字节校验 `BOM=0 / NOT_UTF8=0 / REPLACEMENT_CHAR=0`。
- 运行环境：本计划不授权启动、重启或探测服务、浏览器、隧道；仅在用户明确提供可验收环境与浏览器操作授权后进行运行态验收。环境不可用时列为未实测，继续交付可完成的源码与静态检查。
- 证据：实施后的实测结果更新到 `D:/ch/验收报告/用量管理界面验收.md`，截图放同名目录 `D:/ch/验收报告/用量管理界面验收/`；保存脱敏真实网络响应，剔除凭据、Cookie 和鉴权头。文案、类型检查、浏览器、SSE 与 Socket.IO 分项记录，不互相替代。

## Stop conditions

- 若字段已不再是 Token、组件归属改变，或当前源码已完成同样替换，先核实并更新计划，不做全仓文本替换。
- 若需要改变数据、单位算法、布局或公共组件才能达成目标，停止扩大改动并报告具体原因。
- 先确认共享工作区当前差异；只能用专用文件工具编辑自己的四处文本，不覆盖或提交其他会话内容。
- 回退只撤回本次四处文本修改；不使用 `git checkout --`、reset 或整文件历史覆盖。

## Design documentation

- 无需更新主题设计文档；本计划保留为“用量模型弹窗中的 Token 字段统一使用 Token 单位”的决策记录。
