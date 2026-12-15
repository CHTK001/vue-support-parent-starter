<template>
  <div class="dvp">
    <!-- 概览指标：统计口径与分页列表共用同一筛选（后端 /barrier/pass/stats），不随页码/每页条数变化 -->
    <section class="dvp-kpis">
      <ReStatCard
        v-for="k in kpis"
        :key="k.key"
        size="compact"
        :title="k.title"
        :value="k.value"
        :desc="k.desc"
        :icon="k.icon"
        :icon-color="k.iconColor"
        :class="{ 'dvp-kpi--clickable': k.clickable, 'dvp-kpi--active': k.clickable && isKpiActive(k.key) }"
        :tabindex="k.clickable ? 0 : undefined"
        :role="k.clickable ? 'button' : undefined"
        :aria-pressed="k.clickable ? isKpiActive(k.key) : undefined"
        :aria-label="k.clickable ? `按${k.title}筛选` : undefined"
        @click="k.clickable && applyKpiDrill(k.key)"
        @keyup.enter="k.clickable && applyKpiDrill(k.key)"
      />
    </section>

    <!-- 过车记录：筛选走 ReTable 自带 ReSearch，标题色条与口径信息都放进搜索条 -->
    <section class="dvp-panel dvp-panel--fill">
      <ReErrorBar v-if="loadError" :message="loadError" retry-text="重试" @retry="reloadPasses" />
      <div v-if="!searchVisible" class="dvp-filter-summary">
        <span class="rec-bar" />
        <span class="dvp-filter-summary__text">过车记录 · {{ filterSummary }} · {{ total }} 条</span>
        <ReButton size="small" :show-text="true" @click="searchVisible = true">展开筛选</ReButton>
      </div>

      <!-- 后端分页：loader 供数，筛选经 tableParams 下推 /barrier/pass/page -->
      <ReTable
        ref="tableRef"
        :loader="loadPage"
        :params="tableParams"
        :columns="columns"
        :search="searchConfig"
        v-model:search-model="searchModel"
        v-model:search-visible="searchVisible"
        table-id="device-vehicle-pass"
        row-key="rid"
        expandable
        :loading="loading"
        empty-text="没有过车记录"
        :pagination="true"
        :page-size="20"
        :page-sizes="[10, 20, 50, 100]"
        :toolbar="false"
        :layout-table="{ fill: 'auto' }"
        style="width: 100%"
      >
        <!-- 「搜索」左侧色条（原来的面板标题条） -->
        <template #search-title-prefix>
          <span class="rec-bar" />
        </template>
        <!-- 搜索条右侧：页面标题 + 条数 + 导出 / 登记 / 拉取 -->
        <template #search-title-extra>
          <span class="rec-title">过车记录</span>
          <span class="rec-meta">{{ total }} 条</span>
          <span v-if="realtimeMode" class="rec-meta dvp-realtime" :data-mode="realtimeMode">{{ realtimeMode === 'socket' ? '实时' : '轮询' }}</span>
          <ReButton icon="Download" size="small" :show-text="true" :disabled="!total" :loading="exporting" @click="exportCsv">{{ exporting && exportProgress ? `导出中 ${exportProgress} 条` : '导出 CSV' }}</ReButton>
          <ReButton icon="Plus" size="small" :show-text="true" @click="openRecordDialog">登记过车</ReButton>
          <ReButton icon="Refresh" size="small" :show-text="true" @click="openPullDialog">从设备拉取</ReButton>
        </template>
        <!-- 分页左侧：范围与查询时间 -->
        <template #pagination-extra>
          <span class="rec-meta">
            {{ rangeLabel }}<template v-if="lastQueryAt"> · 查询于 {{ lastQueryAt }}</template>
          </span>
        </template>
        <template #col-device="{ row }">
          <span class="dvp-device">{{ deviceName(row.deviceId) }}</span>
        </template>
        <template #col-direction="{ row }">
          <ReTag :type="row.direction === 'in' ? 'success' : 'info'" size="small" effect="plain">
            {{ directionText(row.direction) }}
          </ReTag>
        </template>
        <template #col-photo="{ row }">
          <el-image
            v-if="row.photoUrl"
            class="dvp-photo"
            :src="row.photoUrl"
            :preview-src-list="[row.photoUrl]"
            preview-teleported
            hide-on-click-modal
            lazy
            fit="cover"
          >
            <template #error>
              <span class="dvp-photo-fallback">加载失败</span>
            </template>
          </el-image>
          <span v-else class="dvp-none">—</span>
        </template>
        <!-- 行展开：按车牌关联车辆档案（车主 / 有效期，过期高亮） -->
        <template #expand="{ row }">
          <ReVehicleArchive v-if="row.plateNo" :plate="row.plateNo" />
        </template>
      </ReTable>
    </section>

    <!-- 从设备拉取过车记录：选车闸设备 + 时间窗，走后端 /barrier/pass/pull -->
    <el-dialog v-model="pullVisible" title="从设备拉取过车记录" width="460px" append-to-body>
      <div class="dvp-pull">
        <span class="dvp-pull__label">车闸设备</span>
        <el-select v-model="pullDeviceId" filterable placeholder="选择车闸设备" style="width: 100%">
          <ReOption v-for="d in deviceOptions" :key="d.value" :label="d.label" :value="d.value" />
        </el-select>
        <span class="dvp-pull__label">时间范围</span>
        <ReDatePicker v-model="pullRange" type="datetimerange" style="width: 100%" range-separator="至"
          start-placeholder="开始时间" end-placeholder="结束时间" value-format="YYYY-MM-DD HH:mm:ss" />
        <p class="dvp-pull__hint">按时间范围从设备侧拉取过车记录并写入时序库；设备离线或厂商接口不通时会提示失败原因。</p>
        <p v-if="pullError" class="dvp-pull__error">{{ pullError }}</p>
        <p v-else-if="pullResult" class="dvp-pull__ok">{{ pullResult }}</p>
      </div>
      <template #footer>
        <ReButton @click="pullVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="pulling" @click="confirmPull">拉取</ReButton>
      </template>
    </el-dialog>

    <!-- 登记过车：设备漏报时人工补录一条，走后端 /barrier/pass，与设备上报同库同口径 -->
    <el-dialog v-model="recordVisible" title="登记过车" width="460px" append-to-body>
      <div class="dvp-pull">
        <span class="dvp-pull__label">车牌号 *</span>
        <el-input v-model="recordForm.plateNo" placeholder="如 苏A12345" clearable />
        <span class="dvp-pull__label">车闸设备 *</span>
        <el-select v-model="recordForm.deviceId" filterable placeholder="选择车闸设备" style="width: 100%">
          <ReOption v-for="d in deviceOptions" :key="d.value" :label="d.label" :value="d.value" />
        </el-select>
        <span class="dvp-pull__label">方向</span>
        <el-select v-model="recordForm.direction" style="width: 100%">
          <ReOption label="入场" value="in" />
          <ReOption label="出场" value="out" />
        </el-select>
        <span class="dvp-pull__label">过车时间</span>
        <ReDatePicker v-model="recordForm.time" type="datetime" style="width: 100%"
          value-format="YYYY-MM-DD HH:mm:ss" placeholder="留空按当前时间入库" />
        <span class="dvp-pull__label">车闸 ID</span>
        <el-input v-model="recordForm.gateId" placeholder="厂商侧车闸标识，可留空" clearable />
        <span class="dvp-pull__label">车辆类型</span>
        <el-input v-model="recordForm.vehicleType" placeholder="小型车 / 大型车 / 新能源，可留空" clearable />
        <p class="dvp-pull__hint">人工补录走后端 /barrier/pass，与设备上报落在同一时序口径；设备漏报时用于补数。</p>
      </div>
      <template #footer>
        <ReButton @click="recordVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="recordSaving" @click="confirmRecord">登记</ReButton>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
/**
 * 过车记录页。
 *
 * <p>记录读车闸过车表（device_vehicle_pass，后端 /barrier/pass/page 分页），
 * 筛选（设备 / 车牌 / 车闸 / 方向 / 时间）全部下推后端；人工补录与设备拉取
 * 仍走 /barrier/pass、/barrier/pass/pull。筛选与查询按钮由 ReTable 自带的
 * ReSearch 提供，页面不再手写筛选栏。</p>
 *
 * @author CH
 * @since 4.0.0.52
 */
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'
import { Coin, Van } from '@element-plus/icons-vue'

import ReButton from '@repo/ui/re-button'
import ReErrorBar from '@repo/ui/re-error-bar'
import ReStatCard from '@repo/ui/re-stat-card'
import ReTable from '@repo/ui/re-table'
import type { RePageResult, ReTableColumn, ReTableLoadParams, ReTableSearchConfig } from '@repo/ui/re-table'

import { deviceApi } from '../api/deviceApi'
import { TIME_SHORTCUTS } from '../constants/timeShortcuts'
import { useDeviceRealtime } from '../composables/useDeviceRealtime'
import ReVehicleArchive from '../components/ReVehicleArchive.vue'
import type { DeviceIndexItem } from '../types/device'
import { ReOption } from '@repo/ui/re-kit'
import ReTag from '@repo/ui/re-tag'
import ReDatePicker from '@repo/ui/re-date-picker'

const loading = ref(false)
const loadError = ref('')
const lastQueryAt = ref('')
/** 搜索区显隐由页面持有：折叠时常驻摘要条，避免筛选状态不可见 */
const searchVisible = ref(true)
const rows = ref<VehicleRow[]>([])
const total = ref(0)
const exporting = ref(false)
const exportProgress = ref(0)
const realtimeMode = ref<'socket' | 'polling' | ''>('')
const pullResult = ref('')
const pullError = ref('')
const devices = ref<DeviceIndexItem[]>([])
/** 筛选统计（总数/入场/出场/涉及车闸）：与分页列表同一套筛选条件，用户可感知；旧后端 404 时回退当前页口径并明示 */
const passStats = ref<{ total: number; inCount: number; outCount: number; gateCount: number } | null>(null)
const statsFromBackend = ref(false)

/** ReTable 实例：写入 / 导出后回读当前查询 */
const tableRef = ref<InstanceType<typeof ReTable> | null>(null)

/** 交给 ReTable 的查询参数（page/size 由组件按分页注入；时间转 ISO 供后端 @DateTimeFormat 解析） */
const tableParams = computed<Record<string, unknown>>(() => {
  const params: Record<string, unknown> = {}
  const { deviceId, plateNo, gateId, direction, range } = filters.value
  if (deviceId) params.deviceId = deviceId
  if (plateNo) params.plateNo = plateNo
  if (gateId) params.gateId = gateId
  if (direction) params.direction = direction
  if (range?.[0]) params.start = dayStart(range[0]).replace(' ', 'T')
  if (range?.[1]) params.end = dayEnd(range[1]).replace(' ', 'T')
  return params
})

/** 重读当前查询（条件不变，保持当前页） */
function reloadPasses(): void {
  tableRef.value?.reload()
}

/** ReSearch 的筛选值（键与 filters 一致） */
const searchModel = ref<Record<string, unknown>>({
  deviceId: '',
  plateNo: '',
  gateId: '',
  direction: '',
  range: null,
})

/* URL 同步：筛选写进地址栏，刷新/分享可还原（仅 history.replaceState，不触发重挂载） */
const route = useRoute()
function queryValue(name: string): string {
  const raw = route.query[name]
  const fromRoute = Array.isArray(raw) ? raw[0] : raw
  if (typeof fromRoute === 'string' && fromRoute) return fromRoute
  try {
    const hash = window.location.hash || ''
    const q = hash.indexOf('?')
    return new URLSearchParams(q >= 0 ? hash.slice(q + 1) : '').get(name) ?? ''
  } catch {
    return ''
  }
}
searchModel.value.deviceId = queryValue('deviceId')
searchModel.value.plateNo = queryValue('plateNo')
searchModel.value.gateId = queryValue('gateId')
searchModel.value.direction = queryValue('direction') || ''
{
  const start = queryValue('start')
  const end = queryValue('end')
  if (start && end) searchModel.value.range = [start, end]
}
function syncQuery(): void {
  try {
    const url = new URL(window.location.href)
    const hash = url.hash || '#/'
    const q = hash.indexOf('?')
    const params = new URLSearchParams(q >= 0 ? hash.slice(q + 1) : '')
    const setOrDel = (key: string, value: string): void => {
      if (value) params.set(key, value)
      else params.delete(key)
    }
    setOrDel('deviceId', String(searchModel.value.deviceId ?? ''))
    setOrDel('plateNo', String(searchModel.value.plateNo ?? '').trim())
    setOrDel('gateId', String(searchModel.value.gateId ?? '').trim())
    setOrDel('direction', String(searchModel.value.direction ?? ''))
    const range = searchModel.value.range as [string, string] | null
    setOrDel('start', range?.[0] ?? '')
    setOrDel('end', range?.[1] ?? '')
    const qs = params.toString()
    url.hash = `${hash.slice(0, q >= 0 ? q : hash.length)}${qs ? `?${qs}` : ''}`
    window.history.replaceState(window.history.state, '', url.href)
  } catch {
    // URL 写失败不影响页面功能
  }
}
watch(searchModel, () => syncQuery(), { deep: true })

/** 归一后的筛选条件 */
const filters = computed(() => ({
  deviceId: String(searchModel.value.deviceId ?? ''),
  plateNo: String(searchModel.value.plateNo ?? '').trim(),
  gateId: String(searchModel.value.gateId ?? '').trim(),
  direction: String(searchModel.value.direction ?? ''),
  range: (searchModel.value.range as [string, string] | null) ?? null,
}))

/** 表格行（时序点摊平后的展示字段） */
interface VehicleRow {
  rid: string
  plateNo: string
  deviceId: string
  gateId: string
  direction: string
  time: string
  vehicleType: string
  photoUrl: string
}

const columns: ReTableColumn[] = [
  { prop: 'time', label: '过车时间', width: 180 },
  { prop: 'plateNo', label: '车牌号', minWidth: 130 },
  { prop: 'deviceId', label: '设备', minWidth: 180, slot: 'device', showOverflowTooltip: true },
  { prop: 'gateId', label: '车闸 ID', minWidth: 140, showOverflowTooltip: true },
  { prop: 'direction', label: '方向', width: 90, slot: 'direction', align: 'center' },
  { prop: 'vehicleType', label: '车辆类型', width: 120 },
  { prop: 'photoUrl', label: '抓拍', width: 90, slot: 'photo', align: 'center' },
]

const deviceOptions = computed(() =>
  devices.value.map((d) => ({
    value: d.deviceInfoId,
    label: `${d.deviceInfoName || d.deviceInfoCode || d.deviceInfoId}${d.deviceInfoOnline === false ? '（离线）' : ''}`,
  })),
)

/** 内置搜索区：设备 / 车牌 / 车闸 / 方向 / 时间全部下推后端分页查询 */
const searchConfig = computed<ReTableSearchConfig>(() => ({
  title: '筛选',
  filters: [
    { key: 'deviceId', label: '设备', type: 'select', placeholder: '全部设备', options: deviceOptions.value },
    { key: 'plateNo', label: '车牌', type: 'input', placeholder: '车牌关键字' },
    { key: 'gateId', label: '车闸', type: 'input', placeholder: '车闸 ID' },
    {
      key: 'direction',
      label: '方向',
      type: 'select',
      placeholder: '全部方向',
      options: [
        { label: '全部方向', value: '' },
        { label: '入场', value: 'in' },
        { label: '出场', value: 'out' },
      ],
    },
    {
      key: 'range',
      label: '时间',
      type: 'daterange',
      // 日期组件默认近 350px，会溢出 220px 的网格把右侧按钮盖住，强制收进格子
      attrs: { style: 'width: 100%', shortcuts: TIME_SHORTCUTS },
    },
  ],
}))

const directionText = (value?: string) =>
  value === 'in' ? '入场' : value === 'out' ? '出场' : '—'
const deviceName = (id?: string) => {
  const hit = deviceOptions.value.find((d) => d.value === id)
  // 名称取不到时不拿裸 ID 冒名（全局口径：UI 只显示业务名称）
  if (hit) return hit.label
  return id ? '设备信息不可用' : '—'
}

const rangeLabel = computed(() => {
  const r = filters.value.range
  if (r && r[0] && r[1]) return `${r[0].slice(5)} ~ ${r[1].slice(5)}`
  return '不限时间'
})

/** 折叠态摘要：搜索收起时仍能看到当前生效的筛选，避免「看不见条件」误读 */
const filterSummary = computed(() => {
  const f = filters.value
  const parts: string[] = []
  if (f.deviceId) {
    const d = devices.value.find((item) => item.deviceInfoId === f.deviceId)
    parts.push(d?.deviceInfoName || '设备信息不可用')
  }
  if (f.plateNo) parts.push(`车牌「${f.plateNo}」`)
  if (f.gateId) parts.push(`车闸「${f.gateId}」`)
  if (f.direction) parts.push(directionText(f.direction))
  if (f.range?.[0]) parts.push(rangeLabel.value)
  return parts.length ? parts.join(' · ') : '全部条件'
})

function isKpiActive(key: string): boolean {
  return (key === 'in' || key === 'out') && searchModel.value.direction === key
}

const inCount = computed(() => passStats.value?.inCount ?? rows.value.filter((r) => r.direction === 'in').length)
const outCount = computed(() => passStats.value?.outCount ?? rows.value.filter((r) => r.direction === 'out').length)
const gateCount = computed(
  () => passStats.value?.gateCount ?? new Set(rows.value.map((r) => r.gateId).filter(Boolean)).size,
)

const kpis = computed(() => [
  {
    key: 'total',
    title: '过车记录',
    value: passStats.value?.total ?? total.value,
    desc: lastQueryAt.value ? `查询于 ${lastQueryAt.value}` : '尚未查询',
    icon: Van,
    iconColor: 'var(--el-color-primary)',
    clickable: false,
  },
  {
    key: 'in',
    title: '入场',
    value: inCount.value,
    desc: statsFromBackend.value ? '方向 = in · 点击筛选' : '当前页 · 方向 = in',
    icon: Van,
    iconColor: 'var(--el-color-success)',
    clickable: true,
  },
  {
    key: 'out',
    title: '出场',
    value: outCount.value,
    desc: statsFromBackend.value ? '方向 = out · 点击筛选' : '当前页 · 方向 = out',
    icon: Van,
    iconColor: 'var(--el-color-warning)',
    clickable: true,
  },
  {
    key: 'gate',
    title: '涉及车闸',
    value: gateCount.value,
    desc: statsFromBackend.value ? '筛选内去重车闸数' : '当前页去重车闸数',
    icon: Coin,
    iconColor: 'var(--el-color-info)',
    clickable: false,
  },
])

/** KPI 下钻：入场/出场卡点击即按对应方向筛选，再次点击同一卡取消方向筛选 */
function applyKpiDrill(key: string): void {
  const next = searchModel.value.direction === key ? '' : key
  searchModel.value.direction = next === 'in' || next === 'out' ? next : ''
  void refreshPassStats()
}

/** 日期补 00:00:00 / 23:59:59：ReSearch 的日期区间只给日期 */
function dayStart(value: string): string {
  return value.length === 10 ? `${value} 00:00:00` : value
}

function dayEnd(value: string): string {
  return value.length === 10 ? `${value} 23:59:59` : value
}

/** 后端时间统一成 'yyyy-MM-dd HH:mm:ss'（ISO / 空格分隔都兼容） */
function fmtTime(v: unknown): string {
  const s = String(v ?? '').replace('T', ' ')
  return s.length > 19 ? s.slice(0, 19) : s
}

/** 过车记录实体（/barrier/pass/page 行）→ 表格行 */
function toRow(item: Record<string, unknown>): VehicleRow {
  const time = fmtTime(item.deviceVehiclePassTime)
  const deviceId = String(item.deviceVehiclePassDeviceId ?? '')
  const gate = String(item.deviceVehiclePassGateId ?? '')
  return {
    rid: String(item.deviceVehiclePassId ?? `${deviceId}-${time}-${gate}-${item.deviceVehiclePassPlateNo ?? ''}`),
    plateNo: String(item.deviceVehiclePassPlateNo ?? ''),
    deviceId,
    gateId: gate,
    direction: String(item.deviceVehiclePassDirection ?? ''),
    time,
    vehicleType: String(item.deviceVehiclePassVehicleType ?? ''),
    photoUrl: String(item.deviceVehiclePassPhotoUrl ?? ''),
  }
}

async function loadDevices(): Promise<void> {
  try {
    const list = await deviceApi.listIndex()
    devices.value = Array.isArray(list) ? list : []
  } catch {
    devices.value = []
  }
}

/**
 * ReTable 远程 loader：分页拉取过车记录（后端 /barrier/pass/page，参数名 page/size）。
 * 筛选条件全部经 tableParams 下推（含车牌模糊匹配），页面不再做客户端过滤。
 */
async function loadPage({ page, pageSize }: ReTableLoadParams): Promise<RePageResult> {
  loading.value = true
  loadError.value = ''
  try {
    const res = await deviceApi.pageVehiclePasses({ ...tableParams.value, page, size: pageSize })
    const list = res.records ?? []
    rows.value = list.map(toRow)
    total.value = res.total ?? rows.value.length
    lastQueryAt.value = new Date().toLocaleTimeString('zh-CN', { hour12: false })
    void refreshPassStats()
    return { total: total.value, records: rows.value as unknown as Array<Record<string, unknown>> }
  } catch (e: unknown) {
    // 失败不清空上一次有效列表（仅置错误态）；仅当尚无成功数据时保持空表
    const hasPrev = rows.value.length > 0 || total.value > 0
    if (!hasPrev) {
      rows.value = []
      total.value = 0
    }
    loadError.value = errText(e)
    return { total: total.value, records: rows.value as unknown as Array<Record<string, unknown>> }
  } finally {
    loading.value = false
  }
}

/** 按当前筛选刷新统计卡（与分页同一套 tableParams）；旧后端未部署 stats 时回退当前页口径并明示 */
async function refreshPassStats(): Promise<void> {
  try {
    const s = await deviceApi.vehiclePassStats({ ...tableParams.value })
    if (!s) throw new Error('统计端点无返回')
    passStats.value = {
      total: Number(s.total ?? 0),
      inCount: Number(s.inCount ?? 0),
      outCount: Number(s.outCount ?? 0),
      gateCount: Number(s.gateCount ?? 0),
    }
    statsFromBackend.value = true
  } catch {
    passStats.value = null
    statsFromBackend.value = false
  }
}

/** 错误文本：优先业务原因，其次 HTTP 状态，最后原始消息；框架层已弹 toast 并清空 message 时用 code/status 兜底 */
function errText(e: unknown): string {
  const err = e as {
    message?: string
    code?: string
    name?: string
    response?: { status?: number; data?: { msg?: string; message?: string; code?: string } }
  }
  const data = err?.response?.data
  const status = err?.response?.status
  if (data?.msg || data?.message) return data.msg || data.message || ''
  if (status) return `请求失败（HTTP ${status}）`
  if (err?.message?.trim()) return err.message
  if (err?.code === 'ERR_NETWORK') return '网络异常或服务暂不可用，请稍后重试'
  if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') return '请求已取消'
  return '未知错误'
}

/* ==================== 从设备拉取过车记录 ==================== */
const pullVisible = ref(false)
const pullDeviceId = ref('')
const pullRange = ref<[string, string] | null>(null)
const pulling = ref(false)

/** Date → yyyy-MM-dd HH:mm:ss（与后端 parseTime 口径一致） */
function fmtDateTime(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

/** 导出文件时间戳：本地时区 `YYYY-MM-DDHHmmss`（与告警/门禁同口径） */
function exportStamp(d: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

/** 打开拉取弹窗：设备默认取当前筛选，时间默认最近 24 小时 */
function openPullDialog(): void {
  pullError.value = ''
  pullResult.value = ''
  pullDeviceId.value = String(filters.value.deviceId || '')
  const now = new Date()
  pullRange.value = [fmtDateTime(new Date(now.getTime() - 24 * 3600 * 1000)), fmtDateTime(now)]
  pullVisible.value = true
}

/** 确认拉取：走 /barrier/pass/pull，成功后回读过车列表 */
async function confirmPull(): Promise<void> {
  if (!pullDeviceId.value) {
    ElMessage.warning('请选择要拉取的车闸设备')
    return
  }
  if (!pullRange.value?.[0] || !pullRange.value?.[1]) {
    ElMessage.warning('请选择拉取时间范围')
    return
  }
  pulling.value = true
  pullError.value = ''
  pullResult.value = ''
  try {
    const count = await deviceApi.pullVehiclePasses(pullDeviceId.value, pullRange.value[0], pullRange.value[1])
    pullResult.value = `拉取完成：新增 ${Number(count ?? 0)} 条过车记录`
    ElMessage.success(pullResult.value)
    reloadPasses()
  } catch (e: unknown) {
    pullError.value = '拉取失败：' + errText(e)
    ElMessage.error(pullError.value)
  } finally {
    pulling.value = false
  }
}

/* ==================== 导出当前筛选（CSV） ==================== */

/** CSV 单元格转义：双引号包裹，内部引号翻倍 */
function csvCell(v: unknown): string {
  return `"${String(v ?? '').replace(/"/g, '""')}"`
}

/** 导出当前筛选的全量结果（CSV 带 BOM，方便 Excel 直接打开）；翻页拉取，不受前端分页限制 */
async function exportCsv(): Promise<void> {
  if (!total.value) {
    ElMessage.warning('当前没有可导出的过车记录')
    return
  }
  exporting.value = true
  exportProgress.value = 0
  try {
    const header = ['过车时间', '车牌号', '设备', '车闸 ID', '方向', '车辆类型', '抓拍']
    const size = 500
    const body: string[][] = []
    let page = 1
    let exported = 0
    for (;;) {
      const res = await deviceApi.pageVehiclePasses({ ...tableParams.value, page, size })
      const list = res.records ?? []
      if (!list.length) break
      for (const item of list) {
        const r = toRow(item)
        body.push([
          r.time,
          r.plateNo,
          deviceName(r.deviceId),
          r.gateId,
          directionText(r.direction),
          r.vehicleType,
          r.photoUrl,
        ])
      }
      exported += list.length
      exportProgress.value = exported
      // 少于整页说明已到末页；page 上限是防御，避免异常 total 导致死循环
      if (list.length < size || page >= 1000) break
      page += 1
    }
    const csv = [header, ...body].map((cols) => cols.map(csvCell).join(',')).join('\r\n')
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `过车记录_${exportStamp(new Date())}.csv`
    a.click()
    URL.revokeObjectURL(url)
    ElMessage.success(`已导出 ${exported} 条记录`)
  } catch (e: unknown) {
    ElMessage.error('导出失败：' + errText(e))
  } finally {
    exporting.value = false
    exportProgress.value = 0
  }
}

/** 实时订阅：socket 优先，轮询兜底刷新当前页 */
const realtime = useDeviceRealtime({
  onRefresh: () => { reloadPasses(); void refreshPassStats() },
  pollInterval: 30000,
})
watch(realtime.mode, (m) => { realtimeMode.value = m }, { immediate: true })

/* ==================== 登记过车（人工补录） ==================== */
const recordVisible = ref(false)
const recordSaving = ref(false)
const recordForm = reactive({ plateNo: '', deviceId: '', direction: 'in', time: '', gateId: '', vehicleType: '' })

/** 打开补录弹窗：设备 / 车闸 / 时间给默认值（时间=当前） */
function openRecordDialog(): void {
  recordForm.plateNo = ''
  recordForm.deviceId = String(filters.value.deviceId || '')
  recordForm.direction = 'in'
  recordForm.time = fmtDateTime(new Date())
  recordForm.gateId = String(filters.value.gateId || '')
  recordForm.vehicleType = ''
  recordVisible.value = true
}

/** 确认补录：POST /barrier/pass，成功后回读列表 */
async function confirmRecord(): Promise<void> {
  if (!recordForm.plateNo.trim()) {
    ElMessage.warning('请填写车牌号')
    return
  }
  if (!recordForm.deviceId) {
    ElMessage.warning('请选择车闸设备')
    return
  }
  recordSaving.value = true
  try {
    await deviceApi.recordVehiclePass({
      deviceVehiclePassPlateNo: recordForm.plateNo.trim(),
      deviceVehiclePassDeviceId: recordForm.deviceId,
      deviceVehiclePassDirection: recordForm.direction,
      deviceVehiclePassTime: recordForm.time || fmtDateTime(new Date()),
      deviceVehiclePassGateId: recordForm.gateId.trim(),
      deviceVehiclePassVehicleType: recordForm.vehicleType.trim(),
    })
    ElMessage.success('过车记录已登记')
    recordVisible.value = false
    // 登记成功后按新车牌定位：清 direction 后以 plateNo 命中新行，避免旧筛选把新行筛掉
    searchModel.value.direction = ''
    searchModel.value.plateNo = recordForm.plateNo.trim()
    void refreshPassStats()
  } catch (e: unknown) {
    ElMessage.error('登记失败：' + errText(e))
  } finally {
    recordSaving.value = false
  }
}

onMounted(() => {
  void loadDevices()
})
</script>

<style scoped>
.dvp {
  display: flex;
  flex-direction: column;
  gap: 8px;
  /* 外层间距交给宿主布局（参考设备资产），页面自己不再加内距 */
  padding: 0;
  min-height: 100%;
  color: var(--el-text-color-primary);
}

.dvp-kpis {
  flex: none;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: 8px;
}

.dvp-panel {
  /* 不画卡面：ReTable 自己就是一张卡，外面再套白底会变成两层边 */
  padding: 0;
  background: transparent;
  border: 0;
  border-radius: 0;
  box-shadow: none;
}
.dvp-panel--fill {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

/* 搜索条里的页面标题与口径（原面板标题行的内容） */
.rec-bar {
  display: inline-block;
  width: 4px;
  height: 14px;
  border-radius: 2px;
  background: var(--el-color-primary);
}
.rec-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  white-space: nowrap;
}
.rec-meta {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  white-space: nowrap;
}

/** 统计卡（入场/出场）可点击下钻：鼠标手型 + 焦点可见性（图标与颜色仍由 ReStatCard 提供） */
.dvp-kpi--clickable {
  cursor: pointer;
}
.dvp-kpi--clickable:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
}
.dvp-kpi--active {
  box-shadow: inset 0 0 0 2px var(--el-color-primary);
}
.dvp-filter-summary {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  margin-bottom: 8px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-lg, 12px);
  background: var(--el-bg-color);
}
.dvp-filter-summary__text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
}
.dvp-device {
  font-weight: 500;
}
.dvp-none {
  color: var(--el-text-color-placeholder);
}

/* 拉取弹窗表单：两行控件 + 一句口径说明 */
.dvp-pull {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dvp-pull__label {
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
}
.dvp-pull__hint {
  margin: 2px 0 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}
.dvp-pull__error { margin: 8px 0 0; font-size: 12px; color: var(--el-color-danger); }
.dvp-pull__ok { margin: 8px 0 0; font-size: 12px; color: var(--el-color-success); }
.dvp-realtime { color: var(--el-color-success); }

/* 抓拍图缩略图：点开大图预览，加载失败给占位 */
.dvp-photo {
  display: block;
  width: 44px;
  height: 32px;
  border-radius: 4px;
  cursor: zoom-in;
}
.dvp-photo-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 32px;
  font-size: 11px;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-light);
  border-radius: 4px;
}
</style>
