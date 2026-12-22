/**
 * 策略配置键的中文显示名（给人用，不是机器键）。
 *
 * <p>策略中心各模块的键名来自后端 {@code PolicyModule#keys()}，是可枚举但会随模块
 * 扩展的机器标识。显示层按「i18n 词条 → 本表 → 原始键」三级兜底：先查
 * {@code policy.pcenter.labels.<key>}，未命中回退本表，再未命中保留原始键
 * （原始键仅作布局兜底，不作为展示预期）。新增模块键时优先在本表补一行。</p>
 *
 * <p>键名即后端 {@code PolicyModule#keys()} 的原样字面量，大小写敏感，
 * 不要按 camelCase / PascalCase 猜写。</p>
 */
export const POLICY_CONFIG_LABELS: Record<string, string> = {
  // —— 通用开关 / 签名 / 路径 ——
  enable: "总开关",
  enabled: "启用",
  includePaths: "拦截路径",
  excludePaths: "豁免路径",
  ApiSignOpen: "强制签名",
  // —— 接口聚合 aggregate ——
  parallel: "并行转发",
  maxElementsPerCall: "单次聚合元素上限",
  targetTimeoutMillis: "目标超时（毫秒）",
  parallelThreads: "并行线程数",
  partialFailureTolerant: "部分失败容忍",
  defaultTargets: "默认目标（Bean 名）",
  // —— 请求/响应加密 codec ——
  CodecRequestOpen: "请求加密",
  CodecResponseOpen: "响应加密",
  CodecTraceOpen: "分段传输",
  CodecSniffOpen: "爬虫嗅探挑战",
  CodecType: "加密算法",
  CodecRequestKey: "加密密钥",
  // —— 跨域 CORS cors ——
  allowedOrigins: "允许来源",
  allowedMethods: "允许方法",
  allowCredentials: "携带凭据",
  patterns: "匹配路径",
  // —— 灰度发布 gray ——
  headerName: "灰度请求头",
  defaultPercentage: "默认灰度比例（%）",
  globalUsers: "全局灰度用户",
  globalIps: "全局灰度 IP",
  globalRoles: "全局灰度角色",
  // —— 爬虫拦截 bot-sniff ——
  ticketTtlSeconds: "放行有效期（秒）",
  secretKey: "签名密钥",
  // —— 防重放 nonce ——
  windowSeconds: "时间窗口（秒）",
  // —— 时间区间 time-window ——
  windows: "允许时间段",
  toleranceSeconds: "边界容错（秒）",
  days: "允许星期",
  statusCode: "拒绝状态码",
  message: "拒绝文案",
  // —— OAuth 鉴权 oauth ——
  dynamicWhitelist: "动态白名单",
  useDefaultWhitelist: "使用内置白名单",
  protocol: "协议",
  address: "服务地址",
  encryption: "加密方式",
  enableEncryption: "启用加密",
  // —— 限流与名单 system ——
  globalEnabled: "全局总开关",
  globalQps: "全局 QPS",
  globalBurst: "突发额度",
  globalDimension: "限流维度",
  // —— AI 内容审查 ai-review ——
  model: "审查模型名",
  threshold: "触发阈值",
};
