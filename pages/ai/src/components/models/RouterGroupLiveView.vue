<template>
  <section class="rglive">
    <header class="rglive-head">
      <div><strong>实时路由</strong><p>{{ strategyHint }}</p></div>
      <span class="rglive-status">{{ members.length }} 个成员 · {{ liveOn ? '实时' : '待命' }}</span>
    </header>
    <p v-if="!members.length" class="rglive-empty">还没有成员。先在下方添加模型，这里会显示实时路由。</p>
    <ReRouterTopology v-else :data="topologyData" :motion="{ enabled: true, duration: 7 }" :height="`${Math.max(280, Math.max(inbound.length, members.length) * 70 + 70)}px`">
      <template #node-icon="{ node }">
        <ProviderLogo :pid="brandFor(node)" :name="node.label" size="sm" />
      </template>
    </ReRouterTopology>
  </section>
</template>

<script setup lang="ts">
/** 路由接口负责决策；页面只把快照交给共享 topology 组件。 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { ReRouterTopology, type TopologyNode } from '@repo/ui/re-chart'
import { adminApi } from '@/framework/context'
import { resolveProviderBrand } from './model.utils'
import ProviderLogo from './ProviderLogo.vue'
import { buildRouterTopology, type RouterGraphMember, type RouterGraphInbound } from './routerTopology'

const props = withDefaults(defineProps<{ providerId: string; providerName?: string }>(), { providerName: '' })
const setting = ref<Record<string, any>>({ strategy: 'smart' })
const members = ref<RouterGraphMember[]>([])
const inbound = ref<RouterGraphInbound[]>([])
const activeLabel = ref<string | null>(null)
const activeFailed = ref(false)
const activeCost = ref(0)
const activeAt = ref(0)
const nowTick = ref(Date.now())
const liveOn = computed(() => !!activeLabel.value)
const STRATEGIES: Record<string, [string, string]> = {
  smart: ['智能', '按价格、延迟、成功率分配请求。'],
  order: ['按顺序', '按成员顺序调用，失败后切换。'],
  until_exhausted: ['用完再换', '当前成员限流或报错后再切换。'],
  round_robin: ['轮流', '依次轮流调用成员。'],
  least_used: ['最少使用', '优先派给累计调用较少的成员。'],
  expire_first: ['到期前用完', '优先使用即将到期的额度。'],
  free_first: ['免费优先', '优先使用免费成员。'],
  speed_first: ['速度优先', '优先使用首字延迟较低的成员。'],
  cheapest_first: ['最便宜优先', '优先使用费用较低的成员。'],
  free_quota_first: ['免费额度优先', '免费额度按到期顺序使用。'],
  weighted: ['按权重', '按配置的权重分配请求。'],
  manual: ['手动', '调用手动选中的成员。'],
}
const strategy = computed(() => STRATEGIES[setting.value.strategy] || STRATEGIES.smart)
const strategyHint = computed(() => strategy.value[1])
const stateText = computed(() => activeFailed.value ? '失败，已切换' : nowTick.value - activeAt.value < 3000
  ? '回答中…' : activeCost.value > 0 ? `命中 · ${(activeCost.value / 1000).toFixed(1)}s` : '命中')
const topologyData = computed(() => buildRouterTopology({
  id: props.providerId, name: props.providerName, strategy: strategy.value[0], members: members.value,
  activeLabel: activeLabel.value, failed: activeFailed.value, activeText: stateText.value,
  inbound: inbound.value,
}))
function brandFor(node: TopologyNode) {
  if (node.kind === 'gateway') return resolveProviderBrand({ platform: 'router-group' })
  const member = members.value.find((m) => node.id === `provider:${m.provider_id}` || node.id.startsWith(`provider:${m.provider_id}:`))
  return resolveProviderBrand({ platform: member?.platform, provider_id: member?.provider_id, name: node.label })
}
let disposed = false
const pendingSnapshots = new Set<string>()
async function loadConfig() {
  const id = props.providerId
  if (!id) return
  try {
    const res: any = await adminApi.get(`/api/providers/${encodeURIComponent(id)}/router-group`)
    if (disposed || id !== props.providerId) return
    const data = res?.data ?? res
    if (data?.setting) setting.value = data.setting
    if (Array.isArray(data?.members)) members.value = data.members
  } catch { /* 保留上一次配置快照。 */ }
}
async function pollLive() {
  const id = props.providerId
  if (!id) return
  nowTick.value = Date.now()
  if (nowTick.value - activeAt.value >= 15000) activeLabel.value = null
  if (pendingSnapshots.has(id)) return
  pendingSnapshots.add(id)
  try {
    // 同一个快照同时提供入口、组配置、成员与决策，保留后端给出的多个入口。
    const res: any = await adminApi.get(`/api/providers/${encodeURIComponent(id)}/router-group/topology`, { params: { window_hours: 1, key_limit: 8 } })
    if (disposed || id !== props.providerId) return
    const data = res?.data ?? res
    if (Array.isArray(data?.upstreams)) members.value = data.upstreams
    if (data?.group?.strategy) setting.value = { ...setting.value, strategy: data.group.strategy }
    inbound.value = (Array.isArray(data?.inbound?.keys) ? data.inbound.keys : []).map((key: any) => ({
      id: String(key.app_key), name: key.name || `${String(key.app_key).slice(0, 8)}…`,
      detail: `${Number(key.calls || 0)} 次 · ${Number(key.tokens || 0).toLocaleString()} token`,
      active: Number(key.last_at || 0) > 0 && nowTick.value - Number(key.last_at) < 15000,
    }))
    const list: any[] = Array.isArray(data?.decisions) ? data.decisions : []
    const fresh = list.find((d) => nowTick.value - Number(d.at || 0) < 15000)
    activeLabel.value = fresh?.member_label ?? null
    activeFailed.value = fresh?.success === false
    activeCost.value = Number(fresh?.cost_ms || 0)
    activeAt.value = Number(fresh?.at || 0)
  } catch { /* 无新决策时不制造流量。 */ }
  finally { pendingSnapshots.delete(id) }
}
let pollTimer: ReturnType<typeof setInterval> | undefined
let configTimer: ReturnType<typeof setInterval> | undefined
watch(() => props.providerId, () => {
  activeLabel.value = null
  activeAt.value = 0
  members.value = []
  inbound.value = []
  void loadConfig()
  void pollLive()
})
onMounted(() => {
  void loadConfig()
  void pollLive()
  pollTimer = setInterval(() => { if (!document.hidden) void pollLive() }, 2000)
  configTimer = setInterval(() => { if (!document.hidden) void loadConfig() }, 8000)
})
onUnmounted(() => {
  disposed = true
  clearInterval(pollTimer)
  clearInterval(configTimer)
})
</script>

<style scoped>
.rglive { margin-bottom: 18px; min-width: 0; }
.rglive-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 8px; }
.rglive-head strong { font-size: 14px; color: var(--text-primary); }
.rglive-head p, .rglive-status, .rglive-empty { font-size: 12px; line-height: 1.6; color: var(--text-secondary); }
.rglive-head p { margin: 4px 0 0; }
.rglive-status { flex-shrink: 0; }
</style>
