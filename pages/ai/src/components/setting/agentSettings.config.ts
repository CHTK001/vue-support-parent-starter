export type CapabilitySwitch = 'inherit' | 'on' | 'off'
export type AgentMode = '' | 'SINGLE' | 'ROUTER' | 'AUTO' | 'PIPELINE' | 'FAN_OUT' | 'PLAN_AND_EXECUTE'
export type RetryBackoff = 'FIXED' | 'LINEAR' | 'EXPONENTIAL'

export interface RuntimeProvider {
  id: string
  name: string
  available: boolean
  features: string[]
  reason?: string
}

export interface ManagedAgent {
  agent_id: string
  parent_id?: string | null
  sort_order?: number | null
  name: string
  description?: string | null
  role?: string | null
  instruction?: string | null
  system_prompt?: string | null
  provider_id?: string | null
  model?: string | null
  enabled?: boolean
  mcp_ids?: string[] | null
  skill_ids?: string[] | null
  strategy?: Record<string, unknown>
}

export interface AgentForm {
  agentName: string
  description: string
  role: string
  instruction: string
  systemPrompt: string
  providerId: string
  model: string
  runtimeProvider: string
  sortOrder: number
  enabled: boolean
  mcpMode: CapabilitySwitch
  mcpInherit: boolean
  mcpServers: string[]
  subAgentMode: CapabilitySwitch
  skillsInherit: boolean
  defaultSkills: string[]
  memory: boolean
  planning: boolean
  mode: AgentMode
  shellTool: boolean
  planMaxTask: number
  maxToolIterations: number
  maxTotalTokens: string
  decisionEnabled: boolean
  decisionProviderId: string
  decisionModel: string
  decisionRiskAssessment: boolean
  decisionTool: boolean
  decisionHighRisk: boolean
  decisionConfidence: number
  maxRetries: number
  retryBaseDelay: number
  retryMaxDelay: number
  retryBackoff: RetryBackoff
  compressionEnabled: boolean
  compressionThreshold: number
  deviationThreshold: number
  retainMessages: number
}

export const createForm = (): AgentForm => ({
  agentName: '', description: '', role: '', instruction: '', systemPrompt: '',
  providerId: '', model: '', runtimeProvider: '', sortOrder: 0, enabled: true,
  mcpMode: 'inherit', mcpInherit: true, mcpServers: [], subAgentMode: 'inherit',
  skillsInherit: true, defaultSkills: [], memory: true, planning: false,
  mode: '', shellTool: true, planMaxTask: 0, maxToolIterations: 0, maxTotalTokens: '0',
  decisionEnabled: false, decisionProviderId: '', decisionModel: '',
  decisionRiskAssessment: true, decisionTool: false, decisionHighRisk: false, decisionConfidence: 0.8,
  maxRetries: 0, retryBaseDelay: 1000, retryMaxDelay: 30000, retryBackoff: 'EXPONENTIAL',
  compressionEnabled: false, compressionThreshold: 12, deviationThreshold: 6, retainMessages: 6,
})

export const decimalText = (value: unknown): string => {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) throw new Error('预算数值超出前端精度，请更新后端后重新读取')
  return String(value ?? '0').trim().replace(/^0+(?=\d)/, '')
}

const asRecord = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const asText = (value: unknown): string => typeof value === 'string' ? value : ''
const asBool = (value: unknown, fallback: boolean): boolean => {
  if (typeof value === 'boolean') return value
  const text = String(value ?? '').trim().toLowerCase()
  if (['true', '1', 'yes', 'on'].includes(text)) return true
  if (['false', '0', 'no', 'off'].includes(text)) return false
  return fallback
}
const asInt = (value: unknown, fallback = 0): number => {
  if (value === null || value === undefined || value === '') return fallback
  const number = Number(value)
  return Number.isSafeInteger(number) && number >= 0 ? number : fallback
}
const asList = (value: unknown): string[] => (Array.isArray(value) ? value : String(value ?? '').split(','))
  .map((item) => String(item ?? '').trim()).filter(Boolean)
export const asSwitch = (value: unknown): CapabilitySwitch => {
  const text = String(value ?? '').trim().toLowerCase()
  return text === 'on' || text === 'off' ? text : 'inherit'
}

export function normalizeForm(source?: ManagedAgent | Record<string, unknown>): AgentForm {
  if (!source) return createForm()
  const strategy = asRecord(source.strategy)
  const decision = asRecord(strategy.decision)
  const retry = asRecord(strategy.retry)
  const compression = asRecord(strategy.compression)
  const mode = asText(strategy.mode).toUpperCase()
  const backoff = asText(retry.backoff).toUpperCase()
  const confidence = decision.minimum_confidence == null ? 0.8 : Number(decision.minimum_confidence)
  return {
    agentName: asText(source.name), description: asText(source.description), role: asText(source.role),
    instruction: asText(source.instruction), systemPrompt: asText(source.system_prompt),
    providerId: asText(source.provider_id), model: asText(source.model),
    runtimeProvider: asText(strategy.runtime_provider), sortOrder: asInt(source.sort_order), enabled: source.enabled !== false,
    mcpMode: asSwitch(strategy.mcp_mode ?? (strategy.mcp === undefined ? 'inherit' : asBool(strategy.mcp, true) ? 'on' : 'off')),
    mcpInherit: source.mcp_ids == null, mcpServers: asList(source.mcp_ids),
    subAgentMode: asSwitch(strategy.sub_agent_mode), skillsInherit: source.skill_ids == null,
    defaultSkills: asList(source.skill_ids), memory: asBool(strategy.memory, true), planning: asBool(strategy.planning, false),
    mode: (['SINGLE', 'ROUTER', 'AUTO', 'PIPELINE', 'FAN_OUT', 'PLAN_AND_EXECUTE'].includes(mode) ? mode : '') as AgentMode,
    shellTool: asBool(strategy.shell_tool, true), planMaxTask: asInt(strategy.plan_max_task),
    maxToolIterations: asInt(strategy.max_tool_iterations), maxTotalTokens: decimalText(strategy.max_total_tokens ?? strategy.max_tokens),
    decisionEnabled: asBool(decision.enabled, false), decisionProviderId: asText(decision.provider_id), decisionModel: asText(decision.model),
    decisionRiskAssessment: asBool(decision.risk_assessment, true), decisionTool: asBool(decision.decision_tool, false),
    decisionHighRisk: asBool(decision.auto_approve_high_risk, false), decisionConfidence: Number.isFinite(confidence) ? confidence : 0.8,
    maxRetries: asInt(retry.max_retries), retryBaseDelay: asInt(retry.base_delay_millis, 1000), retryMaxDelay: asInt(retry.max_delay_millis, 30000),
    retryBackoff: (['FIXED', 'LINEAR', 'EXPONENTIAL'].includes(backoff) ? backoff : 'EXPONENTIAL') as RetryBackoff,
    compressionEnabled: asBool(compression.enabled, false), compressionThreshold: asInt(compression.context_compression_threshold, 12),
    deviationThreshold: asInt(compression.context_deviation_threshold, 6), retainMessages: asInt(compression.retain_messages, 6),
  }
}

export const cloneForm = (source: AgentForm): AgentForm => ({
  ...source, mcpServers: [...source.mcpServers], defaultSkills: [...source.defaultSkills],
})

export function agentPayload(form: AgentForm, previous?: ManagedAgent): Record<string, unknown> {
  const strategy = previous?.strategy ?? {}
  return {
    name: form.agentName.trim(), description: form.description, role: form.role,
    instruction: form.instruction, system_prompt: form.systemPrompt,
    provider_id: form.providerId || null, model: form.model || null, enabled: form.enabled, sort_order: form.sortOrder,
    mcp_ids: form.mcpInherit ? null : [...form.mcpServers], skill_ids: form.skillsInherit ? null : [...form.defaultSkills],
    strategy: {
      ...strategy, runtime_provider: form.runtimeProvider || null, mode: form.mode || null,
      mcp_mode: form.mcpMode, sub_agent_mode: form.subAgentMode, memory: form.memory, planning: form.planning,
      shell_tool: form.shellTool, plan_max_task: form.planMaxTask,
      max_tool_iterations: form.maxToolIterations, max_total_tokens: decimalText(form.maxTotalTokens),
      decision: {
        ...asRecord(strategy.decision), enabled: form.decisionEnabled, provider_id: form.decisionProviderId,
        model: form.decisionModel, risk_assessment: form.decisionRiskAssessment, decision_tool: form.decisionTool,
        auto_approve_high_risk: form.decisionHighRisk, minimum_confidence: form.decisionConfidence,
      },
      retry: {
        ...asRecord(strategy.retry), max_retries: form.maxRetries, base_delay_millis: form.retryBaseDelay,
        max_delay_millis: form.retryMaxDelay, backoff: form.retryBackoff,
      },
      compression: {
        ...asRecord(strategy.compression), enabled: form.compressionEnabled,
        context_compression_threshold: form.compressionThreshold,
        context_deviation_threshold: form.deviationThreshold, retain_messages: form.retainMessages,
      },
    },
  }
}

const RUNTIME_FEATURE_LABELS: Record<string, string> = {
  mcp: 'MCP', skills: '技能', memory: '记忆体', planning: '规划', 'shell-control': 'Shell 控制',
  'plan-task-limit': '规划任务上限', 'tool-iterations': '工具循环轮数',
  'decision-risk': '风险决策', 'decision-tool': '决策工具', retry: '重试', compression: '上下文压缩',
  budget: '预算', stream: '流式输出', resume: '暂停恢复', 'native-read-only': '原生只读',
}
export const runtimeFeatureLabel = (feature: string): string => RUNTIME_FEATURE_LABELS[feature]
  ?? (feature.startsWith('mode:') ? feature.slice(5) : feature)

export function unwrapAgentResponse(response: unknown): unknown {
  let current = response
  for (let depth = 0; depth < 4; depth++) {
    const object = asRecord(current)
    // AI ApiResult 的成功 code 为 null；框架 ReturnResult 的成功码来自 ReturnCode.SUCCESS（00000）。
    const failedCode = object.code !== undefined && object.code !== null && object.code !== '' && object.code !== '00000'
    const failedStatus = typeof object.status === 'number' && (object.status < 200 || object.status >= 300)
    if (object.success === false || object.ok === false || failedCode || failedStatus) {
      const error = new Error(asText(object.error) || asText(object.msg) || asText(object.message) || `Agent 请求失败${object.code ? `（${object.code}）` : ''}`) as Error & { code?: unknown; status?: unknown }
      error.code = object.code
      error.status = object.status
      throw error
    }
    if ('data' in object && ('success' in object || 'ok' in object || 'code' in object || typeof object.status === 'number')) current = object.data
    else break
  }
  return current
}

/** 只用于读取；到时即结束本轮等待，迟到结果不会继续写回表单。写入超时须先核对服务端结果。 */
export function boundedAgentRead<T>(request: Promise<T>, label: string, timeout = 15000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label}读取超时（${timeout / 1000} 秒），请重试`)), timeout)
    request.then((value) => { clearTimeout(timer); resolve(value) }, (error: unknown) => {
      clearTimeout(timer)
      reject(new Error(readErrorMessage(error, label)))
    })
  })
}

/**
 * 读取失败的展示文案。
 *
 * <p>优先使用后端返回的 msg/message（例如「运行时 Agent 不存在: providers」），
 * 其次带上 HTTP 状态码；只有拿不到任何原因时才回落到「读取失败」。
 * 之前所有失败都被写成「读取超时」，端点 404 也会被显示成超时，误导排障方向。</p>
 */
function readErrorMessage(error: unknown, label: string): string {
  const record = error && typeof error === 'object' ? (error as Record<string, any>) : {}
  const response = record.response ?? {}
  const data = response.data ?? {}
  const backend = data.msg ?? data.message ?? record.msg ?? record.message
  if (typeof backend === 'string' && backend.trim()) return backend.trim()
  if (typeof response.status === 'number') return `${label}读取失败（HTTP ${response.status}）`
  return `${label}读取失败`
}

export function runtimeProvidersFromResponse(response: unknown): RuntimeProvider[] {
  const data = unwrapAgentResponse(response)
  if (!Array.isArray(data)) throw new Error('Agent 引擎目录响应格式不正确')
  return data.map((value) => {
    const item = asRecord(value)
    const id = asText(item.id).trim()
    if (!id) throw new Error('Agent 引擎目录缺少标识')
    return {
      id, name: asText(item.name) || id, available: item.available === true,
      features: Array.isArray(item.features) ? item.features.filter((feature): feature is string => typeof feature === 'string') : [],
      reason: typeof item.reason === 'string' ? item.reason : undefined,
    }
  })
}
