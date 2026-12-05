<template>
  <section class="mp-graph" aria-label="模型与提供商关系图">
    <header class="mp-graph__head">
      <div class="mp-graph__title">
        <h2>模型 · 提供商关系图</h2>
        <p>
          二部图按层展开（提供商 ↔ 模型），最多 {{ MAX_DEPTH }} 层；同心环布局用节点大小与分组色模拟 2.5D 层次。
          当前 {{ nodes.length }} 个节点 / {{ edges.length }} 条关系。
        </p>
      </div>
      <div class="mp-graph__actions">
        <label class="mp-graph__field">
          <span>展开层数</span>
          <el-select v-model="depth" size="small" class="mp-graph__depth" aria-label="关系图展开层数">
            <el-option v-for="d in depthOptions" :key="d" :label="`${d} 层`" :value="d" />
          </el-select>
        </label>
        <ReButton v-if="focus" link type="primary" size="small" @click="focus = ''">取消聚焦</ReButton>
        <span v-else class="mp-graph__hint">点击节点可聚焦，聚焦后按层数限制半径</span>
      </div>
    </header>
    <div v-if="!models.length" class="mp-graph__empty">当前筛选没有可展示的模型</div>
    <div v-else class="mp-graph__canvas" :class="{ 'is-focus': !!focus }">
      <ReRelationGraph
        :nodes="visibleNodes"
        :edges="visibleEdges"
        layout="concentric"
        @node-click="onNodeClick"
      />
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import ReRelationGraph from '@repo/ui/re-relation-graph'
import type { RelationEdge, RelationNode } from '@repo/ui/re-relation-graph'

/** 与 ModelPricingPage 的 ModelCard 保持同构（只取画图需要的字段） */
interface GraphProviderQuote {
  provider?: string | null
  input?: number | null
  output?: number | null
  cacheHit?: number | null
  cacheWrite?: number | null
  perRequestPrice?: number | null
}

interface GraphModelCard {
  model: string
  band?: string | null
  providers: GraphProviderQuote[]
}

const props = defineProps<{
  models: GraphModelCard[]
}>()

const MAX_DEPTH = 6
const depthOptions = [2, 3, 4, 5, 6]
const depth = ref(2)
const focus = ref('')

const PROVIDER_PREFIX = 'p:'
const MODEL_PREFIX = 'm:'

const providerId = (name: string) => `${PROVIDER_PREFIX}${name}`
const modelId = (name: string) => `${MODEL_PREFIX}${name}`

/** 一条报价的单价格（优先输出价，其次输入价，最后按次价） */
const priceOf = (q: GraphProviderQuote): number | null => {
  if (typeof q.output === 'number' && q.output > 0) {
    return q.output
  }
  if (typeof q.input === 'number' && q.input > 0) {
    return q.input
  }
  return typeof q.perRequestPrice === 'number' && q.perRequestPrice > 0 ? q.perRequestPrice : null
}

const priceText = (q: GraphProviderQuote): string => {
  const price = priceOf(q)
  if (price == null) {
    return '未报价'
  }
  return `$${price}`
}

/** 全部节点：提供商（group=provider）+ 模型（group=价格档） */
const nodes = computed<RelationNode[]>(() => {
  const providerCount = new Map<string, number>()
  const result: RelationNode[] = []
  for (const model of props.models) {
    result.push({
      id: modelId(model.model),
      label: model.model,
      group: model.band || 'model',
      size: Math.min(52, 30 + model.providers.length * 4),
      type: 'circle',
    })
    for (const quote of model.providers) {
      const name = quote.provider || '未标注'
      providerCount.set(name, (providerCount.get(name) || 0) + 1)
    }
  }
  for (const [name, count] of providerCount) {
    result.push({
      id: providerId(name),
      label: name,
      group: 'provider',
      size: 62,
      badge: String(count),
      type: 'circle',
    })
  }
  return result
})

/** 全部边：提供商 → 模型，标签为该报价的单价 */
const edges = computed<RelationEdge[]>(() => {
  const result: RelationEdge[] = []
  for (const model of props.models) {
    for (const quote of model.providers) {
      const name = quote.provider || '未标注'
      result.push({
        id: `${providerId(name)}->${modelId(model.model)}`,
        source: providerId(name),
        target: modelId(model.model),
        label: priceText(quote),
        width: 1,
        arrow: false,
      })
    }
  }
  return result
})

/** 邻接表：用于按层裁半径 */
const adjacency = computed(() => {
  const map = new Map<string, Set<string>>()
  const link = (a: string, b: string) => {
    if (!map.has(a)) {
      map.set(a, new Set())
    }
    map.get(a)!.add(b)
  }
  for (const edge of edges.value) {
    link(String(edge.source), String(edge.target))
    link(String(edge.target), String(edge.source))
  }
  return map
})

/** 从 focus 出发做 BFS，返回深度 ≤ depth 的节点集合；focus 为空时不裁剪 */
const allowed = computed<Set<string> | null>(() => {
  if (!focus.value) {
    return null
  }
  const visited = new Set<string>([focus.value])
  let frontier = [focus.value]
  for (let level = 0; level < depth.value && frontier.length; level++) {
    const next: string[] = []
    for (const id of frontier) {
      for (const neighbor of adjacency.value.get(id) || []) {
        if (!visited.has(neighbor)) {
          visited.add(neighbor)
          next.push(neighbor)
        }
      }
    }
    frontier = next
  }
  return visited
})

const visibleNodes = computed(() => (allowed.value ? nodes.value.filter((n) => allowed.value!.has(String(n.id))) : nodes.value))
const visibleEdges = computed(() =>
  allowed.value
    ? edges.value.filter((e) => allowed.value!.has(String(e.source)) && allowed.value!.has(String(e.target)))
    : edges.value,
)

const onNodeClick = (payload: { id?: string | number } | string | number) => {
  const id = typeof payload === 'object' && payload !== null ? payload.id : payload
  if (id == null) {
    return
  }
  focus.value = String(id) === focus.value ? '' : String(id)
}
</script>

<style scoped>
.mp-graph {
  margin: 16px 0 8px;
  border: 1px solid var(--border-base, #e5e7eb);
  border-radius: 10px;
  background: var(--bg-base, #fff);
  overflow: hidden;
}

.mp-graph__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 16px;
  border-bottom: 1px solid var(--border-light, #f0f1f3);
}

.mp-graph__title h2 {
  margin: 0 0 4px;
  font-size: 15px;
  font-weight: 600;
}

.mp-graph__title p {
  margin: 0;
  font-size: 12px;
  color: var(--text-secondary, #6b7280);
  line-height: 1.6;
}

.mp-graph__actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.mp-graph__field {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-secondary, #6b7280);
}

.mp-graph__depth {
  width: 92px;
}

.mp-graph__hint {
  font-size: 12px;
  color: var(--text-tertiary, #9ca3af);
}

.mp-graph__canvas {
  height: 460px;
  background:
    radial-gradient(circle at 50% 45%, rgba(99, 102, 241, 0.08), transparent 60%),
    var(--bg-base, #fff);
}

.mp-graph__empty {
  padding: 28px 16px;
  text-align: center;
  font-size: 13px;
  color: var(--text-secondary, #6b7280);
}
</style>
