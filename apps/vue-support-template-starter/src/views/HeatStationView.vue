<script setup lang="ts">
/**
 * 2.5D 换热站组态页（SCADA 演示）。
 *
 * <p>用 {@code @repo/ui/three-models} 的设备模型搭一处换热站：板式换热器、循环泵、
 * 补水泵、软化水箱与调节阀；管线端点由设备锚点对接（{@code anchorWorld}），
 * 不再手写估坐标；读数牌由运行态推导并与模型参数同源。</p>
 *
 * <p><b>数据来源</b>：本页是组态排版与模型驱动的演示，运行态由页面内本地驱动器
 * 产出（{@code runs}），<strong>不连接真实站点、不下发真实控制</strong>；
 * 接真实点位时把驱动器换成后端快照/推送即可，模型与版式无需改。</p>
 * <p>注意：本页为文档站演示宿主，演示数据已在正文明确标注，不作真实业务结论。</p>
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import ReButton from '@repo/ui/re-button'
import ReTag from '@repo/ui/re-tag'
import {
  anchorWorld,
  applySnapshot,
  buildEquipmentModel,
  buildPipeRun,
  ModelStage,
  type BuiltModel,
  type EquipmentModelKind,
  type ModelStatus,
  type ScadaSnapshotPoint,
} from '@repo/ui/three-models'

interface Equipment {
  id: string
  tag: string
  name: string
  kind: EquipmentModelKind
  x: number
  y: number
  scale: number
  color: string
}

interface Reading {
  id: string
  label: string
  unit: string
  anchor: { x: number; y: number }
  derive: (run: RunState) => string
}

/** 运行参数（本地演示驱动器产出，字段名即点位名；接真实数据时只换产出方）。 */
interface RunState {
  status: ModelStatus
  freqHz: number // 泵频率 Hz，50 为满转
  level: number // 储罐液位 0–1
  opening: number // 阀门开度 0–100
  pressure: number // 出口压力 MPa（仅显示）
  updatedAt: number // 最后更新时刻（毫秒），用于新鲜度
}

const EQUIPMENT: Equipment[] = [
  { id: 'hx-1', tag: 'E-101', name: '板式换热器 1#', kind: 'hx', x: -280, y: 90, scale: 2.1, color: '--status-success' },
  { id: 'hx-2', tag: 'E-102', name: '板式换热器 2#', kind: 'hx', x: -280, y: -80, scale: 2.1, color: '--status-warning' },
  { id: 'pump-1', tag: 'P-201', name: '二次循环泵 1#', kind: 'pump', x: 60, y: 90, scale: 1.9, color: '--brand-500' },
  { id: 'pump-2', tag: 'P-202', name: '二次循环泵 2#', kind: 'pump', x: 60, y: -80, scale: 1.9, color: '--brand-500' },
  { id: 'pump-3', tag: 'P-301', name: '补水定压泵', kind: 'pump', x: 260, y: 170, scale: 1.5, color: '--brand-500' },
  { id: 'tank-1', tag: 'T-401', name: '软化水箱', kind: 'tank', x: 260, y: -30, scale: 2.0, color: '--status-success' },
  { id: 'valve-1', tag: 'V-101', name: '一次侧电动调节阀', kind: 'valve', x: -120, y: 210, scale: 1.6, color: '--status-warning' },
  { id: 'valve-2', tag: 'V-201', name: '二次侧供水阀', kind: 'valve', x: 180, y: 90, scale: 1.5, color: '--status-warning' },
  { id: 'valve-3', tag: 'V-301', name: '补水阀', kind: 'valve', x: 330, y: 60, scale: 1.4, color: '--status-warning' },
]

const runs = ref<Record<string, RunState>>({
  'hx-1': { status: 'running', freqHz: 0, level: 0, opening: 0, pressure: 0, updatedAt: Date.now() },
  'hx-2': { status: 'standby', freqHz: 0, level: 0, opening: 0, pressure: 0, updatedAt: Date.now() },
  'pump-1': { status: 'running', freqHz: 32.4, level: 0, opening: 0, pressure: 0.85, updatedAt: Date.now() },
  'pump-2': { status: 'standby', freqHz: 0, level: 0, opening: 0, pressure: 0, updatedAt: Date.now() },
  'pump-3': { status: 'running', freqHz: 28.5, level: 0, opening: 0, pressure: 0.42, updatedAt: Date.now() },
  'tank-1': { status: 'running', freqHz: 0, level: 0.68, opening: 0, pressure: 0, updatedAt: Date.now() },
  'valve-1': { status: 'running', freqHz: 0, level: 0, opening: 76, pressure: 0, updatedAt: Date.now() },
  'valve-2': { status: 'running', freqHz: 0, level: 0, opening: 62, pressure: 0, updatedAt: Date.now() },
  'valve-3': { status: 'running', freqHz: 0, level: 0, opening: 34, pressure: 0, updatedAt: Date.now() },
})

const READINGS: Reading[] = [
  { id: 'hx-1', label: '一次供水', unit: '℃', anchor: { x: -55, y: 52 }, derive: () => '85.3' },
  { id: 'hx-1', label: '一次回水', unit: '℃', anchor: { x: -55, y: -28 }, derive: () => '52.1' },
  { id: 'hx-2', label: '换热量', unit: 'MW', anchor: { x: -55, y: 0 }, derive: () => '1.86' },
  { id: 'pump-1', label: '频率', unit: 'Hz', anchor: { x: 0, y: 52 }, derive: (run) => run.freqHz.toFixed(1) },
  { id: 'pump-2', label: '备用', unit: 'Hz', anchor: { x: 0, y: 52 }, derive: (run) => run.freqHz.toFixed(1) },
  { id: 'pump-3', label: '出口压力', unit: 'MPa', anchor: { x: 0, y: 44 }, derive: (run) => run.pressure.toFixed(2) },
  { id: 'tank-1', label: '液位', unit: '%', anchor: { x: 0, y: 80 }, derive: (run) => String(Math.round(run.level * 100)) },
  { id: 'valve-1', label: '开度', unit: '%', anchor: { x: 0, y: 42 }, derive: (run) => String(Math.round(run.opening)) },
]

type PipeEnd = { equip: string; anchor: string } | { x: number; y: number }
const PIPES: Array<{ id: string; tone: 'primary' | 'secondary' | 'makeup'; from: PipeEnd; via: Array<{ x: number; y: number }>; to: PipeEnd }> = [
  // 一次侧（红）：左侧来线 → V-101 → E-101 左上接管（经阀上腔走廊到接管正上方再入）
  { id: 'p-supply', tone: 'primary', from: { x: -520, y: 210 }, via: [{ x: -120, y: 210 }, { x: -120, y: 125 }, { x: -299, y: 125 }], to: { equip: 'hx-1', anchor: 'leftTop' } },
  { id: 'p-hx2', tone: 'primary', from: { equip: 'valve-1', anchor: 'outlet' }, via: [{ x: -96, y: 210 }, { x: -96, y: -45 }], to: { equip: 'hx-2', anchor: 'leftTop' } },
  // 二次侧（蓝）：E-101 右上 → P-201 进口（进口锚在 y≈78，比设备中心高 12，须经小台阶）
  { id: 'p-sec-1', tone: 'secondary', from: { equip: 'hx-1', anchor: 'rightTop' }, via: [], to: { equip: 'pump-1', anchor: 'inlet' } },
  { id: 'p-sec-2', tone: 'secondary', from: { equip: 'pump-1', anchor: 'outlet' }, via: [{ x: 49, y: 115 }], to: { equip: 'valve-2', anchor: 'inlet' } },
  { id: 'p-sec-out', tone: 'secondary', from: { equip: 'valve-2', anchor: 'outlet' }, via: [{ x: 400, y: 90 }, { x: 400, y: 150 }], to: { x: 470, y: 150 } },
  // 二次回水（蓝）：右侧 → E-102 右上
  { id: 'p-sec-3', tone: 'secondary', from: { x: 470, y: -80 }, via: [{ x: -261, y: -80 }], to: { equip: 'hx-2', anchor: 'rightTop' } },
  // 补水（绿）：T-401 底部（x=260,y≈-88）横到 V-301 进口（x=309,y=60）
  { id: 'p-makeup-1', tone: 'makeup', from: { equip: 'tank-1', anchor: 'outletBottom' }, via: [{ x: 330, y: -88 }], to: { equip: 'valve-3', anchor: 'inlet' } },
  { id: 'p-makeup-2', tone: 'makeup', from: { equip: 'valve-3', anchor: 'outlet' }, via: [{ x: 352, y: 60 }, { x: 352, y: 165 }], to: { equip: 'pump-3', anchor: 'inlet' } },
  { id: 'p-makeup-3', tone: 'makeup', from: { equip: 'pump-3', anchor: 'outlet' }, via: [{ x: 251, y: 190 }, { x: 251, y: -86 }], to: { equip: 'pump-2', anchor: 'inlet' } },
]

const canvas = ref<HTMLCanvasElement | null>(null)
const host = ref<HTMLElement | null>(null)
const mode = ref<'readonly' | 'operate'>('readonly')
const selected = ref<string>('hx-1')
const overlay = ref<Record<string, { x: number; y: number }>>({})
const pendingCmd = ref<string>('')
const lastCmdResult = ref('')
/** 演示驱动开关：关掉后数据停止刷新，30s 后整场进入过期态（读数牌变灰、命令被门控）。 */
const driverOn = ref(true)
const nowTick = ref(Date.now())
const history = ref<Record<string, Array<{ t: number; v: number }>>>({})
/** WebGL 不可用原因：非空时画布区切降级提示，台账仍可读。 */
const unsupported = ref('')
/**
 * 事件记录（最新在前）：每条带位号、时间与状态变化，不只写「已回退」。
 * 驱动漂移不记（噪声），只记下发命令与故障出现/恢复。
 */
interface HeatEvent { at: number; tag: string; text: string }
const events = ref<HeatEvent[]>([])
function pushEvent(tag: string, text: string): void {
  events.value = [{ at: Date.now(), tag, text }, ...events.value].slice(0, 12)
}
const alarms = computed(() =>
  EQUIPMENT.filter((item) => runs.value[item.id]?.status === 'fault').map((item) => `${item.tag} ${item.name} 故障`),
)
/** 按最旧设备的更新时间判过期（任一设备掉线即整场过期，与右上角新鲜度同口径）。 */
const isStale = computed(() => {
  const times = Object.values(runs.value).map((run) => run.updatedAt)
  if (!times.length) return true
  return nowTick.value - Math.min(...times) > 30000
})
const staleHint = computed(() => {
  const times = Object.values(runs.value).map((run) => run.updatedAt)
  if (!times.length) return '尚无数据'
  const oldest = Math.min(...times)
  const age = nowTick.value - oldest
  if (age < 5000) return '数据实时'
  if (age < 30000) return `数据 ${Math.round(age / 1000)}s 前更新`
  return '数据已过期（>30s 未更新）'
})
/** 数据是否够新鲜到可以下发命令：过期时按钮禁用并在回读区明示原因，不静默放行。 */
const canCommand = computed(() => mode.value === 'operate' && !isStale.value && !!selectedItem.value && !pendingCmd.value)

let stage: ModelStage | null = null
let observer: MutationObserver | null = null
let resizeObserver: ResizeObserver | null = null
let driverTimer: ReturnType<typeof setInterval> | undefined
let tickTimer: ReturnType<typeof setInterval> | undefined
let themeTimerHeat: ReturnType<typeof setTimeout> | undefined
const builtById = new Map<string, BuiltModel>()
const pipeModels: BuiltModel[] = []
const pipeTones = new Map<BuiltModel, 'primary' | 'secondary' | 'makeup'>()
let lastDarkHeat = false

function tokenColor(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
}

function toneColor(tone: 'primary' | 'secondary' | 'makeup'): string {
  if (tone === 'primary') return tokenColor('--status-error', '#e5484d')
  if (tone === 'makeup') return tokenColor('--pulse-online', '#22c55e')
  return tokenColor('--brand-500', '#4f7cff')
}

function equipmentColor(item: Equipment): string {
  const run = runs.value[item.id]
  if (run?.status === 'fault') return tokenColor('--status-error', '#e5484d')
  if (run?.status === 'standby') return tokenColor('--border-default', '#c7ccd6')
  return tokenColor(item.color, '#4f7cff')
}

/** 把一端解析为舞台坐标：设备端走锚点，直坐标端原样用。 */
function resolveEnd(end: PipeEnd, built: Map<string, BuiltModel>): { x: number; y: number } {
  if ('equip' in end) {
    const equip = EQUIPMENT.find((item) => item.id === end.equip)
    const model = built.get(end.equip)
    if (!equip || !model) return { x: 0, y: 0 }
    return anchorWorld(model, end.anchor, { x: equip.x, y: equip.y, scale: 1 })
  }
  return { x: end.x, y: end.y }
}

/**
 * 正交布线：L 形折线（先竖或先横二选一），保证每段都水平或垂直。
 *
 * <p>手写 via 坐标极易写出 45° 斜线（实测满屏斜穿就是 via 点横竖都没对齐）。
 * 默认先横后竖；当起点在终点上方（出口向上接管，如泵出口）时先竖后横，
 * 避免横段贴着泵体上沿蹭过去。</p>
 */
function orthogonalPoints(from: { x: number; y: number }, to: { x: number; y: number }): Array<{ x: number; y: number }> {
  if (Math.abs(from.y - to.y) < 0.5) return [from, to]
  if (Math.abs(from.x - to.x) < 0.5) return [from, to]
  // 起点在上方（from.y > to.y）先竖后横：竖段贴出口向上走，横段在阀门高度接入
  if (from.y > to.y) return [from, { x: from.x, y: to.y }, to]
  return [from, { x: to.x, y: from.y }, to]
}

function applyRunsToModels(): void {
  // 走库级快照绑定：键即设备标识，未登记参数自动跳过；新接真实点位只换产出方
  const points: Record<string, ScadaSnapshotPoint> = {}
  for (const item of EQUIPMENT) {
    const run = runs.value[item.id]
    if (!run) continue
    points[item.id] = {
      status: run.status,
      values: {
        ...(item.kind === 'pump' ? { speed: Math.min(1, run.freqHz / 50) } : {}),
        ...(item.kind === 'tank' ? { level: run.level } : {}),
        ...(item.kind === 'valve' ? { opening: run.opening } : {}),
      },
    }
  }
  applySnapshot(builtById, { points, quality: 'good', updatedAt: Date.now() })
}

function rebuild(): void {
  if (!stage) return
  const dark = document.documentElement.classList.contains('dark')
  lastDarkHeat = dark
  stage.clear()
  builtById.clear()
  pipeModels.length = 0
  pipeTones.clear()

  // 先建设备拿到锚点，再建管线对接，最后把设备摆上去压住管端
  const built = new Map<string, BuiltModel>()
  for (const item of EQUIPMENT) {
    const model = buildEquipmentModel(item.kind, {
      color: equipmentColor(item),
      structure: tokenColor('--border-default', '#c7ccd6'),
      scale: item.scale,
      dark,
    })
    built.set(item.id, model)
    builtById.set(item.id, model)
  }

  // 管线：端点由锚点换算（scale 传 1，建模缩放已在锚点向量内），走向用正交折线，
  // 不再手写 via 拐点（手写 via 是斜线根源）；历史 via 字段保留兼容但不再使用。
  for (const pipe of PIPES) {
    const from = resolveEnd(pipe.from, built)
    const to = resolveEnd(pipe.to, built)
    const points = orthogonalPoints(from, to)
    const flowing = pipe.tone !== 'makeup'
    const pipeModel = buildPipeRun(points, {
      color: toneColor(pipe.tone),
      radius: pipe.tone === 'primary' ? 3.4 : 2.8,
      flow: flowing,
    })
    pipeModels.push(pipeModel)
    pipeTones.set(pipeModel, pipe.tone)
    stage.add(pipeModel, { tilt: 0, pitch: 0, scale: 1 })
  }

  for (const item of EQUIPMENT) {
    const model = built.get(item.id)
    if (!model) continue
    const run = runs.value[item.id]
    stage.add(model, {
      x: item.x,
      y: item.y,
      tilt: 0,
      pitch: 0,
      scale: 1,
      spin: run?.status === 'running',
      pickId: item.id,
    })
  }

  applyRunsToModels()
  stage.setSelectedPick(selected.value)
  stage.fitBounds()
  const reduceMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  stage.setAnimating(!reduceMotion)
  stage.refresh()
  syncOverlay()
}

/** 主题切换：只增量换色（设备按各自语义令牌、管线按语义色），不整场重建。 */
function retheme(): void {
  const darkNow = document.documentElement.classList.contains('dark')
  if (darkNow === lastDarkHeat && builtById.size) {
    // 仅变量色变化（非明暗切换）：仍需按新令牌刷新一次
  }
  lastDarkHeat = darkNow
  const structure = tokenColor('--border-default', '#c7ccd6')
  for (const item of EQUIPMENT) {
    const model = builtById.get(item.id)
    if (!model) continue
    // 设备建模色已烘焙状态语义（备用灰/故障红）；换主题时只换结构色与提亮档，主色交回模型自身按比例映射
    model.setTheme({ structure, dark: darkNow })
  }
  for (const pipeModel of pipeModels) {
    const tone = pipeTones.get(pipeModel)
    if (tone) pipeModel.setTheme({ color: toneColor(tone), structure, dark: darkNow })
  }
  stage?.refresh()
  syncOverlay()
}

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

function select(id: string | null): void {
  // 空白点击（onPick 收到 null）必须真正取消：页面与 3D 高亮同口径清空，
  // 否则台账/读数牌的选中边框会与已取消的高亮不一致（实测残留 is-active）。
  selected.value = id ?? ''
  stage?.setSelectedPick(selected.value || null)
}

function build(): void {
  if (!canvas.value || stage) return
  stage = new ModelStage({
    canvas: canvas.value,
    showGrid: true,
    showShadow: true,
    cameraControls: true,
    onPick: (id) => select(id),
    onCameraChange: () => syncOverlay(),
    onUnsupported: (reason) => {
      unsupported.value = reason
    },
  })
  rebuild()
  resizeObserver = new ResizeObserver(() => syncOverlay())
  if (host.value) resizeObserver.observe(host.value)
}

/** 本地演示驱动：每 2s 让泵频率、液位、开度小幅漂移；关掉后停止刷新（造过期）。 */
function stepDriver(): void {
  if (!driverOn.value) return
  const now = Date.now()
  const drift = (base: number, amp: number) => base + (Math.random() - 0.5) * amp
  for (const item of EQUIPMENT) {
    const run = runs.value[item.id]
    if (!run) continue
    // 每轮无条件刷新时间戳：否则备用设备（不漂移）会成为最旧值，把整场误判成「数据已过期」
    run.updatedAt = now
    if (run.status !== 'running') continue
    if (item.kind === 'pump') run.freqHz = Math.min(50, Math.max(8, drift(run.freqHz, 1.6)))
    if (item.kind === 'tank') run.level = Math.min(0.95, Math.max(0.15, drift(run.level, 0.03)))
    if (item.kind === 'valve') run.opening = Math.min(100, Math.max(0, drift(run.opening, 4)))
  }
  nowTick.value = now
  applyRunsToModels()
  // 记录趋势（选中设备的关键量）
  const sel = selected.value
  const run = runs.value[sel]
  if (run) {
    const value = run.freqHz > 0 ? run.freqHz : run.level * 100 > 0 ? run.level * 100 : run.opening
    const list = history.value[sel] ?? []
    list.push({ t: now, v: value })
    if (list.length > 40) list.shift()
    history.value = { ...history.value, [sel]: [...list] }
  }
}

function selectedTrend(): Array<{ t: number; v: number }> {
  return history.value[selected.value] ?? []
}

function sparklinePoints(): string {
  const list = selectedTrend()
  if (list.length < 2) return ''
  const min = Math.min(...list.map((p) => p.v))
  const max = Math.max(...list.map((p) => p.v))
  const range = Math.max(0.001, max - min)
  return list
    .map((p, i) => `${(i / (list.length - 1)) * 260},${36 - ((p.v - min) / range) * 30}`)
    .join(' ')
}

async function issueCommand(action: string): Promise<void> {
  const item = selectedItem.value
  if (!item || mode.value !== 'operate') return
  if (isStale.value) {
    lastCmdResult.value = `${item.tag} 未下发：数据已过期（>30s 未更新），请先恢复演示驱动或等待真实点位刷新`
    pushEvent(item.tag, `${action} 被门控拦截：数据过期`)
    return
  }
  pendingCmd.value = action
  lastCmdResult.value = ''
  // 演示命令：只改本地运行态并回读确认；真实站点在此替换为接口下发 + 回读轮询
  await new Promise((resolve) => setTimeout(resolve, 350))
  const run = runs.value[item.id]
  const before = run ? statusText(run.status) : '未知'
  if (run) {
    if (action === '启动') { run.status = 'running'; if (item.kind === 'pump' && run.freqHz < 1) run.freqHz = 32 }
    if (action === '停止') { run.status = 'standby'; run.freqHz = 0 }
    if (action === '复位') run.status = 'running'
    run.updatedAt = Date.now()
    applyRunsToModels()
  }
  pendingCmd.value = ''
  const after = statusText(run?.status)
  lastCmdResult.value = `${item.tag}「${action}」已回读确认：${before} → ${after}`
  pushEvent(item.tag, `${action}：${before} → ${after}`)
}

function setMode(next: 'readonly' | 'operate'): void {
  mode.value = next
  if (next === 'readonly') {
    pendingCmd.value = ''
    lastCmdResult.value = ''
  }
}

/** 演示：把当前选中设备置故障（图例报警出现）；复位命令恢复运行。 */
function demoFault(): void {
  const item = selectedItem.value
  if (!item) return
  const run = runs.value[item.id]
  if (!run || run.status === 'fault') return
  const before = statusText(run.status)
  run.status = 'fault'
  run.freqHz = 0
  run.updatedAt = Date.now()
  applyRunsToModels()
  pushEvent(item.tag, `演示故障：${before} → 故障`)
  lastCmdResult.value = `${item.tag} 已置故障（演示），点「复位」恢复运行`
}

const selectedItem = computed(() => EQUIPMENT.find((item) => item.id === selected.value) ?? null)
const selectedReadings = computed(() => READINGS.filter((item) => item.id === selected.value))
const selectedRun = computed(() => (selected.value ? runs.value[selected.value] : undefined))

function readingText(reading: Reading): string {
  const run = runs.value[reading.id]
  return run ? reading.derive(run) : '—'
}

function statusText(status: ModelStatus | undefined): string {
  if (status === 'running') return '运行'
  if (status === 'standby') return '备用'
  if (status === 'fault') return '故障'
  return '离线'
}

function statusType(status: ModelStatus | undefined): 'success' | 'info' | 'danger' {
  if (status === 'running') return 'success'
  if (status === 'fault') return 'danger'
  return 'info'
}

onMounted(() => {
  build()
  // 主题切换防抖：根节点 class/style 会连发多次（如明暗+变量色），立即全量重建会重复建模卡顿
  observer = new MutationObserver(() => {
    if (themeTimerHeat) clearTimeout(themeTimerHeat)
    themeTimerHeat = setTimeout(retheme, 120)
  })
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] })
  driverTimer = setInterval(stepDriver, 2000)
  tickTimer = setInterval(() => { nowTick.value = Date.now() }, 1000)
  stepDriver()
})

watch(selected, () => {
  stage?.setSelectedPick(selected.value)
})

onBeforeUnmount(() => {
  if (themeTimerHeat) clearTimeout(themeTimerHeat)
  observer?.disconnect()
  resizeObserver?.disconnect()
  if (driverTimer) clearInterval(driverTimer)
  if (tickTimer) clearInterval(tickTimer)
  stage?.dispose()
  stage = null
  builtById.clear()
})
</script>

<template>
  <main class="heat">
    <header class="heat__head">
      <div>
        <span class="heat__eyebrow">SCADA · 2.5D</span>
        <h1>换热站组态</h1>
        <p>
          设备用 three.js 模型、管线端点由设备锚点对接，读数牌与模型参数同源（频率、液位、开度随数据动）。
          <strong>本地演示驱动</strong>，不连接真实站点；接真实点位只替换驱动器。
        </p>
      </div>
      <div class="heat__actions">
        <ReButton layout="el" :type="mode === 'operate' ? 'primary' : 'default'" @click="setMode(mode === 'operate' ? 'readonly' : 'operate')">
          {{ mode === 'operate' ? '操作模式' : '只读模式' }}
        </ReButton>
        <ReButton layout="el" :type="driverOn ? 'default' : 'warning'" :aria-label="driverOn ? '暂停演示驱动（造数据过期）' : '恢复演示驱动'" @click="driverOn = !driverOn">
          {{ driverOn ? '暂停演示驱动' : '恢复演示驱动' }}
        </ReButton>
        <span class="heat__fresh" :class="{ 'is-stale': isStale }">{{ staleHint }}</span>
      </div>
    </header>

    <section class="heat__body">
      <div ref="host" class="heat__stage">
        <canvas ref="canvas" class="heat__canvas" aria-label="换热站画布（点击设备选中）" />
        <div v-if="unsupported" class="heat__unsupported" role="alert">
          <strong>3D 画布不可用</strong>
          <span>{{ unsupported }}。下方台账仍可读读数，请在支持 WebGL 的浏览器中打开组态全景。</span>
        </div>
        <template v-for="(reading, index) in READINGS" :key="`${reading.id}-${index}`">
          <button
            v-if="overlay[`${reading.id}-${index}`]"
            type="button"
            class="heat__reading"
            :class="{ 'is-selected': selected === reading.id, 'is-stale': isStale }"
            :style="{ left: `${overlay[`${reading.id}-${index}`].x}px`, top: `${overlay[`${reading.id}-${index}`].y}px` }"
            :aria-label="`${reading.label} ${readingText(reading)}${reading.unit}`"
            @click="select(reading.id)"
          >
            <span class="heat__reading-label">{{ reading.label }}</span>
            <strong>{{ readingText(reading) }}</strong>
            <em>{{ reading.unit }}</em>
          </button>
        </template>
        <div class="heat__legend" aria-label="图例">
          <span><i class="is-primary" />一次侧</span>
          <span><i class="is-secondary" />二次侧</span>
          <span><i class="is-makeup" />补水</span>
          <span v-if="alarms.length" class="heat__alarm">{{ alarms.length }} 项报警：{{ alarms.join('；') }}</span>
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
              :aria-label="`${item.tag} ${item.name} ${statusText(runs[item.id]?.status)}`"
              @click="select(item.id)"
            >
              <code>{{ item.tag }}</code>
              <span class="heat__row-name">{{ item.name }}</span>
              <ReTag size="small" :type="statusType(runs[item.id]?.status)">{{ statusText(runs[item.id]?.status) }}</ReTag>
            </button>
          </li>
        </ul>

        <section v-if="selectedItem" class="heat__detail">
          <h3>{{ selectedItem.tag }} · {{ selectedItem.name }}</h3>
          <dl>
            <dt>模型</dt>
            <dd><code>{{ selectedItem.kind }}</code></dd>
            <dt>状态</dt>
            <dd>{{ statusText(selectedRun?.status) }}</dd>
            <dt>更新</dt>
            <dd>{{ staleHint }}</dd>
          </dl>
          <div v-if="selectedReadings.length" class="heat__detail-readings">
            <div v-for="reading in selectedReadings" :key="reading.label">
              <span>{{ reading.label }}</span>
              <strong>{{ readingText(reading) }}</strong>
              <em>{{ reading.unit }}</em>
            </div>
          </div>

          <div v-if="selectedTrend().length >= 2" class="heat__trend" aria-label="近况趋势">
            <span class="heat__trend-title">近况趋势</span>
            <svg viewBox="0 0 260 40" width="260" height="40" preserveAspectRatio="none" aria-hidden="true">
              <polyline :points="sparklinePoints()" fill="none" stroke="var(--brand-500)" stroke-width="2" />
            </svg>
          </div>

          <div v-if="mode === 'operate'" class="heat__cmds">
            <ReButton layout="el" type="primary" :disabled="!canCommand" :loading="pendingCmd === '启动'" @click="issueCommand('启动')">启动</ReButton>
            <ReButton layout="el" type="default" :disabled="!canCommand" :loading="pendingCmd === '停止'" @click="issueCommand('停止')">停止</ReButton>
            <ReButton layout="el" type="default" :disabled="!canCommand" :loading="pendingCmd === '复位'" @click="issueCommand('复位')">复位</ReButton>
            <ReButton layout="el" type="danger" :disabled="selectedRun?.status === 'fault'" @click="demoFault">演示故障</ReButton>
            <p v-if="isStale" class="heat__cmd-result" role="status">数据已过期，命令已禁用；恢复演示驱动或等待真实点位刷新后再下发。</p>
            <p v-else-if="lastCmdResult" class="heat__cmd-result" role="status">{{ lastCmdResult }}</p>
          </div>
          <p v-else class="heat__hint">只读模式下不能下发控制指令；切到操作模式后才出现启停/复位（演示：改本地运行态并回读确认）。</p>
        </section>

        <section v-if="events.length" class="heat__events" aria-label="事件记录">
          <h3>事件记录</h3>
          <ul>
            <li v-for="(ev, i) in events" :key="i">
              <code>{{ ev.tag }}</code>
              <span>{{ ev.text }}</span>
              <time>{{ new Date(ev.at).toLocaleTimeString('zh-CN', { hour12: false }) }}</time>
            </li>
          </ul>
        </section>
        <section v-else class="heat__events heat__events--empty" aria-label="事件记录">
          <h3>事件记录</h3>
          <p>暂无记录；切到操作模式下发启停后写入这里。</p>
          <ReButton v-if="mode === 'readonly'" layout="el" size="small" @click="setMode('operate')">去操作模式</ReButton>
        </section>
      </aside>
    </section>
  </main>
</template>

<style scoped>
.heat { max-width: 1440px; margin: auto; padding: 24px; color: var(--text-primary); }
.heat__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 16px; }
.heat__eyebrow { color: var(--brand-500); font-size: 12px; letter-spacing: 0.4px; }
.heat h1 { font-size: 26px; margin: 6px 0 8px; }
.heat p { margin: 0; max-width: 820px; font-size: 13px; line-height: 1.8; color: var(--text-secondary); }
.heat__actions { display: flex; align-items: center; gap: 10px; flex: none; }
.heat__fresh { font-size: 12px; color: var(--text-tertiary); }
.heat__fresh.is-stale { color: var(--status-error); }
.heat__body { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: 16px; align-items: start; }
.heat__stage { position: relative; height: 640px; background: var(--bg-container); border: 1px solid var(--border-subtle); border-radius: var(--radius-lg); overflow: hidden; }
.heat__canvas { display: block; width: 100%; height: 100%; cursor: pointer; }
.heat__unsupported { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; padding: 24px; text-align: center; color: var(--text-secondary); background: color-mix(in srgb, var(--bg-container) 88%, transparent); }
.heat__unsupported strong { color: var(--status-error); font-size: 14px; }
.heat__unsupported span { font-size: 12.5px; line-height: 1.7; max-width: 460px; }
.heat__reading { position: absolute; transform: translate(-50%, -50%); display: inline-flex; align-items: baseline; gap: 4px; padding: 5px 10px; border: 1px solid var(--border-subtle); border-radius: var(--radius-xl); background: color-mix(in srgb, var(--bg-container) 92%, transparent); box-shadow: var(--shadow-sm); color: var(--text-primary); font-size: 12px; cursor: pointer; white-space: nowrap; }
.heat__reading:hover, .heat__reading.is-selected { border-color: var(--brand-500); }
.heat__reading.is-stale { opacity: 0.55; }
.heat__reading:focus-visible { outline: 2px solid var(--brand-500); outline-offset: 2px; }
.heat__reading-label { color: var(--text-tertiary); }
.heat__reading strong { font-size: 13px; font-variant-numeric: tabular-nums; }
.heat__reading em { font-style: normal; color: var(--text-tertiary); font-size: 11px; }
.heat__legend { position: absolute; left: 14px; bottom: 12px; display: flex; gap: 14px; font-size: 11px; color: var(--text-tertiary); }
.heat__legend i { display: inline-block; width: 16px; height: 3px; margin-right: 6px; border-radius: 2px; vertical-align: middle; }
.heat__legend i.is-primary { background: var(--status-error); }
.heat__legend i.is-secondary { background: var(--brand-500); }
.heat__legend i.is-makeup { background: var(--pulse-online); }
.heat__alarm { color: var(--status-error); font-weight: 600; }
.heat__panel { display: flex; flex-direction: column; gap: 12px; padding: 16px; background: var(--bg-container); border: 1px solid var(--border-subtle); border-radius: var(--radius-lg); }
.heat__panel h2 { font-size: 14px; margin: 0; }
.heat__list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; max-height: 320px; overflow: auto; }
.heat__row { display: flex; align-items: center; gap: 8px; width: 100%; padding: 7px 9px; border: 1px solid transparent; border-radius: var(--radius-md); background: var(--bg-fill); color: var(--text-primary); font-size: 12px; text-align: left; cursor: pointer; }
.heat__row:hover, .heat__row.is-active { border-color: var(--brand-500); }
.heat__row:focus-visible { outline: 2px solid var(--brand-500); outline-offset: 2px; }
.heat__row code { color: var(--brand-600); font-size: 11px; }
.heat__row-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.heat__detail { padding-top: 12px; border-top: 1px solid var(--border-subtle); }
.heat__detail h3 { font-size: 13px; margin: 0 0 8px; }
.heat__detail dl { display: grid; grid-template-columns: 56px 1fr; gap: 6px 10px; margin: 0; font-size: 12px; }
.heat__detail dt { color: var(--text-tertiary); }
.heat__detail dd { margin: 0; }
.heat__detail-readings { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 10px; }
.heat__detail-readings div { display: inline-flex; align-items: baseline; gap: 4px; padding: 5px 9px; border-radius: var(--radius-md); background: var(--bg-fill); font-size: 12px; }
.heat__detail-readings span { color: var(--text-tertiary); }
.heat__detail-readings strong { font-variant-numeric: tabular-nums; }
.heat__detail-readings em { font-style: normal; color: var(--text-tertiary); font-size: 11px; }
.heat__trend { display: flex; flex-direction: column; gap: 4px; margin-top: 12px; }
.heat__trend-title { font-size: 11px; color: var(--text-tertiary); }
.heat__cmds { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
.heat__cmd-result { width: 100%; font-size: 12px; color: var(--text-secondary); }
.heat__hint { margin-top: 10px; font-size: 11.5px; color: var(--text-tertiary); }
.heat__events { padding-top: 12px; border-top: 1px solid var(--border-subtle); }
.heat__events h3 { font-size: 13px; margin: 0 0 8px; }
.heat__events ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 5px; max-height: 220px; overflow: auto; }
.heat__events li { display: flex; align-items: baseline; gap: 7px; font-size: 11.5px; color: var(--text-secondary); }
.heat__events li code { color: var(--brand-600); font-weight: 600; flex: none; }
.heat__events li span { flex: 1 1 auto; min-width: 0; }
.heat__events li time { color: var(--text-tertiary); font-variant-numeric: tabular-nums; flex: none; }
.heat__events--empty p { margin: 0; font-size: 11.5px; color: var(--text-tertiary); line-height: 1.7; }
@media (max-width: 1180px) { .heat__body { grid-template-columns: minmax(0, 1fr); } .heat__stage { height: 520px; } }
@media (max-width: 760px) { .heat { padding: 16px; } .heat__head { flex-direction: column; } }
</style>
