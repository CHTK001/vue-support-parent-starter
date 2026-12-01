/**
 * 供应商并发运行状态（进程内计数）。
 *
 * <p>数据来自账号模块 {@code GET /api/providers/concurrency}：active 为本 JVM 正在执行的
 * 调用数，waiting 为在客户端边界排队等待名额的调用数，limit 为当前生效上限
 * （0 表示不限）。刷新失败时保留上次成功数据并标记过期，不用 0 覆盖真实读数。</p>
 */

import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { modelApi } from '@/services/modules/model.api'

/** 后端返回的一条供应商运行状态（scope=process 表示只覆盖当前进程）。 */
export interface ProviderConcurrencyStatus {
  providerId: string
  active: number
  limit: number
  waiting: number
  unlimited: boolean
  observedAt: number
  scope: string
}

/** 轮询间隔：状态是进程内计数，15s 足够看出忙碌与排队变化。 */
const POLL_MILLIS = 15_000
/** 单次请求上限：接口只读内存，慢于 6s 视为本次刷新失败。 */
const REQUEST_TIMEOUT_MILLIS = 6_000

/**
 * @param enabled 是否轮询（仅管理员有权限；非管理员不发起请求）
 */
export function useProviderConcurrency(enabled: () => boolean) {
  const byProvider = ref<Record<string, ProviderConcurrencyStatus>>({})
  const loading = ref(false)
  const error = ref<string | null>(null)
  const updatedAt = ref<number>(0)
  const failedAt = ref<number>(0)

  let timer: ReturnType<typeof setInterval> | null = null
  let inflight: Promise<void> | null = null
  let disposed = false
  /** 每次刷新递增：晚到的旧响应不得覆盖新状态。 */
  let generation = 0

  const hasData = computed(() => Object.keys(byProvider.value).length > 0)
  const stale = computed(() => hasData.value && failedAt.value > updatedAt.value)

  const accept = (list: ProviderConcurrencyStatus[]) => {
    const next: Record<string, ProviderConcurrencyStatus> = {}
    for (const item of list) {
      if (!item?.providerId) continue
      next[item.providerId] = {
        ...item,
        active: Math.max(0, Number(item.active) || 0),
        waiting: Math.max(0, Number(item.waiting) || 0),
        limit: Math.max(0, Number(item.limit) || 0),
        unlimited: item.unlimited === true || !(Number(item.limit) > 0),
      }
    }
    byProvider.value = next
    updatedAt.value = Date.now()
    error.value = null
  }

  const refresh = (): Promise<void> => {
    if (!enabled()) return Promise.resolve()
    if (inflight) return inflight
    const current = ++generation
    if (!hasData.value) loading.value = true
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null
    const timeout = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => reject(new Error('CONCURRENCY_TIMEOUT')), REQUEST_TIMEOUT_MILLIS)
    })
    inflight = Promise.race([modelApi.providerConcurrency(), timeout])
      .then((list) => {
        if (disposed || current !== generation) return
        accept(Array.isArray(list) ? list : [])
      })
      .catch((failure: any) => {
        if (disposed || current !== generation) return
        failedAt.value = Date.now()
        error.value = failure?.message === 'CONCURRENCY_TIMEOUT'
          ? '读取并发状态超时'
          : (failure?.message || '读取并发状态失败')
      })
      .finally(() => {
        if (timeoutHandle) clearTimeout(timeoutHandle)
        inflight = null
        loading.value = false
      })
    return inflight
  }

  /** 取得权限后启动轮询：权限是异步补齐的，不能在 setup 时一次性判定。 */
  let started = false
  const activate = () => {
    if (started || !enabled()) return
    started = true
    void refresh()
    timer = setInterval(() => {
      // 页面隐藏时不轮询；恢复可见后最多等一个周期，不额外补发请求
      if (typeof document !== 'undefined' && document.hidden) return
      void refresh()
    }, POLL_MILLIS)
  }
  const deactivate = () => {
    started = false
    if (timer) clearInterval(timer)
    timer = null
  }

  onMounted(activate)
  // 登录角色可能在本组件挂载后才写入；权限变为可用时补启动，撤销时立即停止。
  watch(() => enabled(), (allowed) => { if (allowed) activate(); else deactivate() })

  onBeforeUnmount(() => {
    disposed = true
    deactivate()
  })

  const statusOf = (providerId?: string | null): ProviderConcurrencyStatus | null =>
    providerId ? byProvider.value[providerId] ?? null : null

  return { byProvider, statusOf, loading, error, stale, updatedAt, hasData, refresh }
}
