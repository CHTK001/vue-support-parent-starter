/**
 * 上下文分类配色：与 ReChart 共用 koi 分类令牌。
 *
 * <p>点阵使用分类原色，面积图使用相同色的浅底与描边；明暗主题由 tokens.css
 * 提供对应值。保留历史导出名，避免各会话面板产生第二套配色。</p>
 *
 * <p>这份常量是唯一出处：执行轨迹 → 上下文窗口（图表 + 分类胶囊 + 明细行内色点）、
 * 侧栏会话悬停卡的迷你 treemap 都读它，避免两处各写一套又走色。</p>
 */
export const CONTEXT_KHAKI = {
  /** 系统提示词：紫色 */
  systemPrompt: "var(--chart-context-prompt)",
  /** 工具定义：蓝色 */
  tools: "var(--chart-context-tool)",
  /** 摘要 / 记忆：橙色 */
  summary: "var(--chart-context-memory)",
  /** 用户输入：绿色 */
  userPrompt: "var(--chart-context-file)",
  /** 对话消息：靛蓝色 */
  history: "var(--chart-context-history)",
} as const;

/**
 * 明细里的两个附加视图：文件 / 工具结果。
 *
 * <p>它们不是 breakdown 的独立分类（是会话内容的子集，不重复计入占比），
 * 所以只在明细列表里使用独立的分类色。</p>
 */
export const CONTEXT_KHAKI_EXTRA = {
  files: "var(--chart-context-file)",
  toolResult: "var(--chart-context-result)",
} as const;

/** breakdown 的五个键，与后端 token-stats 返回的 breakdown 字段一一对应 */
export type ContextBreakdownKey = keyof typeof CONTEXT_KHAKI;
