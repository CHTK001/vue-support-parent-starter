/**
 * Agent 工具审批的前端聚合层（切片四前端侧）。
 *
 * <p>后端在高风险工具等待确认时广播 {@code agent_approval_required}，
 * 决议（任一标签页 / 审批列表页 / 程序化调用）后广播 {@code agent_approval_resolved}。
 * 本模块做三件事：</p>
 *
 * <ol>
 *   <li>模块级单例订阅这两个 SSE 事件，维护当前用户的待审批列表（多组件共享）；</li>
 *   <li>与聊天流里的既有「确认卡」按 replyId 去重——确认卡接管的 replyId
 *       不再渲染审批卡，避免同一单据出现双卡；</li>
 *   <li>提供 {@link resolveApproval}：走 {@code POST /api/agents/approvals/{id}/resolve}
 *       决议；后端 CAS 保证同一单据只落定一次，决议成功后由 resolved 事件
 *       同步到所有标签页。</li>
 * </ol>
 *
 * <p>注意 id 体系：审批事件 payload 的 {@code sessionId} 是前端会话标识
 * （sessionUid），与聊天页路由里的会话 id 同体系；{@code dialogId} 才是后端
 * 会话主键。组件过滤时用 {@code sessionId}。</p>
 */
import { ref, watch } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { apiService } from '@/services/ApiService'
import { agentApi } from '@/services/javaApi'

/** 审批单（agent_approval_required / resolved 事件载荷的并集） */
export interface AgentApprovalItem {
  approvalId: string
  /** 关联的确认 replyId；有值时由聊天页确认卡负责渲染与决策 */
  replyId?: string
  toolCallId?: string
  /** 工具动作名（如 shell / file_write） */
  action?: string
  /** 风险等级：low / medium / high / dangerous（历史事件可能为 CRITICAL） */
  riskLevel?: string
  /** 涉及资源（路径、命令等） */
  resources?: string[] | string
  status?: string
  /** 前端会话标识（sessionUid） */
  sessionId?: string
  /** 后端会话主键 */
  dialogId?: string | number
  /** 到期时间戳（毫秒），超时后端自动置 EXPIRED */
  expireAt?: number
  createdAt?: number
  /** resolved 事件附加：决议与原因 */
  decidedBy?: string
  reason?: string
}

/** 待审批列表（按 approvalId 去重，先到先留） */
const approvals = ref<AgentApprovalItem[]>([])
/** 已被聊天页确认卡接管的 replyId：这些单据不再渲染审批卡 */
const takenReplyIds = ref<Set<string>>(new Set())

let subscribers = 0
let offRequired: (() => void) | null = null
let offResolved: (() => void) | null = null
let offConnected: (() => void) | null = null
let stopIdentity: (() => void) | null = null
let generation = 0
let revision = 0

/** 首屏和重连均补查待审快照；期间到达的事件优先，避免旧快照覆盖新决议。 */
async function refreshApprovals(): Promise<void> {
  const currentGeneration = generation
  const currentRevision = revision
  try {
    const response: any = await agentApi.listApprovals({ status: 'PENDING', pageSize: 200 })
    const data = response?.data?.data ?? response?.data ?? response
    if (currentGeneration !== generation || currentRevision !== revision) return
    approvals.value = []
    for (const item of data?.items ?? []) {
      handleRequired({ payload: { ...item, sessionId: item.sessionUid, dialogId: item.sessionId } })
    }
  } catch (error) {
    console.warn('[AgentApproval] 待审列表恢复失败', error)
  }
}

function handleRequired(event: any): void {
  revision += 1
  const payload = event?.payload
  const approvalId = payload?.approvalId
  if (!approvalId) return
  // 确认卡已接管的 replyId：审批卡让位，避免双卡
  if (payload?.replyId && takenReplyIds.value.has(String(payload.replyId))) return
  const item: AgentApprovalItem = {
    approvalId: String(approvalId),
    replyId: payload.replyId == null ? undefined : String(payload.replyId),
    toolCallId: payload.toolCallId == null ? undefined : String(payload.toolCallId),
    action: payload.action == null ? undefined : String(payload.action),
    riskLevel: payload.riskLevel == null ? undefined : String(payload.riskLevel),
    resources: payload.resources,
    status: payload.status == null ? undefined : String(payload.status),
    sessionId: payload.sessionId == null ? undefined : String(payload.sessionId),
    dialogId: payload.dialogId,
    expireAt: payload.expireAt == null ? undefined : Number(payload.expireAt),
    createdAt: payload.createdAt == null ? undefined : Number(payload.createdAt),
  }
  const idx = approvals.value.findIndex((a) => a.approvalId === item.approvalId)
  if (idx >= 0) {
    approvals.value.splice(idx, 1, item)
  } else {
    approvals.value.push(item)
  }
}

function handleResolved(event: any): void {
  revision += 1
  const payload = event?.payload
  const approvalId = payload?.approvalId
  if (!approvalId) return
  const id = String(approvalId)
  const idx = approvals.value.findIndex((a) => a.approvalId === id)
  if (idx >= 0) {
    approvals.value.splice(idx, 1)
  }
}

/** 首个消费方出现时建立订阅，最后一个退出时解除 */
function acquire(): void {
  subscribers += 1
  if (subscribers === 1) {
    offRequired = apiService.onSessionEvent('agent_approval_required', handleRequired)
    offResolved = apiService.onSessionEvent('agent_approval_resolved', handleResolved)
    offConnected = apiService.onSessionEvent('connected', () => { void refreshApprovals() })
    const auth = useAuthStore()
    stopIdentity = watch(() => [auth.user?.id, auth.token], () => {
      generation += 1
      approvals.value = []
      takenReplyIds.value = new Set()
      if (auth.isAuthenticated) void refreshApprovals()
    }, { immediate: true })
  }
}

function release(): void {
  subscribers = Math.max(0, subscribers - 1)
  if (subscribers === 0) {
    offRequired?.()
    offRequired = null
    offResolved?.()
    offResolved = null
    offConnected?.()
    offConnected = null
    stopIdentity?.()
    stopIdentity = null
    generation += 1
    approvals.value = []
    takenReplyIds.value = new Set()
  }
}

/**
 * 确认卡接管某 replyId（聊天流 confirmation 帧到达时调用）。
 *
 * <p>两个方向都覆盖：确认卡先到——此后 required 事件直接忽略；
 * 审批事件先到——已入列的审批卡立即隐藏。</p>
 */
export function markConfirmationTaken(replyId: string | undefined | null): void {
  if (!replyId) return
  const key = String(replyId)
  if (!takenReplyIds.value.has(key)) {
    const next = new Set(takenReplyIds.value)
    next.add(key)
    takenReplyIds.value = next
  }
  approvals.value = approvals.value.filter((item) => item.replyId !== key)
}

/**
 * 按单号决议一次审批。
 *
 * @param approvalId 审批单号
 * @param approved   true=批准 / false=拒绝
 * @param reason     原因（可省）
 * @returns 后端 data：{ approval, resumed }
 */
export async function resolveApproval(
  approvalId: string,
  approved: boolean,
  reason?: string,
): Promise<{ approval: any; resumed: boolean } | null> {
  const res: any = await agentApi.resolveApproval(approvalId, approved, reason)
  // unwrap:false 客户端返回 {code, data, msg}；决议成功后本地即时移除，
  // resolved 事件随后到达时幂等。
  const data = res?.data?.data ?? res?.data ?? res
  if (!data?.approval) throw new Error('审批响应缺少单据状态')
  const idx = approvals.value.findIndex((a) => a.approvalId === approvalId)
  revision += 1
  if (idx >= 0) {
    approvals.value.splice(idx, 1)
  }
  return data ?? null
}

/**
 * 审批聚合层的组件入口。
 *
 * <p>组件内 onUnmounted 时调用返回的 dispose 释放订阅引用。</p>
 */
export function useAgentApprovals(): {
  approvals: typeof approvals
  dispose: () => void
} {
  acquire()
  let disposed = false
  const dispose = (): void => {
    if (disposed) return
    disposed = true
    release()
  }
  return { approvals, dispose }
}
