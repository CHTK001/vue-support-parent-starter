<script setup lang="ts">
/**
 * 2.5D 换热站组态页（SCADA 演示）。
 *
 * <p>用 {@code @repo/ui/three-models} 的设备模型搭一处换热站：板式换热器、循环泵、
 * 补水泵、软化水箱与阀门，管线由 {@code buildPipeRun} 生成；右侧数值牌用
 * {@code ModelStage.project()} 把舞台坐标投成屏幕坐标后叠在设备旁。</p>
 *
 * <p><b>数据来源</b>：本页是组态排版与模型能力的演示，设备位号、工艺连线与运行读数
 * 都是页面内置的**本地演示数据**，<strong>不连接真实站点、不读取实时点位</strong>；
 * 接真实数据时把 {@code readings} 换成后端快照/推送即可，模型与版式无需改。</p>
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import ReButton from '@repo/ui/re-button'
import ReTag from '@repo/ui/re-tag'
import {
  buildEquipmentModel,
  buildPipeRun,
  ModelStage,
  type EquipmentModelKind,
} from '@repo/ui/three-models'

interface Equipment {
  id: string
  tag: string
  name: string
  kind: EquipmentModelKind
  x: number
  y: number
  scale: number
  /** 运行状态（本地演示） */
  status: 'running' | 'standby' | 'fault'
  color: string
}

interface Reading {
  id: string
  label: string
  value: string
  unit: string
  /** 数值牌挂在哪个设备的局部坐标（相对设备中心） */
  anchor: { x: number; y: number }
}

/** 设备台账（本地演示：位号与摆位对应下面这张工艺图）。 */
const EQUIPMENT: Equipment[] = [
  { id: 'hx-1', tag: 'E-101', name: '板式换热器 1#', kind: 'hx', x: -300, y: 96, scale: 2.1, status: 'running', color: '--status-success' },
  { id: 'hx-2', tag: 'E-102', name: '板式换热器 2#', kind: 'hx', x: -300, y: -84, scale: 2.1, status: 'standby', color: '--status-warning' },
  { id: 'pump-1', tag: 'P-201', name: '二次循环泵 1#', kind: 'pump', x: 40, y: 96, scale: 1.9, status: 'running', color: '--brand-500' },
  { id: 'pump-2', tag: 'P-202', name: '二次循环泵 2#', kind: 'pump', x: 40, y: -84, scale: 1.9, status: 'standby', color: '--brand-500' },
  { id: 'pump-3', tag: 'P-301', name: '补水定压泵', kind: 'pump', x: 250, y: 150, scale: 1.5, status: 'running', color: '--brand-500' },
  { id: 'tank-1', tag: 'T-401', name: '软化水箱', kind: 'tank', x: 250, y: -40, scale: 2.0, status: 'running', color: '--status-success' },
  { id: 'valve-1', tag: 'V-101', name: '一次侧电动调节阀', kind: 'valve', x: -120, y: 210, scale: 1.6, status: 'running', color: '--status-warning' },
  { id: 'valve-2', tag: 'V-201', name: '二次侧供水阀', kind: 'valve', x: 150, y: 96, scale: 1.5, status: 'running', color: '--status-warning' },
  { id: 'valve-3', tag: 'V-301', name: '补水阀', kind: 'valve', x: 250, y: 40, scale: 1.4, status: 'running', color: '--status-warning' },
]

/** 工艺管线（折线点，舞台坐标；仅示意走向）。 */
const PIPES: Array<{ id: string; points: Array<{ x: number; y: number }>; tone: 'primary' | 'secondary' | 'makeup' }> = [
  // 一次侧供水：左 → 调节阀 → 换热器 1/2
  { id: 'p-supply', tone: 'primary', points: [{ x: -520, y: 210 }, { x: -120, y: 210 }, { x: -120, y: 96 }, { x: -230, y: 96 }] },
  { id: 'p-hx2', tone: 'primary', points: [{ x: -120, y: 96 }, { x: -120, y: -84 }, { x: -230, y: -84 }] },
  // 一次侧回水：换热器 → 左下
  { id: 'p-return', tone: 'primary', points: [{ x: -370, y: 96 }, { x: -430, y: 96 }, { x: -430, y: -84 }, { x: -370, y: -84 }] },
  // 二次侧：换热器 → 循环泵 → 供水阀 → 右侧出线
  { id: 'p-sec-1', tone: 'secondary', points: [{ x: -230, y: 96 }, { x: -30, y: 96 }] },
  { id: 'p-sec-2', tone: 'secondary', points: [{ x: 150, y: 96 }, { x: 330, y: 96 }, { x: 330, y: 210 }, { x: 470, y: 210 }] },
  // 二次回水：右侧 → 换热器 2
  { id: 'p-sec-3', tone: 'secondary', points: [{ x: 470, y: -84 }, { x: -30, y: -84 }] },
  // 补水：水箱顶 → 补水阀 → 补水定压泵 → 并入二次回水
  { id: 'p-makeup-1', tone: 'makeup', points: [{ x: 250, y: 20 }, { x: 250, y: 118 }] },
  { id: 'p-makeup-2', tone: 'makeup', points: [{ x: 250, y: 182 }, { x: 330, y: 182 }, { x: 330, y: -84 }] },
]

/** 运行读数（本地演示数据；接真实点位时替换这里）。 */
const READINGS: Reading[] = [
  { id: 'hx-1', label: '一次供水', value: '85.3', unit: '℃', anchor: { x: -70, y: 46 } },
  { id: 'hx-1', label: '一次回水', value: '52.1', unit: '℃', anchor: { x: -70, y: -46 } },
  { id: 'hx-2', label: '换热量', value: '1.86', unit: 'MW', anchor: { x: -70, y: 0 } },
  { id: 'pump-1', label: '频率', value: '32.4', unit: 'Hz', anchor: { x: 0, y: 54 } },
  { id: 'pump-2', label: '备用', value: '0.0', unit: 'Hz', anchor: { x: 0, y: 54 } },
  { id: 'pump-3', label: '出口压力', value: '0.42', unit: 'MPa', anchor: { x: 0, y: 46 } },
  { id: 'tank-1', label: '液位', value: '68', unit: '%', anchor: { x: 0, y: 76 } },
  { id: 'valve-1', label: '开度', value: '76', unit: '%', anchor: { x: 0, y: 40 } },
]

const canvas = ref<HTMLCanvasElement | null>(null)
const host = ref<HTMLElement | null>(null)
const readOnly = ref(true)
const selected = ref<string>('hx-1')
/** 数值牌屏幕坐标（相对舞台容器） */
const overlay = ref<Record<string, { x: number; y: number }>>({})

let stage: ModelStage | null = null
let observer: MutationObserver | null = null
let resizeObserver: ResizeObserver | null = null

function tokenColor(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
}

function toneColor(tone: 'primary' | 'secondary' | 'makeup'): string {
  if (tone === 'primary') return tokenColor('--status-error', '#e5484d')
  if (tone === 'makeup') return tokenColor('--pulse-online', '#22c55e')
  return tokenColor('--brand-500', '#4f7cff')
}

/** 设备状态 → 模型色：运行取设备色，备用压成灰蓝，故障用告警色。 */
function equipmentColor(item: Equipment): string {
  if (item.status === 'fault') return tokenColor('--status-error', '#e5484d')
  if (item.status === 'standby') return tokenColor('--border-default', '#c7ccd6')
  return tokenColor(item.color, '#4f7cff')
}

function rebuild(): void {
  if (!stage) return
  const dark = document.documentElement.classList.contains('dark')
  stage.clear()

  // 先画管线，设备压在上面
  for (const pipe of PIPES) {
    stage.add(buildPipeRun(pipe.points, { color: toneColor(pipe.tone), radius: pipe.tone === 'primary' ? 3.4 : 2.8 }), { tilt: 0, pitch: 0 })
  }
  for (const item of EQUIPMENT) {
    stage.add(
      buildEquipmentModel(item.kind, {
        color: equipmentColor(item),
        structure: tokenColor('--border-default', '#c7ccd6'),
        scale: item.scale,
        dark,
      }),
      // 只有运行中的泵/风机才转叶轮与联轴器
      { x: item.x, y: item.y, tilt: 0, pitch: 0, spin: item.status === 'running' },
    )
  }
  const reduceMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  stage.setAnimating(!reduceMotion && EQUIPMENT.some((item) => item.status === 'running'))
  stage.setRadius(900)
  stage.refresh()
  syncOverlay()
}

/** 把读数牌投影到设备旁边的屏幕坐标。 */
function syncOverlay(): void {
  if (!stage) return
  const next: Record<string, { x: number; y: number }> = {}
  READINGS.forEach((reading, index) => {
    const item = EQUIPMENT.find((entry) => entry.id === reading.id)
    if (!item) return
    const point = stage?.project({ x: item.x + reading.anchor.x, y: item.y + reading.anchor.y, z: 26 })
    if (point) next[`${reading.id}-${index}`] = { x: point.x, y: point.y }
  })
  overlay.value = next
}

function build(): void {
  if (!canvas.value || stage) return
  stage = new ModelStage({ canvas: canvas.value })
  rebuild()
  resizeObserver = new ResizeObserver(() => syncOverlay())
  if (host.value) resizeObserver.observe(host.value)
}

const selectedItem = computed(() => EQUIPMENT.find((item) => item.id === selected.value) ?? null)
const selectedReadings = computed(() => READINGS.filter((item) => item.id === selected.value))

function statusText(status: Equipment['status']): string {
  return status === 'running' ? '运行' : status === 'standby' ? '备用' : '故障'
}

function statusType(status: Equipment['status']): 'success' | 'info' | 'danger' {
  return status === 'running' ? 'success' : status === 'standby' ? 'info' : 'danger'
}

onMounted(() => {
  build()
  observer = new MutationObserver(() => rebuild())
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] })
})

watch(selected, () => {
  // 选中只影响右侧面板，不重建模型
})

onBeforeUnmount(() => {
  observer?.disconnect()
  resizeObserver?.disconnect()
  stage?.dispose()
  stage = null
})
</script>

<template>
  <main class="heat">
    <header class="heat__head">
      <div>
        <span class="heat__eyebrow">SCADA · 2.5D</span>
        <h1>换热站组态</h1>
        <p>
          设备用 three.js 模型、管线用折线管路拼装，读数牌跟随设备投影定位。
          <strong>本页设备、连线与读数为本地演示数据</strong>，不连接真实站点。
        </p>
      </div>
      <div class="heat__actions">
        <ReButton layout="el" :type="readOnly ? 'default' : 'primary'" @click="readOnly = !readOnly">
          {{ readOnly ? '只读模式' : '操作模式' }}
        </ReButton>
      </div>
    </header>

    <section class="heat__body">
      <div ref="host" class="heat__stage">
        <canvas ref="canvas" class="heat__canvas" />
        <!-- 读数牌：位置来自 ModelStage.project()，点击选中设备 -->
        <template v-for="(reading, index) in READINGS" :key="`${reading.id}-${index}`">
          <button
            v-if="overlay[`${reading.id}-${index}`]"
            type="button"
            class="heat__reading"
            :class="{ 'is-selected': selected === reading.id }"
            :style="{ left: `${overlay[`${reading.id}-${index}`].x}px`, top: `${overlay[`${reading.id}-${index}`].y}px` }"
            :aria-label="`${reading.label} ${reading.value}${reading.unit}`"
            @click="selected = reading.id"
          >
            <span class="heat__reading-label">{{ reading.label }}</span>
            <strong>{{ reading.value }}</strong>
            <em>{{ reading.unit }}</em>
          </button>
        </template>
        <div class="heat__legend" aria-label="图例">
          <span><i class="is-primary" />一次侧</span>
          <span><i class="is-secondary" />二次侧</span>
          <span><i class="is-makeup" />补水</span>
        </div>
      </div>

      <aside class="heat__panel">
        <h2>设备台账</h2>
        <ul class="heat__list">
          <li v-for="item in EQUIPMENT" :key="item.id">
            <button
              type="button"
              class="heat__row"
              :class="{ 'is-active': selected === item.id }"
              :aria-label="`${item.tag} ${item.name} ${statusText(item.status)}`"
              @click="selected = item.id"
            >
              <code>{{ item.tag }}</code>
              <span class="heat__row-name">{{ item.name }}</span>
              <ReTag size="small" :type="statusType(item.status)">{{ statusText(item.status) }}</ReTag>
            </button>
          </li>
        </ul>

        <section v-if="selectedItem" class="heat__detail">
          <h3>{{ selectedItem.tag }} · {{ selectedItem.name }}</h3>
          <dl>
            <dt>模型</dt>
            <dd><code>{{ selectedItem.kind }}</code></dd>
            <dt>状态</dt>
            <dd>{{ statusText(selectedItem.status) }}</dd>
          </dl>
          <div v-if="selectedReadings.length" class="heat__detail-readings">
            <div v-for="reading in selectedReadings" :key="reading.label">
              <span>{{ reading.label }}</span>
              <strong>{{ reading.value }}</strong>
              <em>{{ reading.unit }}</em>
            </div>
          </div>
          <p v-if="readOnly" class="heat__hint">只读模式下不能下发控制指令；接真实站点时在此接启停与设定值写入。</p>
        </section>
      </aside>
    </section>
  </main>
</template>

<style scoped>
.heat {
  max-width: 1440px;
  margin: auto;
  padding: 24px;
  color: var(--text-primary);
}
.heat__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 16px;
}
.heat__eyebrow {
  color: var(--brand-500);
  font-size: 12px;
  letter-spacing: 0.4px;
}
.heat h1 {
  font-size: 26px;
  margin: 6px 0 8px;
}
.heat p {
  margin: 0;
  max-width: 820px;
  font-size: 13px;
  line-height: 1.8;
  color: var(--text-secondary);
}
.heat__body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 320px;
  gap: 16px;
  align-items: start;
}
.heat__stage {
  position: relative;
  height: 640px;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  overflow: hidden;
}
.heat__canvas {
  display: block;
  width: 100%;
  height: 100%;
}
/* 读数牌：投影定位的浮层，样式与 koi 一致 */
.heat__reading {
  position: absolute;
  transform: translate(-50%, -50%);
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  padding: 5px 10px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-xl);
  background: color-mix(in srgb, var(--bg-container) 92%, transparent);
  box-shadow: var(--shadow-sm);
  color: var(--text-primary);
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
}
.heat__reading:hover,
.heat__reading.is-selected {
  border-color: var(--brand-500);
}
.heat__reading:focus-visible {
  outline: 2px solid var(--brand-500);
  outline-offset: 2px;
}
.heat__reading-label {
  color: var(--text-tertiary);
}
.heat__reading strong {
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.heat__reading em {
  font-style: normal;
  color: var(--text-tertiary);
  font-size: 11px;
}
.heat__legend {
  position: absolute;
  left: 14px;
  bottom: 12px;
  display: flex;
  gap: 14px;
  font-size: 11px;
  color: var(--text-tertiary);
}
.heat__legend i {
  display: inline-block;
  width: 16px;
  height: 3px;
  margin-right: 6px;
  border-radius: 2px;
  vertical-align: middle;
}
.heat__legend i.is-primary {
  background: var(--status-error);
}
.heat__legend i.is-secondary {
  background: var(--brand-500);
}
.heat__legend i.is-makeup {
  background: var(--pulse-online);
}
.heat__panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
}
.heat__panel h2 {
  font-size: 14px;
  margin: 0;
}
.heat__list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 320px;
  overflow: auto;
}
.heat__row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 7px 9px;
  border: 1px solid transparent;
  border-radius: var(--radius-md);
  background: var(--bg-fill);
  color: var(--text-primary);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}
.heat__row:hover,
.heat__row.is-active {
  border-color: var(--brand-500);
}
.heat__row:focus-visible {
  outline: 2px solid var(--brand-500);
  outline-offset: 2px;
}
.heat__row code {
  color: var(--brand-600);
  font-size: 11px;
}
.heat__row-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.heat__detail {
  padding-top: 12px;
  border-top: 1px solid var(--border-subtle);
}
.heat__detail h3 {
  font-size: 13px;
  margin: 0 0 8px;
}
.heat__detail dl {
  display: grid;
  grid-template-columns: 56px 1fr;
  gap: 6px 10px;
  margin: 0;
  font-size: 12px;
}
.heat__detail dt {
  color: var(--text-tertiary);
}
.heat__detail dd {
  margin: 0;
}
.heat__detail-readings {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 10px;
}
.heat__detail-readings div {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  padding: 5px 9px;
  border-radius: var(--radius-md);
  background: var(--bg-fill);
  font-size: 12px;
}
.heat__detail-readings span {
  color: var(--text-tertiary);
}
.heat__detail-readings strong {
  font-variant-numeric: tabular-nums;
}
.heat__detail-readings em {
  font-style: normal;
  color: var(--text-tertiary);
  font-size: 11px;
}
.heat__hint {
  margin-top: 10px;
  font-size: 11.5px;
  color: var(--text-tertiary);
}
@media (max-width: 1180px) {
  .heat__body {
    grid-template-columns: minmax(0, 1fr);
  }
  .heat__stage {
    height: 520px;
  }
}
@media (max-width: 760px) {
  .heat {
    padding: 16px;
  }
  .heat__head {
    flex-direction: column;
  }
}
</style>
