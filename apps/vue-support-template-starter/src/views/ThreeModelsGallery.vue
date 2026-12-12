<script setup lang="ts">
/**
 * 2.5D 模型库展示页。
 *
 * <p>把 {@code @repo/ui/three-models} 里的两类模型摆成模型墙：流程节点模型（卡片 / 立柱 /
 * 圆球 / 棱形 / 六棱柱 / 叠板）与 SCADA 设备模型（泵 / 储罐 / 阀门 / 换热器 / 塔器 /
 * 风机 / 弯管 / 水面）。颜色实时取自 koi 令牌，切主题后重建。</p>
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import ReButton from '@repo/ui/re-button'
import ReSegmented from '@repo/ui/re-segmented'
import ReTag from '@repo/ui/re-tag'
import {
  buildModel,
  EQUIPMENT_MODEL_OPTIONS,
  ModelStage,
  NODE_MODEL_OPTIONS,
  type ModelKind,
} from '@repo/ui/three-models'

type Scope = 'node' | 'equipment' | 'all'

const scope = ref<Scope>('node')
const autoRotate = ref(false)
const canvas = ref<HTMLCanvasElement | null>(null)
let stage: ModelStage | null = null
let observer: MutationObserver | null = null

const SCOPES = [
  { label: '流程节点模型', value: 'node' },
  { label: '设备模型', value: 'equipment' },
  { label: '全部', value: 'all' },
]

/** 当前展示的清单（含每种模型的配色用途，让模型墙有区分度）。 */
const items = computed(() => {
  const nodeList = NODE_MODEL_OPTIONS.map((item) => ({ ...item, group: 'node' as const }))
  const equipmentList = EQUIPMENT_MODEL_OPTIONS.map((item) => ({ ...item, group: 'equipment' as const }))
  if (scope.value === 'node') return nodeList
  if (scope.value === 'equipment') return equipmentList
  return [...nodeList, ...equipmentList]
})

/** 每种模型一个色相，便于区分造型而不是只有一种蓝。 */
const TOKENS = ['--brand-500', '--status-success', '--status-warning', '--status-error', '--pulse-online', '--pulse-unknown']

function tokenColor(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback
  const root = document.documentElement
  const value = getComputedStyle(root).getPropertyValue(name).trim()
  return value || fallback
}

function rebuild(): void {
  if (!stage) return
  const list = items.value
  const isEquipment = (group: string) => group === 'equipment'

  // 栅格：节点模型宽、设备模型窄，分别给不同列距
  const columns = list.length > 6 ? 4 : 3
  const cellX = list.some((item) => item.group === 'node') ? 262 : 232
  const cellY = 176
  const rows = Math.ceil(list.length / columns)
  const originX = -((columns - 1) * cellX) / 2
  const originY = ((rows - 1) * cellY) / 2

  stage.clear()
  list.forEach((item, index) => {
    const column = index % columns
    const row = Math.floor(index / columns)
    // 节点模型统一品牌色，设备模型按令牌分色，造型与语义都能读出来
    const color = item.group === 'node'
      ? tokenColor('--brand-500', '#4f7cff')
      : tokenColor(TOKENS[index % TOKENS.length], '#4f7cff')
    const built = buildModel(item.value as ModelKind, {
      color,
      // 结构件（底座 / 法兰 / 环）跟主题边框色：暗色下自然压深，模型不会在深底上发白
      structure: tokenColor('--border-default', '#d7dce5'),
      // 暗色下提亮模型，避免深底发黑
      dark: typeof document !== 'undefined' && document.documentElement.classList.contains('dark'),
      scale: isEquipment(item.group) ? 2.2 : 1,
      width: 200,
      height: isEquipment(item.group) ? 64 : 110,
    })
    stage?.add(built, {
      x: originX + column * cellX,
      y: originY - row * cellY,
      pitch: 0.18,
      tilt: -0.3,
      // 设备模型自带可转部件（泵联轴器 / 风机叶轮），节点模型没有
      spin: isEquipment(item.group),
    })
  })

  const reduceMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  stage.setAnimating(!reduceMotion && list.some((item) => item.group === 'equipment'))

  stage.setRadius(Math.max(680, rows * 290))
  stage.setAutoRotate(autoRotate.value)
  stage.start()
  stage.refresh()
}

function buildStage(): void {
  if (!canvas.value || stage) return
  stage = new ModelStage({
    canvas: canvas.value,
    autoRotate: autoRotate.value,
  })
  rebuild()
}

onMounted(() => {
  buildStage()
  // 主题切换会改 koi 变量，颜色必须重建（不重建会留着旧主题的色）
  observer = new MutationObserver(() => rebuild())
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] })
})

watch([scope, autoRotate], () => {
  if (scope.value) rebuild()
})

onBeforeUnmount(() => {
  observer?.disconnect()
  stage?.dispose()
  stage = null
})
</script>

<template>
  <main class="models-page">
    <header class="models-page__head">
      <div>
        <span class="models-page__eyebrow">three.js · 2.5D</span>
        <h1>2.5D 模型库</h1>
        <p>
          一套可复用的 three.js 模型：流程节点模型给 2.5D 流程图内核用，设备模型给组态 / SCADA 场景用。
          颜色实时取自 koi 令牌，明暗主题自动跟随。
        </p>
      </div>
      <div class="models-page__actions">
        <ReTag type="primary">{{ items.length }} 个模型</ReTag>
        <ReButton layout="el" :type="autoRotate ? 'primary' : 'default'" @click="autoRotate = !autoRotate">
          {{ autoRotate ? '停止自转' : '缓慢自转' }}
        </ReButton>
      </div>
    </header>

    <section class="models-page__toolbar">
      <ReSegmented v-model="scope" :options="SCOPES" aria-label="模型分组" />
      <span class="models-page__hint">
        节点模型绑定流程节点的 <code>type</code> / <code>data.model</code>；设备模型按 <code>kind</code> 直接取用。
      </span>
    </section>

    <section class="models-page__stage">
      <canvas ref="canvas" class="models-page__canvas" />
    </section>

    <section class="models-page__grid" aria-label="模型清单">
      <article v-for="item in items" :key="item.value" class="models-page__card">
        <h2>{{ item.label }}</h2>
        <code>{{ item.value }}</code>
        <p>{{ item.hint }}</p>
        <ReTag size="small" :type="item.group === 'node' ? 'primary' : 'info'">
          {{ item.group === 'node' ? '节点模型' : '设备模型' }}
        </ReTag>
      </article>
    </section>
  </main>
</template>

<style scoped>
.models-page {
  max-width: 1400px;
  margin: auto;
  padding: 24px;
  color: var(--text-primary);
}
.models-page__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 16px;
}
.models-page__eyebrow {
  color: var(--brand-500);
  font-size: 12px;
  letter-spacing: 0.4px;
}
.models-page h1 {
  font-size: 26px;
  margin: 6px 0 8px;
}
.models-page p {
  margin: 0;
  max-width: 780px;
  font-size: 13px;
  line-height: 1.8;
  color: var(--text-secondary);
}
.models-page__actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: none;
}
.models-page__toolbar {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-bottom: 14px;
}
.models-page__hint {
  font-size: 12px;
  color: var(--text-tertiary);
}
.models-page__hint code {
  color: var(--text-secondary);
}
.models-page__stage {
  position: relative;
  height: 560px;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  overflow: hidden;
}
.models-page__canvas {
  display: block;
  width: 100%;
  height: 100%;
}
.models-page__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 12px;
  margin-top: 16px;
}
.models-page__card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  padding: 14px;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
}
.models-page__card h2 {
  font-size: 14px;
  margin: 0;
}
.models-page__card code {
  font-size: 11px;
  color: var(--brand-600);
}
.models-page__card p {
  font-size: 12px;
  line-height: 1.7;
  color: var(--text-tertiary);
}
@media (max-width: 900px) {
  .models-page {
    padding: 16px;
  }
  .models-page__head {
    flex-direction: column;
  }
  .models-page__stage {
    height: 420px;
  }
}
</style>
