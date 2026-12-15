<template>
  <div class="dar">
    <!-- 概览指标 -->
    <section class="dar-kpis">
      <ReStatCard
        v-for="k in kpis"
        :key="k.key"
        size="compact"
        :title="k.title"
        :value="k.value"
        :desc="k.desc"
        :icon="k.icon"
        :icon-color="k.iconColor"
        :class="{ 'dar-kpi--clickable': k.clickable, 'dar-kpi--active': k.clickable && isAccessKpiActive(k.key) }"
        :tabindex="k.clickable ? 0 : undefined"
        :role="k.clickable ? 'button' : undefined"
        :aria-pressed="k.clickable ? isAccessKpiActive(k.key) : undefined"
        :aria-label="k.clickable ? `按${k.title}筛选` : undefined"
        @click="k.clickable && applyAccessKpiDrill(k.key)"
        @keyup.enter="k.clickable && applyAccessKpiDrill(k.key)"
      />
    </section>

    <!-- 门禁点位：选定单台设备时出现，可就地远程开门；未选/无门点时做显性引导，不静默消失 -->
    <section v-if="filters.deviceId && doors.length" class="dar-panel">
      <header class="dar-panel__head">
        <span class="dar-panel__bar" />
        <span>门禁点位</span>
        <span class="dar-panel__count">{{ doors.length }}</span>
        <span class="dar-panel__hint">{{ selectedDevice?.deviceInfoName || '设备信息不可用' }}</span>
        <div class="dar-panel__ops">
          <ReButton
            icon="RefreshRight"
            layout="square"
            tip="刷新点位状态"
            :loading="doorLoading"
            @click="loadDoors(filters.deviceId)"
          />
        </div>
      </header>
      <div class="dar-doors">
        <article v-for="door in doors" :key="door.deviceDoorNo" class="dar-door">
          <div class="dar-door__main">
            <span class="dar-door__icon"><el-icon><Lock /></el-icon></span>
            <div class="dar-door__text">
              <span class="dar-door__name">{{ door.deviceDoorName || `门 ${door.deviceDoorNo}` }}</span>
              <span class="dar-door__meta">
                门号 {{ door.deviceDoorNo }} · 本时段记录 {{ doorRecordCount(door) }} 条
              </span>
            </div>
          </div>
          <div class="dar-door__ops">
            <ReTag :type="doorStatusType(door.deviceDoorStatus)" size="small">
              {{ door.deviceDoorStatus || '未知' }}
            </ReTag>
            <ReButton
              icon="Unlock"
              :show-text="true"
              type="primary"
              :loading="unlocking === door.deviceDoorNo"
              @click="onUnlock(door)"
            >
              远程开门
            </ReButton>
          </div>
        </article>
      </div>
    </section>
    <section v-else-if="filters.deviceId" class="dar-panel dar-door-empty">
      <span class="dar-panel__hint">该设备暂无门点，请确认设备门点配置；记录列表不受影响。</span>
    </section>
    <section v-else-if="!accessDevices.length && !loading" class="dar-panel dar-door-empty">
      <span class="dar-panel__hint">台账暂无门禁设备，记录仍可按时间与关键词查询；补齐门禁设备后可在此远程开门。</span>
    </section>

    <!-- 门禁记录：筛选走 ReTable 自带 ReSearch，标题色条与口径信息都放进搜索条 -->
    <section class="dar-panel dar-panel--plain dar-panel--fill">
      <ReErrorBar v-if="loadError" :message="loadError" retryText="重试" @retry="query" />
      <div v-if="!searchVisible" class="dar-filter-summary">
        <span class="rec-bar" />
        <span class="dar-filter-summary__text">门禁记录 · {{ filterSummary }} · {{ filteredRows.length }} 条</span>
        <ReButton size="small" :show-text="true" @click="searchVisible = true">展开筛选</ReButton>
      </div>
      <p v-if="!loadError && truncatedHint" class="dar-limit-hint">
        时间窗内共有 {{ seriesTotal }} 条，本页仅加载 {{ rows.length }} 条，页面侧筛选结果可能不全；请缩小时间范围或选择单台设备后查询。
      </p>
      <p v-if="!loadError && !filteredRows.length" class="dar-empty-hint">
        所选条件下没有门禁记录；门禁默认只查今日，放宽时间或清空关键词后再查
      </p>

      <ReTable
        :data="tableData"
        :columns="columns"
        :search="searchConfig"
        v-model:search-model="searchModel"
        v-model:search-visible="searchVisible"
        table-id="device-access-records"
        row-key="rid"
        :loading="loading"
        empty-text="所选条件下没有门禁记录"
        :pagination="true"
        :page-size="20"
        :page-sizes="[10, 20, 50, 100]"
        :toolbar="false"
        :layout-table="{ fill: 'auto' }"
        style="width: 100%"
        @search="query"
        @search-reset="resetFilters"
      >
        <!-- 「搜索」左侧色条（原来的面板标题条） -->
        <template #search-title-prefix>
          <span class="rec-bar" />
        </template>
        <!-- 搜索条右侧：页面标题 + 条数 + 导出 -->
        <template #search-title-extra>
          <span class="rec-title">门禁记录</span>
          <span class="rec-meta">{{ filteredRows.length }} 条</span>
          <span v-if="realtimeMode" class="rec-meta dar-realtime" :data-mode="realtimeMode">{{ realtimeMode === 'socket' ? '实时' : '轮询' }}</span>
          <span v-if="loading && loadingProgress" class="rec-meta">拉取中 {{ loadingProgress }} 条</span>
          <ReButton
            icon="Download"
            size="small"
            :show-text="true"
            tip="导出当前筛选（CSV，全量）"
            :disabled="!filteredRows.length"
            :loading="exporting"
            @click="exportCsv"
          >
            {{ exporting && exportProgress ? `导出中 ${exportProgress} 条` : '导出 CSV' }}
          </ReButton>
        </template>
        <!-- 分页左侧：进 / 出、范围与查询时间 -->
        <template #pagination-extra>
          <span class="rec-meta">
            进 {{ inCount }} / 出 {{ outCount }} · {{ rangeLabel }}<template v-if="lastQueryAt"> · 查询于 {{ lastQueryAt }}</template>
          </span>
        </template>
        <template #col-photo="{ row }">
          <el-image
            v-if="row.photoUrl"
            :src="String(row.photoUrl)"
            :preview-src-list="[String(row.photoUrl)]"
            :preview-teleported="true"
            :hide-on-click-modal="true"
            fit="cover"
            class="dar-photo"
          >
            <template #error>
              <span class="dar-photo__none" title="抓拍加载失败">
                <el-icon><Picture /></el-icon>
              </span>
            </template>
          </el-image>
          <span v-else class="dar-photo__none" title="厂商未回传抓拍">
            <el-icon><Picture /></el-icon>
          </span>
        </template>
        <template #col-time="{ row }">
          <span class="dar-mono">{{ row.time }}</span>
        </template>
        <template #col-device="{ row }">
          <span class="dar-device" :title="row.deviceId">{{ row.deviceName }}</span>
        </template>
        <template #col-direction="{ row }">
          <ReTag
            :type="row.direction === 'in' ? 'primary' : row.direction === 'out' ? 'warning' : 'info'"
            size="small"
            effect="plain"
          >
            {{ row.directionLabel }}
          </ReTag>
        </template>
        <template #col-eventType="{ row }">
          <ReTag :type="row.abnormal ? 'danger' : 'success'" size="small">
            {{ row.eventType || '—' }}
          </ReTag>
        </template>
        <template #col-verdict="{ row }">
          <span :class="['dar-verdict', row.abnormal ? 'is-bad' : 'is-ok']">
            {{ row.abnormal ? '异常' : '正常通行' }}
          </span>
        </template>
      </ReTable>
    </section>
  </div>
</template>

<script setup lang="ts">
/**
 * 门禁记录 —— 门禁/门口机设备的通行记录与远程开门。
 *
 * 记录读时序存储（`/api/device/series/access`）：门禁抽取任务与 webhook 推送
 * 落库的同时写一份时序点（key=卡号或人员，value=事件类型，extra 带门点/方向/抓拍），
 * 因此这里查的是「已落库的记录」，不再逐台实时向设备侧拉。
 * 远程开门仍走 `/api/device/access/unlock`。
 * 事件类型由厂商自由文本给出，这里按关键字归一成「正常通行 / 异常」两档做统计与筛选。
 *
 * @author CH
 * @since 4.0.0.42
 */
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { message } from '@repo/core'
import { ElMessage } from 'element-plus'
import { CircleCheck, Lock, Picture, Tickets, Warning } from '@element-plus/icons-vue'

import ReButton from '@repo/ui/re-button'
import ReStatCard from '@repo/ui/re-stat-card'
import ReTable from '@repo/ui/re-table'
import type { ReTableColumn, ReTableSearchConfig } from '@repo/ui/re-table'
import ReTag from '@repo/ui/re-tag'

import deviceApi from '../api/deviceApi'
import { TIME_SHORTCUTS } from '../constants/timeShortcuts'
import { useDeviceRealtime } from '../composables/useDeviceRealtime'
import type { DeviceCategory, DeviceDoor, DeviceInfo, DeviceSeriesPoint } from '../types/device'
import type { DirectionKey } from '../utils/accessDirection'
import { directionOf } from '../utils/accessDirection'

/** 门禁相关设备类别：门禁一体机 / 门口机 */
const ACCESS_CATEGORIES: DeviceCategory[] = ['accessControl', 'intercom']

/** 异常关键字：命中即判为异常通行（厂商事件名不统一，这里做归一） */
const ABNORMAL_KEYWORDS = [
  '失败',
  '拒绝',
  '非法',
  '强行',
  '胁迫',
  '超时',
  '异常',
  '报警',
  'denied',
  'fail',
  'forced',
  'alarm',
]

/**
 * 方向档位：门禁记录天生带方向（进 / 出）。
 *
 * 取值归一与「进/出/未标注」口径放在 @/utils/accessDirection，设备详情
 * 「门禁」页签复用同一份，避免两处映射不一致。
 */

/** 表格行（记录 + 归一后的展示字段） */
interface AccessRow {
  rid: string
  time: string
  deviceId: string
  deviceName: string
  doorName: string
  userName: string
  cardNo: string
  eventType: string
  abnormal: boolean
  /** 方向归一档位：in / out / unknown */
  direction: DirectionKey
  /** 方向展示文案（未知时回显厂商原值） */
  directionLabel: string
  /** 抓拍照片地址 */
  photoUrl: string
}

const rows = ref<AccessRow[]>([])
const loading = ref(false)
const loadError = ref('')
const lastQueryAt = ref('')
/** 搜索区显隐由页面持有：折叠时常驻摘要条，避免筛选状态不可见 */
const searchVisible = ref(true)
/** 时间窗内的全量记录数（/series/count，不受页面侧方向/结果过滤影响） */
const seriesTotal = ref(0)
/** 导出进行中（全量翻页拉取） */
const exporting = ref(false)
const exportProgress = ref(0)
/** 列表拉取进度：整窗分页拉取时显示已拉条数 */
const loadingProgress = ref(0)
/** 实时状态（socket 已连 / 轮询兜底）：工具条直接显形，避免只剩「查询于」时刻 */
const realtimeMode = ref<'socket' | 'polling' | ''>('')
const doorHintVisible = ref(false)

const allDevices = ref<DeviceInfo[]>([])
const doors = ref<DeviceDoor[]>([])
const doorLoading = ref(false)
const unlocking = ref(0)

const filters = reactive<{
  deviceId: string
  range: [string, string] | null
  eventType: string
  verdict: string
  direction: string
  keyword: string
}>({
  deviceId: '',
  range: null,
  eventType: '',
  verdict: 'all',
  direction: 'all',
  keyword: '',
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
filters.deviceId = queryValue('deviceId')
filters.eventType = queryValue('eventType')
filters.verdict = queryValue('verdict') || 'all'
filters.direction = queryValue('direction') || 'all'
filters.keyword = queryValue('keyword')
{
  const start = queryValue('start')
  const end = queryValue('end')
  if (start && end) filters.range = [start, end]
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
    setOrDel('deviceId', filters.deviceId)
    setOrDel('eventType', filters.eventType)
    setOrDel('verdict', filters.verdict !== 'all' ? filters.verdict : '')
    setOrDel('direction', filters.direction !== 'all' ? filters.direction : '')
    setOrDel('keyword', filters.keyword.trim())
    setOrDel('start', filters.range?.[0] ?? '')
    setOrDel('end', filters.range?.[1] ?? '')
    const qs = params.toString()
    url.hash = `${hash.slice(0, q >= 0 ? q : hash.length)}${qs ? `?${qs}` : ''}`
    window.history.replaceState(window.history.state, '', url.href)
  } catch {
    // URL 写失败不影响页面功能
  }
}
watch(filters, () => syncQuery(), { deep: true })

/**
 * ReSearch 的筛选值 ↔ 页面 filters 的双向桥。
 *
 * <p>筛选逻辑（分段计数、区间文案、关键词匹配）都读 filters，不想为了换控件再抄一份；
 * 这里只做键名映射，ReTable 改动模型时写回 filters。</p>
 */
const searchModel = computed<Record<string, unknown>>({
  get: () => ({
    deviceId: filters.deviceId,
    range: filters.range,
    eventType: filters.eventType,
    direction: filters.direction,
    verdict: filters.verdict,
    keyword: filters.keyword,
  }),
  set: (value) => {
    filters.deviceId = String(value.deviceId ?? '')
    filters.range = (value.range as [string, string] | null) ?? null
    filters.eventType = String(value.eventType ?? '')
    filters.direction = String(value.direction ?? 'all')
    filters.verdict = String(value.verdict ?? 'all')
    filters.keyword = String(value.keyword ?? '')
  },
})

/** 内置搜索区：设备 / 时间走时序查询，事件 / 方向 / 结果 / 关键词在页面侧过滤（关键词排前并解除折叠，保证默认可见） */
const searchConfig = computed<ReTableSearchConfig>(() => ({
  title: '筛选',
  max: 0,
  filters: [
    { key: 'keyword', label: '关键词', type: 'input', placeholder: '人员 / 卡号 / 门' },
    {
      key: 'deviceId',
      label: '设备',
      type: 'select',
      placeholder: '全部门禁设备',
      options: deviceOptions.value,
    },
    { key: 'eventType', label: '事件', type: 'select', placeholder: '全部事件', options: eventTypeOptions.value },
    {
      key: 'direction',
      label: '方向',
      type: 'select',
      placeholder: '全部方向',
      options: [
        { label: '全部方向', value: 'all' },
        { label: '进', value: 'in' },
        { label: '出', value: 'out' },
        { label: '未标注', value: 'unknown' },
      ],
    },
    {
      key: 'verdict',
      label: '结果',
      type: 'select',
      placeholder: '全部结果',
      options: [
        { label: '全部结果', value: 'all' },
        { label: '正常通行', value: 'ok' },
        { label: '异常', value: 'bad' },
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

/** 门禁类设备（含带门点的设备，避免类别没配上就查不了） */
const accessDevices = computed(() =>
  allDevices.value.filter(
    (d) => ACCESS_CATEGORIES.includes(d.deviceInfoCategory) || (d.doors?.length ?? 0) > 0,
  ),
)

const selectedDevice = computed(() =>
  allDevices.value.find((d) => d.deviceInfoId === filters.deviceId),
)

const deviceOptions = computed(() =>
  accessDevices.value.map((d) => ({
    value: d.deviceInfoId,
    label: `${d.deviceInfoName}${d.deviceInfoOnline ? '' : '（离线）'}`,
  })),
)

/** 事件类型下拉：取本次已拉到的记录里的类型，避免写死厂商文案 */
const eventTypeOptions = computed(() => {
  const set = new Set<string>()
  rows.value.forEach((r) => {
    if (r.eventType) set.add(r.eventType)
  })
  return [...set].sort().map((t) => ({ value: t, label: t }))
})

/**
 * 分段计数口径：先套上除「方向 / 结果」以外的筛选，
 * 这样两排分片的计数只看其它条件，不会自己把自己筛没。
 */
/**
 * 页面侧过滤谓词（事件类型 / 关键词 / 方向 / 结果），展示与导出共用一套口径。
 *
 * <p>设备与时间窗在时序查询参数里下推；时序引擎不支持的条件在这里过滤。</p>
 */
function matchFilters(r: AccessRow): boolean {
  const kw = filters.keyword.trim().toLowerCase()
  if (filters.eventType && r.eventType !== filters.eventType) return false
  if (
    kw &&
    ![r.userName, r.cardNo, r.doorName, r.deviceName, r.eventType]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(kw))
  )
    return false
  if (filters.direction !== 'all' && r.direction !== filters.direction) return false
  if (filters.verdict === 'ok' && r.abnormal) return false
  if (filters.verdict === 'bad' && !r.abnormal) return false
  return true
}

const filteredRows = computed(() => rows.value.filter(matchFilters))

const okCount = computed(() => filteredRows.value.filter((r) => !r.abnormal).length)
const badCount = computed(() => filteredRows.value.filter((r) => r.abnormal).length)
/** 方向计数：只统计设备侧明确回传了方向的记录 */
const inCount = computed(() => filteredRows.value.filter((r) => r.direction === 'in').length)
const outCount = computed(() => filteredRows.value.filter((r) => r.direction === 'out').length)

const rangeLabel = computed(() => {
  const [start, end] = effectiveRange()
  if (filters.range?.[0] && filters.range?.[1]) return `${start.slice(5)} ~ ${end.slice(5)}`
  return `${start.slice(5)} ~ ${end.slice(11)}（今日全天）`
})

/** 折叠态摘要：搜索收起时仍能看到当前生效的页面侧筛选，避免「看不见条件」误读 */
const filterSummary = computed(() => {
  const parts: string[] = [rangeLabel.value]
  if (filters.deviceId) parts.push(selectedDevice.value?.deviceInfoName || '设备信息不可用')
  if (filters.keyword.trim()) parts.push(`关键词「${filters.keyword.trim()}」`)
  if (filters.eventType) parts.push(`事件 ${filters.eventType}`)
  if (filters.direction !== 'all') {
    parts.push(filters.direction === 'in' ? '进' : filters.direction === 'out' ? '出' : '未标注')
  }
  if (filters.verdict !== 'all') parts.push(filters.verdict === 'ok' ? '正常通行' : '异常')
  return parts.join(' · ')
})

/** 列表只加载最近 1000 条（时序接口 limit），全量计数更大时页面侧筛选可能不全，必须显式提示 */
const truncatedHint = computed(() => seriesTotal.value > rows.value.length && rows.value.length >= 1000)

function isAccessKpiActive(key: string): boolean {
  if (key === 'ok') return filters.verdict === 'ok'
  if (key === 'bad') return filters.verdict === 'bad'
  return false
}

const kpis = computed(() => [
  {
    key: 'devices',
    title: '门禁设备',
    value: accessDevices.value.length,
    desc: `在线 ${accessDevices.value.filter((d) => d.deviceInfoOnline).length} 台`,
    icon: Lock,
    iconColor: 'var(--el-color-primary)',
    clickable: false,
  },
  {
    key: 'records',
    title: '时间窗记录',
    value: seriesTotal.value,
    desc: `时间窗 ${rangeLabel.value} · 不含方向/结果筛选`,
    icon: Tickets,
    iconColor: 'var(--el-color-info)',
    clickable: false,
  },
  {
    key: 'ok',
    title: '正常通行',
    value: okCount.value,
    desc: '当前筛选 · 点击筛选正常',
    icon: CircleCheck,
    iconColor: 'var(--el-color-success)',
    clickable: true,
  },
  {
    key: 'bad',
    title: '异常事件',
    value: badCount.value,
    desc: '当前筛选 · 点击筛选异常',
    icon: Warning,
    iconColor: 'var(--el-color-danger)',
    clickable: true,
  },
])

/** KPI 下钻：统计卡点击即按结果筛选，再次点击同一卡取消结果筛选 */
function applyAccessKpiDrill(key: string): void {
  if (key === 'ok') {
    filters.verdict = filters.verdict === 'ok' ? 'all' : 'ok'
  } else if (key === 'bad') {
    filters.verdict = filters.verdict === 'bad' ? 'all' : 'bad'
  }
}

const columns: ReTableColumn[] = [
  { prop: 'photoUrl', label: '抓拍', width: 76, slot: 'photo', align: 'center' },
  { prop: 'time', label: '时间', width: 170, slot: 'time' },
  { prop: 'deviceName', label: '设备', minWidth: 160, slot: 'device', showOverflowTooltip: true },
  { prop: 'doorName', label: '门 / 点位', minWidth: 130, showOverflowTooltip: true },
  { prop: 'directionLabel', label: '方向', width: 88, slot: 'direction', align: 'center' },
  { prop: 'userName', label: '人员', width: 120, showOverflowTooltip: true },
  { prop: 'cardNo', label: '卡号', minWidth: 130, showOverflowTooltip: true },
  { prop: 'eventType', label: '事件', width: 150, slot: 'eventType' },
  { prop: 'abnormal', label: '结果', width: 110, slot: 'verdict' },
]
const tableData = computed(() => filteredRows.value as unknown as Record<string, unknown>[])

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

function fmtLocal(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

function defaultRange(): [string, string] {
  const end = new Date()
  const start = new Date(end.getFullYear(), end.getMonth(), end.getDate(), 0, 0, 0)
  return [fmtLocal(start), fmtLocal(end)]
}

/** 查询用的时间区间：没选就用「今日」；ReSearch 的日期区间只给日期，这里补时分秒 */
function effectiveRange(): [string, string] {
  const r = filters.range
  if (r && r[0] && r[1]) return [dayStart(r[0]), dayEnd(r[1])]
  return defaultRange()
}

/** 导出文件时间戳：本地时区 `YYYY-MM-DDHHmmss`（与过车/告警同口径，此前误删横线导致形如 `2026-12-01100815`） */
function exportStamp(d: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

/** 日期补 00:00:00 */
function dayStart(value: string): string {
  return value.length === 10 ? `${value} 00:00:00` : value
}

/** 日期补 23:59:59 */
function dayEnd(value: string): string {
  return value.length === 10 ? `${value} 23:59:59` : value
}

/** 后端给的时间可能是 ISO，也可能是 'yyyy-MM-dd HH:mm:ss'，统一成后者 */
function fmtTime(v: unknown): string {
  const s = String(v ?? '').replace('T', ' ')
  return s.length > 19 ? s.slice(0, 19) : s
}

function isAbnormal(type?: string): boolean {
  const t = (type || '').toLowerCase()
  return ABNORMAL_KEYWORDS.some((k) => t.includes(k.toLowerCase()))
}

function errText(e: unknown): string {
  return (e as { msg?: string })?.msg || (e instanceof Error ? e.message : String(e))
}

/**
 * 时序点 → 表格行。
 *
 * <p>时序口径：key=卡号（无卡号时是人员姓名）、value=事件类型；
 * 门点/方向/抓拍在 extra 里。</p>
 *
 * @param point 时序点
 * @returns 表格行
 */
function toRow(point: DeviceSeriesPoint): AccessRow {
  const extra = point.extra || {}
  const device = allDevices.value.find((d) => d.deviceInfoId === point.deviceId)
  const doorId = String(extra.doorId ?? point.channel ?? '')
  const door = (device?.doors || []).find((d) => String(d.deviceDoorNo) === doorId)
  const time = fmtTime(point.time)
  const cardNo = String(extra.cardNo ?? '') || (point.key === 'unknown' ? '' : point.key)
  const userName = String(extra.userName ?? point.name ?? '') || (point.key === 'unknown' ? '—' : point.key)
  const dir = directionOf(extra.direction)
  return {
    rid: `${point.deviceId}-${time}-${doorId}-${cardNo}`,
    time,
    deviceId: point.deviceId,
    // 名称取不到时不拿裸 ID 冒名（全局口径：UI 只显示业务名称）；原始 ID 在模板 tooltip 里
    deviceName: device?.deviceInfoName || (point.deviceId ? '设备信息不可用' : '—'),
    doorName: door?.deviceDoorName || (doorId ? `门 ${doorId}` : '—'),
    userName,
    cardNo: cardNo || '—',
    eventType: String(point.value ?? ''),
    abnormal: isAbnormal(String(point.value ?? '')),
    direction: dir.key,
    directionLabel: dir.label,
    photoUrl: String(extra.photoUrl ?? '') || '',
  }
}

async function loadDevices(): Promise<void> {
  try {
    allDevices.value = ((await deviceApi.list()) as DeviceInfo[]) || []
  } catch (e: unknown) {
    allDevices.value = []
    ElMessage.error(`设备列表加载失败：${errText(e)}`)
  }
}

async function loadDoors(deviceId?: string): Promise<void> {
  if (!deviceId) {
    doors.value = []
    return
  }
  doorLoading.value = true
  try {
    const detail = (await deviceApi.get(deviceId)) as DeviceInfo
    doors.value = detail?.doors?.length ? detail.doors : selectedDevice.value?.doors || []
  } catch {
    doors.value = selectedDevice.value?.doors || []
  } finally {
    doorLoading.value = false
  }
}

/**
 * 拉取记录：列表走时序存储（key=卡号或人员，value=事件类型，extra 带门点/方向/抓拍），
 * 记录条数 KPI 走 /series/count（时间窗全量计数，不受页面侧过滤影响）。
 * 整窗按时间升序分页拉全（单轮 5000 = 后端上限），再在页面侧过滤，避免 >1000 条时漏查；
 * 拉取中用 loadingProgress 显形已拉条数，拉全后截断提示自动消失。
 */
async function query(): Promise<void> {
  loading.value = true
  loadError.value = ''
  loadingProgress.value = 0
  const seq = ++querySeq
  try {
    const [start, end] = effectiveRange()
    const count = await deviceApi.seriesCount({
      category: 'access',
      deviceId: filters.deviceId || undefined,
      start,
      end,
    })
    if (seq !== querySeq) return
    seriesTotal.value = Number(count ?? 0)
    const collected: AccessRow[] = []
    let cursor = start
    let rounds = 0
    for (;;) {
      if (++rounds > 200) break
      const list = await deviceApi.queryAccessSeries({
        deviceId: filters.deviceId || undefined,
        start: cursor,
        end,
        limit: 5000,
        order: 'asc',
      })
      if (seq !== querySeq) return
      if (!list?.length) break
      for (const point of list) collected.push(toRow(point))
      loadingProgress.value = collected.length
      if (list.length < 5000) break
      cursor = nextSecond(fmtTime(list[list.length - 1].time))
      if (cursor >= end) break
    }
    if (seq !== querySeq) return
    rows.value = collected.reverse()
    lastQueryAt.value = new Date().toLocaleTimeString()
  } catch (e: unknown) {
    // 失败保留上一次有效列表，仅在错误条上显形（无成功数据时仍为空表）
    loadError.value = errText(e)
  } finally {
    if (seq === querySeq) {
      loading.value = false
      loadingProgress.value = 0
    }
  }
}
let querySeq = 0

async function onUnlock(door: DeviceDoor): Promise<void> {
  if (!filters.deviceId) return
  const label = door.deviceDoorName || `门 ${door.deviceDoorNo}`
  try {
    await message.confirm(`确认远程开启「${label}」？`, '远程开门确认', '远程开门', '取消', 'warning')
  } catch {
    return
  }
  unlocking.value = door.deviceDoorNo
  try {
    await deviceApi.unlock(filters.deviceId, door.deviceDoorNo)
    ElMessage.success(`已向「${label}」下发开门指令`)
    // 开门动作通常几秒内落一条记录，稍后自动回读一次
    setTimeout(() => void query(), 1500)
  } catch (e: unknown) {
    ElMessage.error(`开门失败：${errText(e)}`)
  } finally {
    unlocking.value = 0
  }
}

function doorRecordCount(door: DeviceDoor): number {
  return rows.value.filter((r) => r.doorName === (door.deviceDoorName || `门 ${door.deviceDoorNo}`)).length
}

function doorStatusType(status?: string): 'success' | 'warning' | 'danger' | 'info' {
  const s = (status || '').toLowerCase()
  if (['open', 'normal', 'online', 'idle', 'closed'].includes(s)) return 'success'
  if (['alarm', 'forced', 'held'].includes(s)) return 'danger'
  if (['offline', 'unknown'].includes(s)) return 'warning'
  return 'info'
}

function csvCell(v: unknown): string {
  return `"${String(v ?? '').replace(/"/g, '""')}"`
}

/** 时间 +1 秒：导出翻页的游标推进（时序接口无游标，按时间窗升序推进 start） */
function nextSecond(t: string): string {
  const d = new Date(t.replace(' ', 'T'))
  d.setSeconds(d.getSeconds() + 1)
  return fmtLocal(d)
}

/**
 * 导出当前筛选的全量结果（CSV 带 BOM，方便 Excel 直接打开）。
 *
 * <p>时序接口无游标分页，按「升序 + start 推进到本轮末点之后一秒」翻页拉取
 * （单轮 5000 条 = 后端 MAX_LIMIT；同一秒的多条记录会在同一轮内取全）。
 * 事件类型 / 关键词 / 方向 / 结果仍按页面过滤口径（matchFilters）应用。</p>
 */
async function exportCsv(): Promise<void> {
  exporting.value = true
  exportProgress.value = 0
  try {
    const [start, end] = effectiveRange()
    const header = ['时间', '设备', '门/点位', '方向', '人员', '卡号', '事件', '结果', '抓拍']
    const body: string[][] = []
    let cursor = start
    let truncated = false
    let rounds = 0
    for (;;) {
      // 防御上限：200 轮 × 5000 条，避免异常数据导致无限翻页
      if (++rounds > 200) {
        truncated = true
        break
      }
      const list = await deviceApi.queryAccessSeries({
        deviceId: filters.deviceId || undefined,
        start: cursor,
        end,
        limit: 5000,
        order: 'asc',
      })
      if (!list?.length) break
      exportProgress.value += list.length
      for (const point of list) {
        const r = toRow(point)
        if (!matchFilters(r)) continue
        body.push([
          r.time,
          r.deviceName,
          r.doorName,
          r.directionLabel,
          r.userName,
          r.cardNo,
          r.eventType,
          r.abnormal ? '异常' : '正常通行',
          r.photoUrl,
        ])
      }
      // 少于单轮上限说明整窗已取完；游标按本批末点时间 +1s 前进，避免重复
      if (list.length < 5000) break
      cursor = nextSecond(fmtTime(list[list.length - 1].time))
      if (cursor >= end) break
    }
    if (!body.length) {
      ElMessage.warning('当前筛选条件下没有可导出的门禁记录')
      return
    }
    const csv = [header, ...body].map((cols) => cols.map(csvCell).join(',')).join('\r\n')
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `门禁记录_${exportStamp(new Date())}.csv`
    a.click()
    URL.revokeObjectURL(url)
    ElMessage.success(`已导出 ${body.length} 条记录${truncated ? '（数据量过大，已截断）' : ''}`)
  } catch (e: unknown) {
    ElMessage.error('导出失败：' + errText(e))
  } finally {
    exporting.value = false
    exportProgress.value = 0
  }
}

/** 重置筛选：回到「全部门禁设备 + 今日」（设备变化由 watch 触发重查） */
function resetFilters(): void {
  filters.deviceId = ''
  filters.range = null
  filters.eventType = ''
  filters.verdict = 'all'
  filters.direction = 'all'
  filters.keyword = ''
  loadError.value = ''
}

/** 实时订阅：socket 优先，轮询兜底刷新当前窗 */
const realtime = useDeviceRealtime({
  onRefresh: () => void query(),
  pollInterval: 30000,
})
watch(realtime.mode, (m) => { realtimeMode.value = m }, { immediate: true })

/** 切换设备：点位跟着刷新，记录也重查（记录本来就是按设备取的） */
watch(
  () => filters.deviceId,
  (id) => {
    void loadDoors(id)
    void query()
  },
)

onMounted(async () => {
  await loadDevices()
  await query()
})
</script>

<style scoped>
.dar {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 100%;
  color: var(--el-text-color-primary);
}

.dar-kpis {
  flex: none;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: 8px;
}

.dar-panel {
  padding: 10px 12px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-xl, 16px);
  box-shadow: var(--el-box-shadow-light, var(--shadow-sm));
}
.dar-panel--fill {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
/* 表格面板不画卡面：ReTable 自己就是一张卡，外面再套白底会变成两层边 */
.dar-panel--plain {
  padding: 0;
  background: transparent;
  border: 0;
  border-radius: 0;
  box-shadow: none;
}
.dar-panel__head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.dar-panel__bar {
  width: 6px;
  height: 15px;
  border-radius: 999px;
  background: var(--el-color-primary);
}
.dar-panel__count {
  font-size: 12px;
  font-weight: 400;
  color: var(--el-text-color-secondary);
}
.dar-panel__hint {
  font-size: 12px;
  font-weight: 400;
  color: var(--el-text-color-secondary);
}
.dar-panel__ops {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 6px;
}
.dar-door-empty {
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
}
.dar-empty-hint {
  margin: 0 0 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.dar-kpi--clickable {
  cursor: pointer;
}
.dar-kpi--clickable:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
}
.dar-kpi--active {
  box-shadow: inset 0 0 0 2px var(--el-color-primary);
}
.dar-filter-summary {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  margin: 0 0 8px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-lg, 12px);
  background: var(--el-bg-color);
}
.dar-filter-summary__text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
}
.dar-limit-hint {
  margin: 0 0 8px;
  padding: 8px 12px;
  border: 1px solid var(--el-color-warning-light-7);
  border-radius: var(--el-radius-lg, 12px);
  background: var(--el-color-warning-light-9);
  color: var(--el-text-color-regular);
  font-size: 12.5px;
  line-height: 1.6;
}

/* 搜索条里的页面标题与口径（原记录面板标题行的内容） */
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
.dar-realtime { color: var(--el-color-success); }

.dar-doors {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: 12px;
}
.dar-door {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border-radius: var(--el-radius-lg, 12px);
  border: 1px solid var(--el-border-color-lighter);
  background: color-mix(in srgb, var(--el-text-color-primary) 2.5%, transparent);
  transition: box-shadow 0.16s ease, border-color 0.16s ease;
}
.dar-door:hover {
  border-color: var(--el-color-primary-light-7);
  box-shadow: var(--el-box-shadow-light);
}
.dar-door__main {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.dar-door__icon {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  flex: none;
  border-radius: 12px;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
.dar-door__text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.dar-door__name {
  font-size: 13.5px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dar-door__meta {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.dar-door__ops {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.dar-mono {
  font-family: var(--el-font-family-mono, ui-monospace, SFMono-Regular, Consolas, monospace);
  font-variant-numeric: tabular-nums;
  font-size: 12.5px;
}
/* 抓拍缩略图：点开看大图（preview-teleported 避免被表格裁剪） */
.dar-photo {
  width: 48px;
  height: 36px;
  border-radius: 6px;
  border: 1px solid var(--el-border-color-lighter);
  overflow: hidden;
  background: color-mix(in srgb, var(--el-text-color-primary) 4%, transparent);
  cursor: zoom-in;
  display: block;
  margin: 0 auto;
}
.dar-photo__none {
  display: grid;
  place-items: center;
  width: 48px;
  height: 36px;
  margin: 0 auto;
  border-radius: 6px;
  border: 1px dashed var(--el-border-color);
  color: var(--el-text-color-placeholder);
  font-size: 15px;
}
.dar-device {
  font-size: 13px;
}
.dar-verdict {
  font-size: 12.5px;
  font-weight: 600;
}
.dar-verdict.is-ok {
  color: var(--el-color-success);
}
.dar-verdict.is-bad {
  color: var(--el-color-danger);
}
</style>
