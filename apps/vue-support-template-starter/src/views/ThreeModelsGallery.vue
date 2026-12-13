<script setup lang="ts">
/**
 * 2.5D 模型库调试台。
 *
 * <p>模型墙只回答「长什么样」；这里同时回答「能不能选、能不能驱动、怎么调」：
 * 搜索定位、点击卡片画布居中高亮、参数滑杆直接驱动模型、复制调用代码。</p>
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import ReButton from '@repo/ui/re-button'
import ReInput from '@repo/ui/re-input'
import ReSegmented from '@repo/ui/re-segmented'
import ReTag from '@repo/ui/re-tag'
import {
  buildModel,
  EQUIPMENT_MODEL_OPTIONS,
  ModelStage,
  NODE_MODEL_OPTIONS,
  type BuiltModel,
  type ModelKind,
} from '@repo/ui/three-models'

type Scope = 'node' | 'equipment' | 'all'

const scope = ref<Scope>('equipment')
const autoRotate = ref(false)
const keyword = ref('')
const selectedKind = ref<ModelKind>('pump')
const level = ref(68)
const opening = ref(64)
const speed = ref(72)
const copied = ref('')
const unsupported = ref('')
const canvas = ref<HTMLCanvasElement | null>(null)
const stageWrap = ref<HTMLElement | null>(null)
let stage: ModelStage | null = null
let observer: MutationObserver | null = null
let themeTimer: ReturnType<typeof setTimeout> | undefined
const builtByKind = new Map<ModelKind, BuiltModel>()
const positions = new Map<ModelKind, { x: number; y: number }>()

const SCOPES = [
  { label: '流程节点模型', value: 'node' },
  { label: '设备模型', value: 'equipment' },
  { label: '全部', value: 'all' },
]

const allItems = computed(() => {
  const nodeList = NODE_MODEL_OPTIONS.map((item) => ({ ...item, group: 'node' as const, ports: [] as string[], params: [] as string[] }))
  const equipmentList = EQUIPMENT_MODEL_OPTIONS.map((item) => ({ ...item, group: 'equipment' as const }))
  if (scope.value === 'node') return nodeList
  if (scope.value === 'equipment') return equipmentList
  return [...nodeList, ...equipmentList]
})

const items = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  // 搜索跨分组：节点组下搜「泵」应命中设备泵，不要因为当前分组就报 0 卡
  const pool = kw
    ? [
        ...NODE_MODEL_OPTIONS.map((item) => ({ ...item, group: 'node' as const, ports: [] as string[], params: [] as string[] })),
        ...EQUIPMENT_MODEL_OPTIONS.map((item) => ({ ...item, group: 'equipment' as const })),
      ]
    : allItems.value
  if (!kw) return pool
  return pool.filter(
    (item) =>
      item.label.toLowerCase().includes(kw) ||
      item.value.toLowerCase().includes(kw) ||
      item.hint.toLowerCase().includes(kw),
  )
})

const TOKENS = ['--brand-500', '--status-success', '--status-warning', '--status-error', '--pulse-online', '--pulse-unknown']
const FALLBACKS = ['#4f7cff', '#22c55e', '#f59e0b', '#e5484d', '#22c55e', '#8b95a5']

/** 当前选中模型登记的参数（无关滑杆据此置灰禁用，不留「能拖但不生效」的假象）。 */
const selectedParams = computed<string[]>(() => {
  const found = EQUIPMENT_MODEL_OPTIONS.find((item) => item.value === selectedKind.value)
  return found ? [...found.params] : []
})

function tokenColor(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
}

function snippetFor(kind: ModelKind): string {
  const isEquipment = EQUIPMENT_MODEL_OPTIONS.some((item) => item.value === kind)
  const fn = isEquipment ? 'buildEquipmentModel' : 'buildNodeModel'
  return `import { ${fn}, ModelStage } from '@repo/ui/three-models'\n\nconst stage = new ModelStage({ canvas, showGrid: true })\nconst model = ${fn}('${kind}', { color: '#4f7cff', scale: 2 })\nmodel.setStatus('running') // 运行状态着色\nstage.add(model, { x: 0, y: 0, pickId: '${kind}' })`
}

async function copySnippet(kind: ModelKind): Promise<void> {
  const text = snippetFor(kind)
  try {
    await navigator.clipboard.writeText(text)
    copied.value = kind
    setTimeout(() => { if (copied.value === kind) copied.value = '' }, 1800)
  } catch {
    copied.value = ''
  }
}

function applyParams(kind: ModelKind): void {
  const model = builtByKind.get(kind)
  if (!model) return
  if (model.params.includes('level')) model.setLevel(level.value / 100)
  if (model.params.includes('opening')) model.setOpening(opening.value)
  if (model.params.includes('speed')) model.setSpeed(speed.value / 100)
}

function rebuild(): void {
  if (!stage) return
  const list = items.value
  stage.clear()
  builtByKind.clear()
  positions.clear()

  const columns = list.length > 6 ? 4 : 3
  const cellX = list.some((item) => item.group === 'node') ? 262 : 236
  const cellY = 182
  const rows = Math.max(1, Math.ceil(list.length / columns))
  const originX = -((columns - 1) * cellX) / 2
  const originY = ((rows - 1) * cellY) / 2

  list.forEach((item, index) => {
    const column = index % columns
    const row = Math.floor(index / columns)
    const x = originX + column * cellX
    const y = originY - row * cellY
    const color = item.group === 'node'
      ? tokenColor('--brand-500', FALLBACKS[0])
      : tokenColor(TOKENS[index % TOKENS.length], FALLBACKS[index % FALLBACKS.length])
    const built = buildModel(item.value as ModelKind, {
      color,
      structure: tokenColor('--border-default', '#d7dce5'),
      dark: typeof document !== 'undefined' && document.documentElement.classList.contains('dark'),
      scale: item.group === 'equipment' ? 2.15 : 1,
      width: 200,
      height: item.group === 'equipment' ? 64 : 110,
    })
    built.setStatus('running')
    builtByKind.set(item.value as ModelKind, built)
    positions.set(item.value as ModelKind, { x, y })
    stage?.add(built, {
      x,
      y,
      pitch: 0.18,
      tilt: -0.3,
      scale: 1,
      spin: item.group === 'equipment',
      pickId: item.value,
    })
  })

  // 选中模型参数回填
  applyParams(selectedKind.value)
  stage.setSelectedPick(selectedKind.value)
  stage.fitBounds()
  const reduceMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  stage.setAnimating(!reduceMotion && list.some((item) => item.group === 'equipment'))
  stage.setAutoRotate(autoRotate.value)
  stage.start()
  stage.refresh()
}

function selectKind(kind: ModelKind): void {
  selectedKind.value = kind
  stage?.setSelectedPick(kind)
  applyParams(kind)
}

function fitView(): void {
  stage?.fitBounds()
}

function exportPng(): void {
  if (!canvas.value) return
  stage?.refresh()
  const url = canvas.value.toDataURL('image/png')
  const a = document.createElement('a')
  a.href = url
  a.download = `three-models-${selectedKind.value}.png`
  a.click()
}

/** 主题切换：按建模时的清单索引取对应语义令牌，只增量换色不重建。 */
function retheme(): void {
  if (!stage) return
  const darkNow = typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  const structure = tokenColor('--border-default', '#d7dce5')
  items.value.forEach((item, index) => {
    const model = builtByKind.get(item.value as ModelKind)
    if (!model) return
    const color = item.group === 'node'
      ? tokenColor('--brand-500', FALLBACKS[0])
      : tokenColor(TOKENS[index % TOKENS.length], FALLBACKS[index % FALLBACKS.length])
    model.setTheme({ color, structure, dark: darkNow })
  })
  stage.refresh()
}

function buildStage(): void {
  if (!canvas.value || stage) return
  stage = new ModelStage({
    canvas: canvas.value,
    autoRotate: autoRotate.value,
    showGrid: true,
    showShadow: true,
    cameraControls: true,
    onPick: (id) => { if (id) selectKind(id as ModelKind) },
    onUnsupported: (reason) => { unsupported.value = reason },
  })
  rebuild()
}

onMounted(() => {
  buildStage()
  observer = new MutationObserver(() => {
    if (themeTimer) clearTimeout(themeTimer)
    themeTimer = setTimeout(retheme, 120)
  })
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] })
})

watch([scope, keyword], () => {
  if (scope.value) rebuild()
})
watch(autoRotate, () => {
  stage?.setAutoRotate(autoRotate.value)
  if (autoRotate.value) stage?.start()
})
watch([level, opening, speed], () => applyParams(selectedKind.value))

onBeforeUnmount(() => {
  if (themeTimer) clearTimeout(themeTimer)
  observer?.disconnect()
  stage?.dispose()
  stage = null
  builtByKind.clear()
  positions.clear()
})
</script>

<template>
  <main class="models-page">
    <header class="models-page__head">
      <div>
        <span class="models-page__eyebrow">three.js · 2.5D</span>
        <h1>2.5D 模型库调试台</h1>
        <p>不只是模型墙：搜索定位、点选高亮、参数滑杆直接驱动模型，并可复制调用代码。</p>
      </div>
      <div class="models-page__actions">
        <ReTag type="primary">{{ items.length }} 个模型</ReTag>
        <ReButton layout="el" :type="autoRotate ? 'primary' : 'default'" @click="autoRotate = !autoRotate">
          {{ autoRotate ? '停止自转' : '缓慢自转' }}
        </ReButton>
        <ReButton layout="el" @click="fitView">适应画布</ReButton>
        <ReButton layout="el" @click="exportPng">导出 PNG</ReButton>
      </div>
    </header>

    <section class="models-page__toolbar">
      <ReSegmented v-model="scope" :options="SCOPES" aria-label="模型分组" />
      <ReInput v-model="keyword" placeholder="搜索名称 / kind / 说明" aria-label="搜索模型" />
      <span class="models-page__hint">点击画布或下方卡片选中模型；滑杆实时驱动已选模型的参数。</span>
    </section>

    <section class="models-page__layout">
      <div ref="stageWrap" class="models-page__stage">
        <canvas ref="canvas" class="models-page__canvas" aria-label="模型画布（点击选中）" />
        <div v-if="unsupported" class="models-page__unsupported" role="alert">
          <strong>3D 画布不可用</strong>
          <span>{{ unsupported }}。下方卡片清单仍可读，请在支持 WebGL 的浏览器中打开调试台。</span>
        </div>
      </div>

      <aside class="models-page__panel" aria-label="模型参数">
        <h2>当前模型 <code>{{ selectedKind }}</code></h2>
        <label class="models-page__slider" :class="{ 'is-off': !selectedParams.includes('level') }">液位 <span>{{ level }}%</span>
          <input v-model.number="level" type="range" min="0" max="100" aria-label="液位百分比" :disabled="!selectedParams.includes('level')" />
          <em v-if="!selectedParams.includes('level')">该模型不响应液位</em>
        </label>
        <label class="models-page__slider" :class="{ 'is-off': !selectedParams.includes('opening') }">开度 <span>{{ opening }}%</span>
          <input v-model.number="opening" type="range" min="0" max="100" aria-label="阀门开度百分比" :disabled="!selectedParams.includes('opening')" />
          <em v-if="!selectedParams.includes('opening')">该模型不响应开度</em>
        </label>
        <label class="models-page__slider" :class="{ 'is-off': !selectedParams.includes('speed') }">转速 <span>{{ speed }}%</span>
          <input v-model.number="speed" type="range" min="0" max="100" aria-label="转速百分比" :disabled="!selectedParams.includes('speed')" />
          <em v-if="!selectedParams.includes('speed')">该模型不响应转速</em>
        </label>
        <p class="models-page__note">只有登记了对应参数的模型才响应（储罐→液位、阀门→开度、泵/风机→转速）；无关滑杆已置灰禁用。</p>
        <ReButton layout="el" type="primary" @click="copySnippet(selectedKind)">
          {{ copied === selectedKind ? '已复制' : '复制调用代码' }}
        </ReButton>
        <pre class="models-page__code">{{ snippetFor(selectedKind) }}</pre>
      </aside>
    </section>

    <section class="models-page__grid" aria-label="模型清单">
      <article
        v-for="item in items"
        :key="item.value"
        class="models-page__card"
        :class="{ 'is-active': selectedKind === item.value }"
      >
        <h2>{{ item.label }}</h2>
        <code>{{ item.value }}</code>
        <p>{{ item.hint }}</p>
        <div class="models-page__meta">
          <ReTag size="small" :type="item.group === 'node' ? 'primary' : 'info'">
            {{ item.group === 'node' ? '节点模型' : '设备模型' }}
          </ReTag>
          <span v-if="item.ports?.length">接管：{{ item.ports.join('、') }}</span>
          <span v-if="item.params?.length">参数：{{ item.params.join('、') }}</span>
        </div>
        <ReButton layout="el" size="small" @click="selectKind(item.value as ModelKind)">选中</ReButton>
      </article>
    </section>
    <p v-if="!items.length" class="models-page__empty">没有匹配的模型，换个关键词试试。</p>
  </main>
</template>

<style scoped>
.models-page { max-width: 1400px; margin: auto; padding: 24px; color: var(--text-primary); }
.models-page__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 16px; }
.models-page__eyebrow { color: var(--brand-500); font-size: 12px; letter-spacing: 0.4px; }
.models-page h1 { font-size: 26px; margin: 6px 0 8px; }
.models-page p { margin: 0; max-width: 780px; font-size: 13px; line-height: 1.8; color: var(--text-secondary); }
.models-page__actions { display: flex; align-items: center; gap: 10px; flex: none; flex-wrap: wrap; }
.models-page__toolbar { display: flex; align-items: center; gap: 14px; margin-bottom: 14px; flex-wrap: wrap; }
.models-page__toolbar :deep(.el-input) { width: 240px; }
.models-page__hint { font-size: 12px; color: var(--text-tertiary); }
.models-page__hint code { color: var(--text-secondary); }
.models-page__layout { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: 16px; align-items: start; }
.models-page__stage { position: relative; height: 560px; background: var(--bg-container); border: 1px solid var(--border-subtle); border-radius: var(--radius-lg); overflow: hidden; }
.models-page__unsupported { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; padding: 24px; text-align: center; color: var(--text-secondary); background: color-mix(in srgb, var(--bg-container) 88%, transparent); }
.models-page__unsupported strong { color: var(--status-error); font-size: 14px; }
.models-page__unsupported span { font-size: 12.5px; line-height: 1.7; max-width: 460px; }
.models-page__canvas { display: block; width: 100%; height: 100%; cursor: pointer; }
.models-page__panel { display: flex; flex-direction: column; gap: 10px; padding: 16px; background: var(--bg-container); border: 1px solid var(--border-subtle); border-radius: var(--radius-lg); }
.models-page__panel h2 { font-size: 14px; margin: 0; }
.models-page__panel h2 code { color: var(--brand-600); font-size: 12px; }
.models-page__slider { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--text-secondary); }
.models-page__slider span { color: var(--text-tertiary); font-variant-numeric: tabular-nums; }
.models-page__slider input[type="range"] { width: 100%; accent-color: var(--brand-500); }
.models-page__slider.is-off { opacity: 0.5; }
.models-page__slider.is-off em { font-style: normal; font-size: 11px; color: var(--text-tertiary); }
.models-page__slider input[type="range"]:disabled { accent-color: var(--text-tertiary); cursor: not-allowed; }
.models-page__note { font-size: 11.5px; color: var(--text-tertiary); line-height: 1.7; }
.models-page__code { margin: 0; padding: 10px 12px; font-size: 11px; line-height: 1.7; white-space: pre-wrap; word-break: break-all; background: var(--bg-fill); border: 1px solid var(--border-subtle); border-radius: var(--radius-md); color: var(--text-primary); max-height: 220px; overflow: auto; }
.models-page__grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 12px; margin-top: 16px; }
.models-page__card { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; padding: 14px; background: var(--bg-container); border: 1px solid var(--border-subtle); border-radius: var(--radius-lg); }
.models-page__card.is-active { border-color: var(--brand-500); }
.models-page__card h2 { font-size: 14px; margin: 0; }
.models-page__card code { font-size: 11px; color: var(--brand-600); }
.models-page__card p { font-size: 12px; line-height: 1.7; color: var(--text-tertiary); }
.models-page__meta { display: flex; flex-wrap: wrap; gap: 6px; font-size: 11px; color: var(--text-tertiary); }
.models-page__empty { margin-top: 16px; color: var(--text-tertiary); font-size: 13px; }
@media (max-width: 1180px) { .models-page__layout { grid-template-columns: minmax(0, 1fr); } .models-page__stage { height: 460px; } }
@media (max-width: 900px) { .models-page { padding: 16px; } .models-page__head { flex-direction: column; } .models-page__stage { height: 420px; } }
</style>
