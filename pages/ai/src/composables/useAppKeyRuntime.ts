/**
 * AppKey 运行时读数（进程内，不持久化）——前端实时计算。
 *
 * <p>后端只提供「从进程启动到现在」的累计量（并发 / Token / 费用）与按 provider 的 Token，
 * 页面上要显示的「实时余额 / 实时 Token / 当前并发」由这里算：</p>
 *
 * <ul>
 *   <li><b>并发</b>：直接用后端当前 active（本来就是瞬时量）；</li>
 *   <li><b>实时余额</b>：持久化余额 −（本进程累计费用 − 打开页面时的基线费用）；</li>
 *   <li><b>实时 Token</b>：持久化已用 Token +（本进程累计 Token − 基线 Token）。</li>
 * </ul>
 *
 * <p>基线在「打开页面 / 首次拿到运行时快照」时取，因此页面里看到的是「从打开到现在」的增量；
 * 刷新页面后以持久化台账值为准（用户定版口径：实时值允许不精确，刷新必须回到持久化）。</p>
 */

import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { appKeyApi } from '@/services/javaApi'

/** 运行时快照里的单个 appKey 读数 */
export interface AppKeyRuntimeKey {
  appKey: string
  active: number
  tokens: number
  cost: number
}

/** 运行时快照里的单个 provider 读数 */
export interface AppKeyRuntimeProvider {
  provider: string
  tokens: number
}

/** 后端 `/v2/app-keys/runtime` 的载荷 */
export interface AppKeyRuntimeSnapshot {
  keys: AppKeyRuntimeKey[]
  providers: AppKeyRuntimeProvider[]
  observedAt: number
}

/** 轮询间隔：读数在内存里，3s 足够「看着在动」，又不至于把接口打满 */
const POLL_MILLIS = 3_000
/** 单次请求上限：只读内存，慢于 5s 视为本次失败（保留上次读数） */
const REQUEST_TIMEOUT_MILLIS = 5_000

/** 单个 appKey 的基线：首次观测到的进程内累计值 */
interface Baseline {
  tokens: number
  cost: number
}

/**
 * @param enabled 是否轮询（非管理员页面可关掉）
 */
export function useAppKeyRuntime(enabled: () => boolean = () => true) {
  const snapshot = ref<AppKeyRuntimeSnapshot | null>(null)
  const error = ref<string | null>(null)
  const updatedAt = ref(0)

  /** appKey → 首次观测基线；只在第一次见到该 Key 时写入，之后不再变 */
  const baselines = new Map<string, Baseline>()
  /** appKey → 当前并发 */
  const activeByKey = ref<Record<string, number>>({})
  /** appKey → 从打开页面起的 Token 增量 */
  const tokenDeltaByKey = ref<Record<string, number>>({})
  /** appKey → 从打开页面起的费用增量（元） */
  const costDeltaByKey = ref<Record<string, number>>({})
  /** provider → 进程累计 Token */
  const providerTokens = ref<Record<string, number>>({})

  let timer: ReturnType<typeof setInterval> | null = null
  let inflight = false
  let disposed = false

  const accept = (data: AppKeyRuntimeSnapshot) => {
    const active: Record<string, number> = {}
    const tokenDelta: Record<string, number> = {}
    const costDelta: Record<string, number> = {}
    for (const item of data.keys || []) {
      if (!item?.appKey) continue
      const key = item.appKey
      // 首次见到该 Key：把当前累计值当基线，增量从 0 开始
      if (!baselines.has(key)) {
        baselines.set(key, { tokens: Number(item.tokens) || 0, cost: Number(item.cost) || 0 })
      }
      const base = baselines.get(key)!
      active[key] = Math.max(0, Number(item.active) || 0)
      tokenDelta[key] = Math.max(0, (Number(item.tokens) || 0) - base.tokens)
      costDelta[key] = Math.max(0, (Number(item.cost) || 0) - base.cost)
    }
    const provider: Record<string, number> = {}
    for (const item of data.providers || []) {
      if (item?.provider) provider[item.provider] = Math.max(0, Number(item.tokens) || 0)
    }
    activeByKey.value = active
    tokenDeltaByKey.value = tokenDelta
    costDeltaByKey.value = costDelta
    providerTokens.value = provider
    snapshot.value = data
    updatedAt.value = Number(data.observedAt) || Date.now()
    error.value = null
  }

  const refresh = async (): Promise<void> => {
    if (!enabled() || inflight) return
    inflight = true
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null
    try {
      const timeout = new Promise<never>((_, reject) => {
        timeoutHandle = setTimeout(() => reject(new Error('APPKEY_RUNTIME_TIMEOUT')), REQUEST_TIMEOUT_MILLIS)
      })
      const res: any = await Promise.race([appKeyApi.runtime(), timeout])
      if (disposed) return
      const data: AppKeyRuntimeSnapshot | null = res?.data ?? res ?? null
      if (data && Array.isArray(data.keys)) accept(data)
    } catch (e: any) {
      if (disposed) return
      // 失败不清空已有读数：保留上一帧，页面继续显示，只是不再前进
      error.value = e?.message === 'APPKEY_RUNTIME_TIMEOUT' ? '读取实时读数超时' : (e?.message || '读取实时读数失败')
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle)
      inflight = false
    }
  }

  const start = () => {
    if (timer) return
    void refresh()
    timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return
      void refresh()
    }, POLL_MILLIS)
  }
  const stop = () => {
    if (timer) clearInterval(timer)
    timer = null
  }

  onMounted(() => { if (enabled()) start() })
  onBeforeUnmount(() => {
    disposed = true
    stop()
  })

  /** 某个 Key 当前的并发数 */
  const activeOf = (appKey?: string | null): number =>
    appKey ? (activeByKey.value[appKey] ?? 0) : 0

  /**
   * 实时余额：持久化余额 − 本次页面会话内该 Key 的累计费用。
   *
   * <p>持久化余额本身是「调用结束后」才扣的账，未扣完的部分在这里按进程内费用先抵掉，
   * 让数字看起来在动。允许不精确（用户定版），刷新回到持久化值。</p>
   */
  const liveBalanceOf = (appKey: string | null | undefined, persistedBalance: number | null | undefined): number => {
    const base = Number(persistedBalance) || 0
    if (!appKey) return base
    return base - (costDeltaByKey.value[appKey] || 0)
  }

  /** 实时已用 Token：持久化已用 + 本次页面会话内的增量 */
  const liveTokensOf = (appKey: string | null | undefined, persistedTokens: number | null | undefined): number => {
    const base = Number(persistedTokens) || 0
    if (!appKey) return base
    return base + (tokenDeltaByKey.value[appKey] || 0)
  }

  /** 某个 provider 的进程累计 Token（直接来自后端） */
  const providerTokensOf = (provider?: string | null): number =>
    provider ? (providerTokens.value[provider] ?? 0) : 0

  /** 本次页面会话内该 Key 的费用增量（元），供表格在旁边显示 −x.xxxx */
  const costDeltaOf = (appKey?: string | null): number =>
    appKey ? (costDeltaByKey.value[appKey] || 0) : 0

  /** 本次页面会话内该 Key 的 Token 增量，供表格在旁边显示 +N */
  const tokenDeltaOf = (appKey?: string | null): number =>
    appKey ? (tokenDeltaByKey.value[appKey] || 0) : 0

  const hasData = computed(() => !!snapshot.value)

  return {
    snapshot,
    error,
    updatedAt,
    hasData,
    activeOf,
    costDeltaOf,
    tokenDeltaOf,
    liveBalanceOf,
    liveTokensOf,
    providerTokensOf,
    refresh,
  }
}
