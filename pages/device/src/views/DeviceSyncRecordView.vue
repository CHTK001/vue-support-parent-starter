<template>
  <div class="dsr">
    <!-- ==================== 顶部：这是什么 + 刷新 ==================== -->
    <header class="dsr-top">
      <div class="dsr-top__main">
        <span class="dsr-top__bar" />
        <h2 class="dsr-top__title">同步记录</h2>
        <span class="dsr-top__count">{{ total }}</span>
        <span class="dsr-top__scope">{{ mode === 'records' ? '每次拉取 / 写回一行' : '写回失败的设备待重试清单' }}</span>
      </div>
      <div class="dsr-top__ops">
        <span v-if="lastQueryAt" class="dsr-top__at">查询于 {{ lastQueryAt }}</span>
        <el-select v-model="autoRefreshSeconds" class="dsr-auto" size="small" title="自动刷新间隔" @change="onAutoRefreshChange">
          <ReOption label="手动刷新" :value="0" />
          <ReOption label="每 10 秒" :value="10" />
          <ReOption label="每 30 秒" :value="30" />
          <ReOption label="每 60 秒" :value="60" />
        </el-select>
        <ReButton icon="RefreshRight" layout="square" size="small" tip="重新拉取" :loading="loading" @click="query" />
      </div>
    </header>

    <!-- ==================== 概览：四张卡只回答四个问题 ==================== -->
    <section class="dsr-kpis">
      <ReStatCard
        v-for="k in kpis"
        :key="k.key"
        class="dsr-kpi"
        :class="{ 'is-active': activeKpi === k.key }"
        size="compact"
        :title="k.title"
        :value="k.value"
        :desc="k.desc"
        :icon="k.icon"
        :icon-color="k.iconColor"
        @click="onKpiClick(k.key)"
      />
    </section>

    <!-- ==================== 生命周期回调：清单 + 手工重放 ==================== -->
    <section class="dsr-cb">
      <header class="dsr-cb__head">
        <span class="dsr-cb__title">生命周期回调</span>
        <span class="dsr-cb__meta">已注册 {{ callbacks.length }} 个 · {{ cbOpen ? '点击收起' : '点击展开清单与重放' }}</span>
        <span class="dsr-grow" />
        <ReButton link type="primary" size="small" @click="cbOpen = !cbOpen">{{ cbOpen ? '收起' : '展开' }}</ReButton>
        <ReButton icon="RefreshRight" layout="square" size="small" tip="刷新回调清单" :loading="cbLoading"
          @click="loadCallbacks" />
      </header>
      <div v-if="cbOpen" class="dsr-cb__body">
        <div class="dsr-cb__list">
          <span class="dsr-cb__label">已注册回调</span>
          <template v-if="callbacks.length">
            <ReTag v-for="c in callbacks" :key="c" size="small" effect="plain">{{ c }}</ReTag>
          </template>
          <span v-else class="dsr-cb__muted">暂无（点右侧刷新按钮拉取）</span>
        </div>
        <el-form class="dsr-cb__form" label-width="84px" size="small">
          <div class="dsr-cb__grid">
            <ReFormItem label="事件类型">
              <el-select v-model="cbForm.eventType" filterable allow-create default-first-option
                placeholder="如 ALARM_RECEIVED">
                <ReOption v-for="t in EVENT_TYPE_OPTIONS" :key="t" :label="t" :value="t" />
              </el-select>
            </ReFormItem>
            <ReFormItem label="阶段">
              <el-select v-model="cbForm.phase">
                <ReOption label="SUCCESS" value="SUCCESS" />
                <ReOption label="FAILED" value="FAILED" />
              </el-select>
            </ReFormItem>
            <ReFormItem label="设备 ID">
              <el-input v-model="cbForm.deviceId" placeholder="可空" clearable />
            </ReFormItem>
            <ReFormItem label="厂商">
              <el-select v-model="cbForm.vendor" clearable filterable placeholder="可空">
                <ReOption v-for="v in vendorOptions" :key="v.value" :label="v.label" :value="v.value" />
              </el-select>
            </ReFormItem>
          </div>
          <ReFormItem label="负载 JSON">
            <el-input v-model="cbForm.payload" type="textarea" :rows="3" placeholder='如 {"channelId":1}，可空' />
          </ReFormItem>
          <ReFormItem v-if="cbForm.phase === 'FAILED'" label="失败原因">
            <el-input v-model="cbForm.error" placeholder="phase=FAILED 时下发给回调的 error，可空" clearable />
          </ReFormItem>
        </el-form>
        <div class="dsr-cb__ops">
          <span class="dsr-cb__muted">向全部已注册回调重放这条事件（联调 / 失败补发），逐回调返回执行结果。</span>
          <span class="dsr-grow" />
          <ReButton size="small" type="primary" :loading="cbDispatching" @click="dispatchCallback">重放事件</ReButton>
        </div>
        <ReTable
          v-if="cbResults.length"
          :data="cbResultRows"
          :columns="cbResultColumns"
          :pagination="false"
          :toolbar="false"
          :virtual-scroll="true"
          :layout-table="{ fill: false, height: 220 }"
          :settings="{ border: true, size: 'small' }"
          row-key="callback"
          table-id="device-sync-callback-results"
          empty-text="暂无回调结果"
        >
          <template #col-ok="{ row }">
            <ReTag :type="(row as unknown as DeviceCallbackResult).ok ? 'success' : 'danger'" size="small" effect="plain">
              {{ (row as unknown as DeviceCallbackResult).ok ? '成功' : '失败' }}
            </ReTag>
          </template>
          <template #col-elapsedMs="{ row }">{{ (row as unknown as DeviceCallbackResult).elapsedMs }}ms</template>
        </ReTable>
      </div>
    </section>

    <!-- ==================== 视图切换 + 筛选 ==================== -->
    <section class="dsr-bar">
      <div class="dsr-bar__row">
        <ReRadioGroup v-model="mode" size="small" @change="onModeChange" layout="el">
          <ReRadioButton value="records">执行记录</ReRadioButton>
          <ReRadioButton value="outbox">重试队列</ReRadioButton>
        </ReRadioGroup>
        <el-select v-model="filters.vendor" class="dsr-f dsr-f--vendor" size="small" clearable filterable
          placeholder="全部厂商" @change="onFilterChange">
          <ReOption v-for="v in vendorOptions" :key="v.value" :label="v.label" :value="v.value" />
        </el-select>
        <template v-if="mode === 'records'">
          <el-select v-model="filters.mode" class="dsr-f dsr-f--mode" size="small" clearable placeholder="全部方向"
            @change="onFilterChange">
            <ReOption v-for="o in MODE_OPTIONS" :key="o.value" :label="o.label" :value="o.value" />
          </el-select>
          <el-select v-model="filters.phase" class="dsr-f dsr-f--phase" size="small" clearable placeholder="全部阶段"
            @change="onFilterChange">
            <ReOption v-for="o in PHASE_OPTIONS" :key="o.value" :label="o.label" :value="o.value" />
          </el-select>
          <el-select v-model="filters.credentialId" class="dsr-f dsr-f--cred" size="small" clearable filterable
            placeholder="全部凭据" @change="onFilterChange">
            <ReOption v-for="c in credentialOptions" :key="c.value" :label="c.label" :value="c.value" />
          </el-select>
        </template>
        <template v-else>
          <el-select v-model="filters.action" class="dsr-f dsr-f--mode" size="small" clearable placeholder="全部动作"
            @change="onFilterChange">
            <ReOption v-for="o in ACTION_OPTIONS" :key="o.value" :label="o.label" :value="o.value" />
          </el-select>
          <ReInput v-model="filters.deviceId" class="dsr-f dsr-f--device" placeholder="设备 ID" size="small" clearable
            @clear="query" @keyup.enter="query" />
        </template>
        <el-select v-model="filters.status" class="dsr-f dsr-f--status" size="small" clearable placeholder="全部状态"
          @change="onFilterChange">
          <ReOption v-for="o in statusOptions" :key="o.value" :label="o.label" :value="o.value" />
        </el-select>
        <div v-if="mode === 'records'" class="dsr-f dsr-f--range">
          <ReDatePicker v-model="filters.range" size="small" style="width: 100%" type="datetimerange"
            range-separator="至" start-placeholder="开始时间" end-placeholder="结束时间" value-format="YYYY-MM-DD HH:mm:ss"
            :shortcuts="TIME_SHORTCUTS" @change="onFilterChange" />
        </div>
        <span class="dsr-grow" />
        <span class="dsr-bar__hint">{{ total }} 条</span>
        <ReButton v-if="mode === 'outbox'" icon="Check" size="small" :show-text="true"
          :disabled="!selectedOutboxRows.length || batchRetrying" @click="onRetrySelected">
          重试选中{{ selectedOutboxRows.length ? ` (${selectedOutboxRows.length})` : '' }}
        </ReButton>
        <ReButton v-if="mode === 'outbox'" icon="Refresh" size="small" :show-text="true" :loading="batchRetrying"
          :disabled="batchRetrying" @click="onRetryFailedBatch">{{ batchButtonLabel }}</ReButton>
        <ReButton icon="Download" size="small" :show-text="true" :disabled="!rows.length" :loading="exporting"
          @click="onExport">
          导出
        </ReButton>
        <ReButton icon="Search" size="small" type="primary" :show-text="true" @click="query">查询</ReButton>
        <ReButton icon="RefreshLeft" layout="square" size="small" tip="清空筛选" @click="resetFilters" />
      </div>
    </section>

    <ReErrorBar v-if="loadError" :message="loadError" retry-text="重试" @retry="query" />

    <!-- ==================== 列表：ReTable 自带分页，后端 loader 供数 ==================== -->
    <ReTable ref="tableRef" class="dsr-table" :columns="columns" :loader="loadPage" :params="tableParams"
      engine="element" :table-id="tableId" :row-key="mode === 'records' ? 'deviceSyncRecordId' : 'deviceSyncOutboxId'"
      :pagination="true" :page-size="20" :page-sizes="[10, 20, 50, 100]" :toolbar="false"
      :layout-table="{ fill: true }" :key="mode" :show-selection="mode === 'outbox'" :config="tableConfig"
      @selection-change="onOutboxSelectionChange">
      <!-- 执行记录列 -->
      <template #col-phase="{ row }">
        <ReTag size="small" effect="plain">{{ phaseText(row.deviceSyncRecordPhase) }}</ReTag>
      </template>
      <template #col-mode="{ row }">
        <ReTag :type="row.deviceSyncRecordMode === 'push' ? 'warning' : 'info'" size="small" effect="plain">
          {{ modeText(row.deviceSyncRecordMode) }}
        </ReTag>
      </template>
      <template #col-task="{ row }">
        <span class="dsr-mono" :title="row.deviceSyncRecordTaskId || ''">{{ credentialLabel(row.deviceSyncRecordTaskId) }}</span>
      </template>
      <template #col-counts="{ row }">
        <span class="dsr-counts">
          <em class="is-add">+{{ row.deviceSyncRecordAdded ?? 0 }}</em>
          <em class="is-upd">~{{ row.deviceSyncRecordUpdated ?? 0 }}</em>
          <em class="is-del">-{{ row.deviceSyncRecordRemoved ?? 0 }}</em>
          <em class="is-fail" :class="{ 'is-zero': !row.deviceSyncRecordFailed }">!{{ row.deviceSyncRecordFailed ?? 0 }}</em>
        </span>
      </template>
      <template #col-status="{ row }">
        <ReTag :type="statusMeta(recordStatus(row)).tag" size="small" :effect="mode === 'records' ? 'dark' : 'plain'">
          {{ statusMeta(recordStatus(row)).label }}
        </ReTag>
      </template>
      <template #col-message="{ row }">
        <span class="dsr-msg" :title="recordMessage(row) || ''">{{ recordMessage(row) || '—' }}</span>
      </template>
      <template #col-startedAt="{ row }">
        <span class="dsr-mono">{{ fmtTime(row.deviceSyncRecordStartedAt) }}</span>
      </template>
      <template #col-finishedAt="{ row }">
        <span class="dsr-mono">{{ fmtTime(row.deviceSyncRecordFinishedAt) }}</span>
      </template>
      <template #col-duration="{ row }">
        <span class="dsr-mono">{{ fmtDuration(row) }}</span>
      </template>
      <template #col-recordActions="{ row }">
        <ReButton link type="primary" size="small" @click="openDetail(row)">详情</ReButton>
      </template>
      <!-- 重试队列列 -->
      <template #col-device="{ row }">
        <button type="button" class="dsr-device-link" title="打开设备详情"
          @click="emit('open-device', String(row.deviceSyncOutboxDeviceId || ''))">
          {{ row.deviceSyncOutboxDeviceId || '—' }}
        </button>
      </template>
      <template #col-action="{ row }">
        <ReTag :type="row.deviceSyncOutboxAction === 'delete' ? 'danger' : 'info'" size="small" effect="plain">
          {{ actionText(row.deviceSyncOutboxAction) }}
        </ReTag>
      </template>
      <template #col-retry="{ row }">
        <span class="dsr-mono">{{ row.deviceSyncOutboxRetry ?? 0 }} 次</span>
      </template>
      <template #col-nextAt="{ row }">
        <span class="dsr-mono">{{ fmtTime(row.deviceSyncOutboxNextAt) }}</span>
      </template>
      <template #col-createdAt="{ row }">
        <span class="dsr-mono">{{ fmtTime(row.deviceSyncOutboxCreatedAt) }}</span>
      </template>
      <template #col-outboxActions="{ row }">
        <ReButton link type="primary" size="small" @click="openDetail(row)">详情</ReButton>
        <ReButton size="small" :show-text="true"
          :disabled="row.deviceSyncOutboxStatus === 'sent' || retryingIds.has(row.deviceSyncOutboxId)"
          :loading="retryingIds.has(row.deviceSyncOutboxId)" @click="onRetry(asOutbox(row))">
          重试
        </ReButton>
      </template>
    </ReTable>

    <!-- ==================== 批量重试结果：汇总 + 逐台明细 ==================== -->
    <el-dialog v-model="batchResultVisible" :title="batchResultTitle" width="540px" append-to-body>
      <div v-if="batchResult" class="dsr-bresult">
        <p class="dsr-bresult__sum">
          共 {{ batchResult.total }} 条：成功 {{ batchResult.sent }}，按退避推迟 {{ batchResult.deferred }}，
          不可重试 {{ batchResult.dead }}，失败 {{ batchResult.failed }}
        </p>
        <template v-if="batchResult.items.length">
          <p class="dsr-bresult__sub">未成功明细（{{ batchResult.items.length }} 条）</p>
          <ul class="dsr-bresult__list">
            <li v-for="item in batchResult.items" :key="item.outboxId" class="dsr-bresult__item">
              <span class="dsr-mono">{{ item.deviceId || item.outboxId }}</span>
              <span class="dsr-bresult__msg" :title="item.message || ''">{{ item.message || '—' }}</span>
            </li>
          </ul>
        </template>
      </div>
      <template #footer>
        <ReButton size="small" type="primary" @click="batchResultVisible = false">知道了</ReButton>
      </template>
    </el-dialog>

    <!-- ==================== 行详情抽屉：执行记录 / 重试队列两形态字段不同 ==================== -->
    <ReDrawer v-model="detailVisible" :title="detailTitle" size="520px" footer-hidden>
      <div v-if="detailRow" class="dsr-detail">
        <dl class="dsr-detail__grid">
          <div v-for="item in detailItems" :key="item.label" :class="{ 'dsr-detail__full': item.full }">
            <dt>{{ item.label }}</dt>
            <dd :class="{ 'dsr-mono': item.mono }">
              <span class="dsr-detail__value">{{ item.value }}</span>
              <ReButton v-if="item.copy" class="dsr-detail__copy" link type="primary" size="small"
                @click="copyText(item.copy)">复制</ReButton>
            </dd>
          </div>
        </dl>
        <div v-if="detailOutbox" class="dsr-detail__ops">
          <ReButton size="small" :show-text="true"
            :disabled="detailOutbox.deviceSyncOutboxStatus === 'sent' || retryingIds.has(detailOutbox.deviceSyncOutboxId)"
            :loading="retryingIds.has(detailOutbox.deviceSyncOutboxId)" @click="onRetryFromDetail">
            重试该记录
          </ReButton>
          <span class="dsr-detail__hint">成功置「已推送」，失败按退避推迟；完成后自动刷新队列</span>
        </div>
      </div>
    </ReDrawer>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'
import { CircleCheck, Clock, Refresh, Warning } from '@element-plus/icons-vue'
import { message } from '@repo/core'

import ReButton from '@repo/ui/re-button'
import ReDrawer from '@repo/ui/re-drawer'
import ReErrorBar from '@repo/ui/re-error-bar'
import ReInput from '@repo/ui/re-input'
import ReStatCard from '@repo/ui/re-stat-card'
import ReTable from '@repo/ui/re-table'
import type { RePageResult, ReTableColumn, ReTableLoadParams } from '@repo/ui/re-table'
import ReTag from '@repo/ui/re-tag'

import deviceApi from '../api/deviceApi'
import { TIME_SHORTCUTS } from '../constants/timeShortcuts'
import { ReOption, ReFormItem, ReRadioGroup, ReRadioButton } from '@repo/ui/re-kit'
import ReDatePicker from '@repo/ui/re-date-picker'
import type {
  DeviceCallbackResult,
  DeviceSyncOutbox,
  DeviceSyncOutboxRetryItem,
  ProviderCredential,
  SyncRecordsSummary,
} from '../types/device'

/** 视图形态：执行记录 / 重试队列 */
type ViewMode = 'records' | 'outbox'

/** 行为上抛：队列里的设备 ID 点击后交给宿主打开设备详情页签 */
const emit = defineEmits<{ (e: 'open-device', deviceId: string): void }>()

/** 方向字典 */
const MODE_OPTIONS = [
  { value: 'pull', label: '拉取' },
  { value: 'push', label: '写回' },
]

/** 阶段字典 */
const PHASE_OPTIONS = [
  { value: 'devices', label: '设备目录' },
  { value: 'organizations', label: '组织' },
  { value: 'persons', label: '人员' },
  { value: 'device', label: '单台写回' },
  { value: 'device-delete', label: '删除远端' },
]

/** 队列动作字典 */
const ACTION_OPTIONS = [
  { value: 'create', label: '新增' },
  { value: 'update', label: '更新' },
  { value: 'delete', label: '删除' },
]

/** 记录状态字典 */
const RECORD_STATUS_OPTIONS = [
  { value: 'running', label: '进行中' },
  { value: 'success', label: '成功' },
  { value: 'partial', label: '部分失败' },
  { value: 'failed', label: '失败' },
]

/** 队列状态字典 */
const OUTBOX_STATUS_OPTIONS = [
  { value: 'pending', label: '待重试' },
  { value: 'sent', label: '已推送' },
  { value: 'failed', label: '失败' },
  { value: 'dead', label: '不可重试' },
]

/* ==================== 生命周期回调：清单 + 手工重放 ==================== */
const cbOpen = ref(false)
const cbLoading = ref(false)
const cbDispatching = ref(false)
const callbacks = ref<string[]>([])
const cbResults = ref<DeviceCallbackResult[]>([])

/** ReTable 统一宽类型入口（与原 el-table 同一份回调结果数据，不做分页截断） */
const cbResultRows = computed<Array<Record<string, unknown>>>(
  () => cbResults.value as unknown as Array<Record<string, unknown>>
)

/** 回调结果列定义与原 el-table 逐列对齐 */
const cbResultColumns: ReTableColumn[] = [
  { prop: 'callback', label: '回调', minWidth: 200, showOverflowTooltip: true },
  { prop: 'ok', label: '结果', slot: 'ok', width: 90, align: 'center' },
  { prop: 'message', label: '说明', minWidth: 180, showOverflowTooltip: true },
  { prop: 'elapsedMs', label: '耗时', slot: 'elapsedMs', width: 90, align: 'center' },
]
const cbForm = reactive({
  eventType: 'ALARM_RECEIVED',
  phase: 'SUCCESS',
  deviceId: '',
  vendor: '',
  payload: '',
  error: '',
})

/** 常用事件类型（后端 DeviceLifecycleEvent 的 TYPE_* 常量，可手输扩展） */
const EVENT_TYPE_OPTIONS = ['DEVICE_CREATED', 'DEVICE_UPDATED', 'DEVICE_DELETED', 'PERSON_ENROLLED', 'ALARM_RECEIVED']

/** 拉取当前容器内已注册的回调清单 */
async function loadCallbacks(): Promise<void> {
  cbLoading.value = true
  try {
    callbacks.value = (await deviceApi.listCallbacks()) ?? []
  } catch (err) {
    ElMessage.error('回调清单加载失败：' + errorText(err))
  } finally {
    cbLoading.value = false
  }
}

/** 手工重放一条生命周期事件，展示逐回调执行结果 */
async function dispatchCallback(): Promise<void> {
  let payload: Record<string, unknown> = {}
  const text = cbForm.payload.trim()
  if (text) {
    try {
      payload = JSON.parse(text) as Record<string, unknown>
    } catch {
      ElMessage.warning('负载 JSON 不合法')
      return
    }
  }
  cbDispatching.value = true
  try {
    const results = await deviceApi.dispatchCallback({
      eventType: cbForm.eventType,
      phase: cbForm.phase,
      deviceId: cbForm.deviceId || undefined,
      vendor: cbForm.vendor || undefined,
      payload,
      error: cbForm.phase === 'FAILED' ? cbForm.error || undefined : undefined,
    })
    cbResults.value = results ?? []
    const okCount = cbResults.value.filter((r) => r.ok).length
    ElMessage.success(`重放完成：${okCount}/${cbResults.value.length} 个回调成功`)
  } catch (err) {
    ElMessage.error('重放失败：' + errorText(err))
  } finally {
    cbDispatching.value = false
  }
}

const tableRef = ref<InstanceType<typeof ReTable> | null>(null)

const mode = ref<ViewMode>('records')

/** 表格存储键按视图形态分开：两形态列结构不同，列宽 / 勾选缓存互不串 */
const tableId = computed(() => (mode.value === 'records' ? 'device-sync-records' : 'device-sync-outbox'))

/** 表格配置：勾选列仅重试队列需要。ReTable 的 dragSelect 默认开启会连带长出勾选列，执行记录页签显式关闭 */
const tableConfig = computed(() => ({ selection: { enable: mode.value === 'outbox' } }))

/** outbox 页签勾选的行（跨页保留由 ReTable 的选择缓存负责） */
const selectedOutboxRows = ref<DeviceSyncOutbox[]>([])

/** ReTable selection-change 回调：记录勾选行，供「重试选中」使用 */
function onOutboxSelectionChange(selected: Array<Record<string, unknown>>): void {
  selectedOutboxRows.value = selected.map((row) => asOutbox(row))
}

const vendorOptions = ref<Array<{ label: string; value: string }>>([])
const rows = ref<Array<Record<string, unknown>>>([])
const loading = ref(false)
const loadError = ref('')
const total = ref(0)
const lastQueryAt = ref('')
const summary = ref<SyncRecordsSummary | null>(null)

const filters = reactive<{
  vendor: string
  mode: string
  phase: string
  action: string
  status: string
  deviceId: string
  credentialId: string
  range: [string, string] | null
}>({
  vendor: '',
  mode: '',
  phase: '',
  action: '',
  status: '',
  deviceId: '',
  credentialId: '',
  range: null,
})

/** 凭据筛选选项 + 任务列凭据名映射（taskId = 凭据 ID） */
const credentialOptions = ref<Array<{ label: string; value: string }>>([])
const credentialNameMap = computed<Record<string, string>>(() => {
  const map: Record<string, string> = {}
  for (const c of credentialOptions.value) map[c.value] = c.label
  return map
})

/** 任务列显示：凭据名优先，未知凭据（如按设备/厂商标识的任务）退回原值 */
function credentialLabel(taskId?: string | null): string {
  const id = taskId || ''
  if (!id) return '—'
  return credentialNameMap.value[id] || id
}

/** 状态下拉随视图形态切换 */
const statusOptions = computed(() => (mode.value === 'records' ? RECORD_STATUS_OPTIONS : OUTBOX_STATUS_OPTIONS))

/** 表格列随视图形态切换 */
const columns = computed<ReTableColumn[]>(() => {
  if (mode.value === 'records') {
    return [
      { prop: 'deviceSyncRecordStartedAt', label: '开始时间', slot: 'startedAt', width: 165 },
      { prop: 'deviceSyncRecordPhase', label: '阶段', slot: 'phase', width: 96 },
      { prop: 'deviceSyncRecordMode', label: '方向', slot: 'mode', width: 76, align: 'center' },
      { prop: 'deviceSyncRecordVendor', label: '厂商', width: 90 },
      { prop: 'deviceSyncRecordTaskId', label: '任务', slot: 'task', minWidth: 150 },
      { prop: 'counts', label: '增/改/删/败', slot: 'counts', width: 130, align: 'center' },
      { prop: 'deviceSyncRecordStatus', label: '状态', slot: 'status', width: 96, align: 'center' },
      { prop: 'deviceSyncRecordMessage', label: '说明', slot: 'message', minWidth: 180 },
      { prop: 'deviceSyncRecordFinishedAt', label: '结束时间', slot: 'finishedAt', width: 165 },
      { prop: 'duration', label: '耗时', slot: 'duration', width: 88, align: 'center' },
      { prop: 'actions', label: '操作', slot: 'recordActions', width: 70, align: 'center', fixed: 'right' },
    ]
  }
  return [
    { prop: 'deviceSyncOutboxCreatedAt', label: '入队时间', slot: 'createdAt', width: 165 },
    { prop: 'deviceSyncOutboxDeviceId', label: '设备', slot: 'device', minWidth: 150 },
    { prop: 'deviceSyncOutboxVendor', label: '厂商', width: 90 },
    { prop: 'deviceSyncOutboxAction', label: '动作', slot: 'action', width: 76, align: 'center' },
    { prop: 'deviceSyncOutboxStatus', label: '状态', slot: 'status', width: 96, align: 'center' },
    { prop: 'deviceSyncOutboxRetry', label: '已重试', slot: 'retry', width: 84, align: 'center' },
    { prop: 'deviceSyncOutboxNextAt', label: '下次重试', slot: 'nextAt', width: 165 },
    { prop: 'deviceSyncOutboxMessage', label: '失败原因', slot: 'message', minWidth: 180 },
    { prop: 'actions', label: '操作', slot: 'outboxActions', width: 130, align: 'center', fixed: 'right' },
  ]
})

/** 交给 ReTable 的查询参数（page/pageSize 由组件注入） */
const tableParams = computed<Record<string, unknown>>(() => {
  const params: Record<string, unknown> = {}
  if (filters.vendor) params.vendor = filters.vendor
  if (mode.value === 'records') {
    if (filters.mode) params.mode = filters.mode
    if (filters.phase) params.phase = filters.phase
    if (filters.credentialId) params.credentialId = filters.credentialId
    if (filters.range) {
      params.start = filters.range[0]
      params.end = filters.range[1]
    }
  } else {
    if (filters.action) params.action = filters.action
    if (filters.deviceId.trim()) params.deviceId = filters.deviceId.trim()
  }
  if (filters.status) params.status = filters.status
  return params
})

/* ==================== URL 同步：视图形态与筛选写进地址栏，刷新 / 分享可还原 ==================== */
const route = useRoute()

/** 优先取宿主壳已解密的 route.query；壳层按 fullPath 重挂载时 route.query 可能滞后，回退解析真实 URL hash */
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

// setup 期同步还原：必须在 ReTable 首次挂载（按 tableParams 首查）之前改好 filters / mode
const restoredView = queryValue('view')
if (restoredView === 'outbox' || restoredView === 'records') mode.value = restoredView
filters.vendor = queryValue('vendor')
filters.mode = queryValue('mode')
filters.phase = queryValue('phase')
filters.credentialId = queryValue('credentialId')
filters.action = queryValue('action')
filters.status = queryValue('status')
filters.deviceId = queryValue('deviceId')
{
  const start = queryValue('start')
  const end = queryValue('end')
  if (start && end) filters.range = [start, end]
}

/** 仅回写 URL、不触发路由导航：router.replace 改 query 会按 fullPath 重挂载整个页面组件 */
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
    setOrDel('view', mode.value === 'outbox' ? 'outbox' : '')
    setOrDel('vendor', filters.vendor)
    setOrDel('mode', filters.mode)
    setOrDel('phase', filters.phase)
    setOrDel('credentialId', filters.credentialId)
    setOrDel('action', filters.action)
    setOrDel('status', filters.status)
    setOrDel('deviceId', filters.deviceId.trim())
    setOrDel('start', filters.range?.[0] ?? '')
    setOrDel('end', filters.range?.[1] ?? '')
    const qs = params.toString()
    url.hash = `${hash.slice(0, q >= 0 ? q : hash.length)}${qs ? `?${qs}` : ''}`
    window.history.replaceState(window.history.state, '', url.href)
  } catch {
    // URL 写失败不影响页面功能
  }
}

watch([mode, filters], () => syncQuery(), { deep: true })

/** 四张 KPI：同步结果 + 队列积压 */
const kpis = computed(() => [
  {
    key: 'success',
    title: '同步成功',
    value: summary.value?.records?.success ?? '--',
    desc: '近段拉取 / 写回全量成功',
    icon: CircleCheck,
    iconColor: 'var(--el-color-success)',
  },
  {
    key: 'partial',
    title: '部分失败',
    value: summary.value?.records?.partial ?? '--',
    desc: '有条目没同步上',
    icon: Warning,
    iconColor: 'var(--el-color-warning)',
  },
  {
    key: 'failed',
    title: '完全失败',
    value: summary.value?.records?.failed ?? '--',
    desc: '整次同步未成功',
    icon: Clock,
    iconColor: 'var(--el-color-danger)',
  },
  {
    key: 'pending',
    title: '待重试',
    value: summary.value?.outbox?.pending ?? '--',
    desc: '写回失败在队列等重试',
    icon: Refresh,
    iconColor: 'var(--el-color-primary)',
  },
])

/** KPI 卡可点：点卡即切到对应口径——结果三卡设记录状态筛选，待重试卡切到队列的「待重试」状态 */
function onKpiClick(key: string): void {
  if (key === 'pending') {
    mode.value = 'outbox'
    filters.status = 'pending'
  } else {
    mode.value = 'records'
    filters.status = key
  }
  // 列表由 ReTable 监听 params / :key 重挂自动重载，这里只同步 KPI
  void refreshSummary()
}

/** KPI 激活态：由「当前视图形态 + 状态筛选」推导——不存组件内状态，宿主壳按 fullPath 重挂载 / URL 还原后仍成立 */
const activeKpi = computed(() => {
  if (mode.value === 'outbox') return filters.status === 'pending' ? 'pending' : ''
  return filters.status === 'success' || filters.status === 'partial' || filters.status === 'failed' ? filters.status : ''
})

/** ReTable 的远程 loader：按当前视图形态调对应分页接口 */
async function loadPage({ page, pageSize }: ReTableLoadParams): Promise<RePageResult> {
  loading.value = true
  loadError.value = ''
  try {
    if (mode.value === 'records') {
      const res = await deviceApi.pageSyncRecords({ ...tableParams.value, pageNo: page, pageSize })
      const list = (res.records ?? []) as unknown as Array<Record<string, unknown>>
      rows.value = list
      total.value = res.total ?? list.length
    } else {
      const res = await deviceApi.pageSyncOutbox({ ...tableParams.value, pageNo: page, pageSize })
      const list = (res.records ?? []) as unknown as Array<Record<string, unknown>>
      rows.value = list
      total.value = res.total ?? list.length
    }
    lastQueryAt.value = new Date().toLocaleTimeString()
    return { total: total.value, records: rows.value }
  } catch (err) {
    rows.value = []
    total.value = 0
    loadError.value = errorText(err)
    ElMessage.error(loadError.value)
    return { total: 0, records: [] }
  } finally {
    loading.value = false
  }
}

/** 查询按钮：KPI + 列表都重拉 */
function query(): void {
  void refreshSummary()
  void tableRef.value?.reload()
}

/** 筛选变化：列表由 ReTable 监听 params 自动重载，这里只同步 KPI */
function onFilterChange(): void {
  void refreshSummary()
}

/** 切换视图形态：状态筛选语义不同，清掉避免脏条件；表格按 key 重挂，旧页签的行与勾选随之丢弃 */
function onModeChange(): void {
  filters.status = ''
  selectedOutboxRows.value = []
  query()
}

function resetFilters(): void {
  filters.vendor = ''
  filters.mode = ''
  filters.phase = ''
  filters.action = ''
  filters.status = ''
  filters.deviceId = ''
  filters.credentialId = ''
  filters.range = null
  query()
}

/** 单独刷新 KPI，避免为四个数字重载整张表 */
async function refreshSummary(): Promise<void> {
  try {
    summary.value = (await deviceApi.syncRecordsSummary()) ?? null
  } catch {
    // 统计失败不影响列表
  }
}

/* ==================== 自动刷新：进行中的同步不用手动点（档位记忆到 localStorage） ==================== */
const AUTO_REFRESH_KEY = 'device-sync-autorefresh'
const AUTO_REFRESH_ALLOWED = [0, 10, 30, 60]

const autoRefreshSeconds = ref(0)
let autoTimer: ReturnType<typeof setInterval> | null = null

function onAutoRefreshChange(): void {
  if (autoTimer) {
    clearInterval(autoTimer)
    autoTimer = null
  }
  const sec = autoRefreshSeconds.value
  if (sec > 0) {
    autoTimer = setInterval(() => {
      // 页面不可见 / 上一次查询未回来 / 批量重试进行中：本轮跳过，避免后台空转与刷新打架
      if (document.hidden || loading.value || batchRetrying.value) return
      query()
    }, sec * 1000)
  }
  try {
    localStorage.setItem(AUTO_REFRESH_KEY, String(sec))
  } catch {
    // 存储不可用不影响功能
  }
}

/** 恢复上次的自动刷新档位（仅接受合法档位，脏数据按手动刷新处理） */
function restoreAutoRefresh(): void {
  try {
    const saved = Number(localStorage.getItem(AUTO_REFRESH_KEY))
    if (AUTO_REFRESH_ALLOWED.includes(saved) && saved > 0) {
      autoRefreshSeconds.value = saved
      onAutoRefreshChange()
    }
  } catch {
    // 存储不可用不影响功能
  }
}

onUnmounted(() => {
  if (autoTimer) {
    clearInterval(autoTimer)
    autoTimer = null
  }
})

/* ==================== 批量重试：勾选行 / 当前筛选下的失败队列，分块重推并展示逐台结果 ==================== */
const batchRetrying = ref(false)

/** 单次批量重试上限：写回是逐台调厂商接口，量太大时提示分批 */
const RETRY_BATCH_LIMIT = 50

/** 单次批量接口条数：分块调用，既驱动进度展示也避免单个超长请求 */
const RETRY_CHUNK_SIZE = 10

/** 批量重试进度（done / total），驱动按钮文案 */
const batchProgress = ref({ done: 0, total: 0 })

/** 批量按钮文案：进行中显示实时进度 */
const batchButtonLabel = computed(() =>
  batchRetrying.value ? `重试中 ${batchProgress.value.done}/${batchProgress.value.total}` : '批量重试失败',
)

/** 行级重试锁：单台重试进行中禁用该行按钮，防连点叠确认框 */
const retryingIds = reactive(new Set<string>())

/** 批量重试结果（弹窗展示）：汇总计数 + 未成功逐台明细 */
interface BatchRetryResult {
  total: number
  sent: number
  deferred: number
  dead: number
  failed: number
  items: DeviceSyncOutboxRetryItem[]
}
const batchResultVisible = ref(false)
const batchResultTitle = ref('批量重试结果')
const batchResult = ref<BatchRetryResult | null>(null)

/** 仅「失败 / 待重试」可重试；已推送与不可重试跳过 */
function isRetryable(status?: string | null): boolean {
  return status === 'failed' || status === 'pending'
}

/** 分块调批量重试接口：每块 ≤ RETRY_CHUNK_SIZE 条，块间更新进度；返回逐条结果（顺序与入参一致） */
async function runRetryChunks(candidates: DeviceSyncOutbox[]): Promise<DeviceSyncOutboxRetryItem[]> {
  const results: DeviceSyncOutboxRetryItem[] = []
  batchProgress.value = { done: 0, total: candidates.length }
  for (let i = 0; i < candidates.length; i += RETRY_CHUNK_SIZE) {
    const chunk = candidates.slice(i, i + RETRY_CHUNK_SIZE)
    try {
      const part = await deviceApi.retrySyncOutboxBatch(chunk.map((row) => row.deviceSyncOutboxId))
      results.push(...(part ?? []))
    } catch (err) {
      // 整块失败（网络 / 服务端异常）：块内每条记为失败，不中断其余块
      const text = errorText(err)
      for (const row of chunk) {
        results.push({ outboxId: row.deviceSyncOutboxId, deviceId: row.deviceSyncOutboxDeviceId, status: 'failed', message: text })
      }
    }
    batchProgress.value = { done: Math.min(i + RETRY_CHUNK_SIZE, candidates.length), total: candidates.length }
  }
  return results
}

/** 汇总逐条结果并弹窗展示；随后清勾选、刷新列表与 KPI */
function finishBatchRetry(results: DeviceSyncOutboxRetryItem[], title: string): void {
  batchResultTitle.value = title
  batchResult.value = {
    total: results.length,
    sent: results.filter((r) => r.status === 'sent').length,
    deferred: results.filter((r) => r.status === 'pending').length,
    dead: results.filter((r) => r.status === 'dead').length,
    failed: results.filter((r) => r.status === 'failed').length,
    items: results.filter((r) => r.status !== 'sent'),
  }
  batchResultVisible.value = true
  void tableRef.value?.clearAllSelection()
  selectedOutboxRows.value = []
  query()
}

/** 翻页收集当前筛选下可重试的队列行（failed / pending；sent 与 dead 跳过） */
async function collectRetryCandidates(): Promise<DeviceSyncOutbox[]> {
  const candidates: DeviceSyncOutbox[] = []
  const pageSize = 100
  const params = { ...tableParams.value }
  for (let pageNo = 1; pageNo <= 50; pageNo++) {
    const res = await deviceApi.pageSyncOutbox({ ...params, pageNo, pageSize })
    const list = res.records ?? []
    for (const row of list) {
      if (row.deviceSyncOutboxStatus === 'failed' || row.deviceSyncOutboxStatus === 'pending') {
        candidates.push(row)
      }
    }
    const total = res.total ?? candidates.length
    if (list.length < pageSize || candidates.length >= RETRY_BATCH_LIMIT || pageNo * pageSize >= total) break
  }
  return candidates.slice(0, RETRY_BATCH_LIMIT)
}

/** 批量重试失败队列：收集 → 确认 → 分块重推 → 逐台结果弹窗 */
async function onRetryFailedBatch(): Promise<void> {
  if (batchRetrying.value) return
  batchRetrying.value = true
  try {
    let candidates: DeviceSyncOutbox[]
    try {
      candidates = await collectRetryCandidates()
    } catch (err) {
      ElMessage.error('收集待重试记录失败：' + errorText(err))
      return
    }
    if (!candidates.length) {
      ElMessage.info('当前筛选下没有可重试的记录（已推送 / 不可重试的自动跳过）')
      return
    }
    try {
      await message.confirm(
        `确认重试 ${candidates.length} 条写回失败记录？将逐台推送厂商${candidates.length >= RETRY_BATCH_LIMIT ? '（已达单次上限，可先缩小筛选再试）' : ''}。`,
        '批量重试',
        '重试',
        '取消',
        'warning',
      )
    } catch {
      return
    }
    const results = await runRetryChunks(candidates)
    finishBatchRetry(results, '批量重试结果')
  } finally {
    batchRetrying.value = false
  }
}

/** 重试勾选行：仅「待重试 / 失败」可重试，已推送与不可重试的勾选行跳过并提示 */
async function onRetrySelected(): Promise<void> {
  if (batchRetrying.value) return
  const rows = selectedOutboxRows.value.filter((row) => isRetryable(row.deviceSyncOutboxStatus))
  const skipped = selectedOutboxRows.value.length - rows.length
  if (!rows.length) {
    ElMessage.info('勾选的记录都不可重试（仅「待重试 / 失败」状态可重试）')
    return
  }
  try {
    await message.confirm(
      `确认重试选中的 ${rows.length} 条记录？将逐台推送厂商。`,
      '重试选中',
      '重试',
      '取消',
      'warning',
    )
  } catch {
    return
  }
  batchRetrying.value = true
  try {
    const results = await runRetryChunks(rows)
    if (skipped > 0) {
      ElMessage.info(`已跳过 ${skipped} 条不可重试的勾选行（仅「待重试 / 失败」可重试）`)
    }
    finishBatchRetry(results, `重试选中结果（${rows.length} 条）`)
  } finally {
    batchRetrying.value = false
  }
}

/** 重试一条队列记录：确认后走后端写回，成功失败都回读队列；行级 loading 防连点。返回是否真正发起（用户取消=false） */
async function onRetry(row: DeviceSyncOutbox): Promise<boolean> {
  if (retryingIds.has(row.deviceSyncOutboxId)) return false
  try {
    await message.confirm(
      `确认重试这台设备的写回吗？成功置「已推送」，失败按退避推迟下次重试。`,
      '重试写回',
      '重试',
      '取消',
      'warning',
    )
  } catch {
    return false
  }
  retryingIds.add(row.deviceSyncOutboxId)
  try {
    const updated = await deviceApi.retrySyncOutbox(row.deviceSyncOutboxId)
    if (updated?.deviceSyncOutboxStatus === 'sent') {
      ElMessage.success('重试成功，设备已写回厂商')
    } else {
      ElMessage.warning(updated?.deviceSyncOutboxMessage || '重试未成功，已按退避推迟下次重试')
    }
  } catch (err) {
    ElMessage.error(errorText(err))
  } finally {
    retryingIds.delete(row.deviceSyncOutboxId)
  }
  query()
  return true
}

/** 执行记录 / 队列行统一取状态与说明字段 */
function recordStatus(row: Record<string, unknown>): string {
  return String(
    mode.value === 'records' ? row.deviceSyncRecordStatus : row.deviceSyncOutboxStatus,
  )
}

function recordMessage(row: Record<string, unknown>): string {
  return String(
    mode.value === 'records' ? row.deviceSyncRecordMessage : row.deviceSyncOutboxMessage,
  )
}

function asOutbox(row: Record<string, unknown>): DeviceSyncOutbox {
  return row as unknown as DeviceSyncOutbox
}

/** 状态 → 展示（tag 类型 + 中文） */
function statusMeta(status: string): { label: string; tag: 'success' | 'warning' | 'danger' | 'info' | 'primary' } {
  switch (status) {
    case 'success':
    case 'sent':
      return { label: status === 'sent' ? '已推送' : '成功', tag: 'success' }
    case 'partial':
      return { label: '部分失败', tag: 'warning' }
    case 'failed':
      return { label: '失败', tag: 'danger' }
    case 'running':
      return { label: '进行中', tag: 'primary' }
    case 'pending':
      return { label: '待重试', tag: 'warning' }
    case 'dead':
      return { label: '不可重试', tag: 'info' }
    default:
      return { label: status || '—', tag: 'info' }
  }
}

function phaseText(phase: string): string {
  return PHASE_OPTIONS.find((o) => o.value === phase)?.label ?? phase ?? '—'
}

function modeText(value: string): string {
  return MODE_OPTIONS.find((o) => o.value === value)?.label ?? value ?? '—'
}

function actionText(action: string): string {
  return ACTION_OPTIONS.find((o) => o.value === action)?.label ?? action ?? '—'
}

/** 时间显示：2026-11-19T12:00:00 → 11-19 12:00:00 */
function fmtTime(value?: string | null): string {
  if (!value) return '—'
  const text = String(value).replace('T', ' ')
  return text.length >= 16 ? text.slice(5, 19) : text
}

/** 耗时 = 结束 - 开始；缺任一时间 / 时间倒挂（进行中）显示 — */
function fmtDuration(row: Record<string, unknown>): string {
  const start = Date.parse(String(row.deviceSyncRecordStartedAt ?? ''))
  const end = Date.parse(String(row.deviceSyncRecordFinishedAt ?? ''))
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return '—'
  const ms = end - start
  if (ms < 1000) return `${ms}ms`
  const s = ms / 1000
  if (s < 60) return `${s.toFixed(s < 10 ? 1 : 0)}s`
  const m = Math.floor(s / 60)
  const rest = Math.round(s % 60)
  return rest ? `${m}m${rest}s` : `${m}m`
}

function errorText(err: unknown): string {
  if (err instanceof Error) return err.message
  if (typeof err === 'string') return err
  try {
    return JSON.stringify(err)
  } catch {
    return '请求失败'
  }
}

/* ==================== 行详情抽屉：执行记录 / 重试队列两形态字段不同 ==================== */
const detailVisible = ref(false)
const detailRow = ref<Record<string, unknown> | null>(null)

const detailTitle = computed(() => (mode.value === 'records' ? '执行记录详情' : '重试队列详情'))

function openDetail(row: Record<string, unknown>): void {
  detailRow.value = row
  detailVisible.value = true
}

interface DetailItem {
  label: string
  value: string | number
  mono?: boolean
  full?: boolean
  /** 提供时在值旁渲染「复制」按钮 */
  copy?: string
}

/** 负载 JSON 美化展示：字符串先解析再格式化，解析失败按原文展示 */
function prettyPayload(payload: unknown): string {
  if (payload == null || payload === '') return '—'
  if (typeof payload === 'string') {
    try {
      return JSON.stringify(JSON.parse(payload), null, 2)
    } catch {
      return payload
    }
  }
  try {
    return JSON.stringify(payload, null, 2)
  } catch {
    return String(payload)
  }
}

const detailItems = computed<DetailItem[]>(() => {
  const r = detailRow.value
  if (!r) return []
  if (mode.value === 'records') {
    return [
      { label: '记录 ID', value: String(r.deviceSyncRecordId || '—'), mono: true, full: true, copy: String(r.deviceSyncRecordId || '') },
      { label: '任务', value: credentialLabel(r.deviceSyncRecordTaskId as string), mono: true },
      { label: '厂商', value: String(r.deviceSyncRecordVendor || '—') },
      { label: '方向', value: modeText(String(r.deviceSyncRecordMode ?? '')) },
      { label: '阶段', value: phaseText(String(r.deviceSyncRecordPhase ?? '')) },
      { label: '状态', value: statusMeta(String(r.deviceSyncRecordStatus ?? '')).label },
      { label: '总数', value: Number(r.deviceSyncRecordTotal ?? 0) },
      { label: '新增', value: Number(r.deviceSyncRecordAdded ?? 0) },
      { label: '更新', value: Number(r.deviceSyncRecordUpdated ?? 0) },
      { label: '删除', value: Number(r.deviceSyncRecordRemoved ?? 0) },
      { label: '失败', value: Number(r.deviceSyncRecordFailed ?? 0) },
      { label: '开始时间', value: fmtTime(r.deviceSyncRecordStartedAt as string), mono: true },
      { label: '结束时间', value: fmtTime(r.deviceSyncRecordFinishedAt as string), mono: true },
      { label: '说明', value: String(r.deviceSyncRecordMessage || '—'), full: true },
    ]
  }
  const outboxId = String(r.deviceSyncOutboxId || '')
  const deviceId = String(r.deviceSyncOutboxDeviceId || '')
  const failReason = String(r.deviceSyncOutboxMessage || '')
  const payloadText = prettyPayload(r.deviceSyncOutboxPayload)
  return [
    { label: '队列 ID', value: outboxId || '—', mono: true, full: true, copy: outboxId },
    { label: '设备 ID', value: deviceId || '—', mono: true, copy: deviceId },
    { label: '厂商', value: String(r.deviceSyncOutboxVendor || '—') },
    { label: '动作', value: actionText(String(r.deviceSyncOutboxAction ?? '')) },
    { label: '状态', value: statusMeta(String(r.deviceSyncOutboxStatus ?? '')).label },
    { label: '已重试', value: `${Number(r.deviceSyncOutboxRetry ?? 0)} 次` },
    { label: '下次重试', value: fmtTime(r.deviceSyncOutboxNextAt as string), mono: true },
    { label: '入队时间', value: fmtTime(r.deviceSyncOutboxCreatedAt as string), mono: true },
    { label: '失败原因', value: failReason || '—', full: true, copy: failReason },
    { label: '负载 JSON', value: payloadText, mono: true, full: true, copy: payloadText },
  ]
})

/** 详情抽屉里的队列行（仅重试队列形态提供重试操作） */
const detailOutbox = computed<DeviceSyncOutbox | null>(() => {
  if (mode.value !== 'outbox' || !detailRow.value) return null
  return detailRow.value as unknown as DeviceSyncOutbox
})

/** 抽屉内重试：复用行级重试链路（含确认框），真正发起后才关闭抽屉 */
async function onRetryFromDetail(): Promise<void> {
  const row = detailOutbox.value
  if (!row) return
  const attempted = await onRetry(row)
  if (attempted) detailVisible.value = false
}

/** 复制详情字段到剪贴板（无 clipboard API 时降级 execCommand） */
async function copyText(text?: string): Promise<void> {
  const value = String(text ?? '')
  if (!value || value === '—') return
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value)
    } else {
      const ta = document.createElement('textarea')
      ta.value = value
      ta.setAttribute('readonly', '')
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      document.body.removeChild(ta)
    }
    ElMessage.success('已复制')
  } catch {
    ElMessage.error('复制失败')
  }
}

/* ==================== 导出全部筛选结果 CSV（RFC 4180 转义 + BOM） ==================== */
const exporting = ref(false)

/** 导出分页参数：与列表同一套筛选参数翻页拉全量，上限 100 页 × 100 条 */
const EXPORT_PAGE_SIZE = 100
const EXPORT_MAX_PAGES = 100

function csvCell(value: unknown): string {
  const text = value == null ? '' : String(value)
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** 翻页拉取当前筛选下的全部行：与列表同一套查询参数，导出口径 = 用户看到的筛选结果 */
async function collectExportRows(): Promise<Array<Record<string, unknown>>> {
  const all: Array<Record<string, unknown>> = []
  const params = { ...tableParams.value }
  for (let pageNo = 1; pageNo <= EXPORT_MAX_PAGES; pageNo++) {
    const res = mode.value === 'records'
      ? await deviceApi.pageSyncRecords({ ...params, pageNo, pageSize: EXPORT_PAGE_SIZE })
      : await deviceApi.pageSyncOutbox({ ...params, pageNo, pageSize: EXPORT_PAGE_SIZE })
    const list = (res.records ?? []) as unknown as Array<Record<string, unknown>>
    all.push(...list)
    const totalCount = res.total ?? all.length
    if (list.length < EXPORT_PAGE_SIZE || pageNo * EXPORT_PAGE_SIZE >= totalCount) break
  }
  return all
}

/** 导出当前筛选下的全部记录（非仅当前页）：耗时由开始/结束时间现算，完成提示条数 */
async function onExport(): Promise<void> {
  if (exporting.value || !rows.value.length) return
  exporting.value = true
  try {
    const exportRows = await collectExportRows()
    if (!exportRows.length) {
      ElMessage.info('当前筛选下没有可导出的记录')
      return
    }
    let header: string[]
    let lines: unknown[][]
    if (mode.value === 'records') {
      header = ['记录ID', '任务', '厂商', '方向', '阶段', '总数', '新增', '更新', '删除', '失败', '状态', '说明', '开始时间', '结束时间', '耗时']
      lines = exportRows.map((r) => [
        r.deviceSyncRecordId,
        credentialLabel(r.deviceSyncRecordTaskId as string),
        r.deviceSyncRecordVendor,
        modeText(String(r.deviceSyncRecordMode ?? '')),
        phaseText(String(r.deviceSyncRecordPhase ?? '')),
        r.deviceSyncRecordTotal ?? 0,
        r.deviceSyncRecordAdded ?? 0,
        r.deviceSyncRecordUpdated ?? 0,
        r.deviceSyncRecordRemoved ?? 0,
        r.deviceSyncRecordFailed ?? 0,
        statusMeta(String(r.deviceSyncRecordStatus ?? '')).label,
        r.deviceSyncRecordMessage,
        fmtTime(r.deviceSyncRecordStartedAt as string),
        fmtTime(r.deviceSyncRecordFinishedAt as string),
        fmtDuration(r),
      ])
    } else {
      header = ['队列ID', '设备', '厂商', '动作', '状态', '已重试', '下次重试', '失败原因', '入队时间']
      lines = exportRows.map((r) => [
        r.deviceSyncOutboxId,
        r.deviceSyncOutboxDeviceId,
        r.deviceSyncOutboxVendor,
        actionText(String(r.deviceSyncOutboxAction ?? '')),
        statusMeta(String(r.deviceSyncOutboxStatus ?? '')).label,
        r.deviceSyncOutboxRetry ?? 0,
        fmtTime(r.deviceSyncOutboxNextAt as string),
        r.deviceSyncOutboxMessage,
        fmtTime(r.deviceSyncOutboxCreatedAt as string),
      ])
    }
    const csv = [header, ...lines].map((line) => line.map(csvCell).join(',')).join('\r\n')
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `device-sync-${mode.value}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '')}.csv`
    link.click()
    URL.revokeObjectURL(link.href)
    ElMessage.success(`已导出 ${exportRows.length} 条`)
  } catch (err) {
    ElMessage.error('导出失败：' + errorText(err))
  } finally {
    exporting.value = false
  }
}

onMounted(async () => {
  restoreAutoRefresh()
  try {
    const vendors = await deviceApi.listVendors()
    vendorOptions.value = (vendors ?? []).map((v) => ({ label: v.name || v.vendor, value: v.vendor }))
  } catch {
    // 厂商字典失败不阻塞列表
  }
  try {
    const creds = (await deviceApi.listCredentials()) as ProviderCredential[] | null
    credentialOptions.value = (creds ?? [])
      .filter((c) => !!c.deviceCredentialId)
      .map((c) => ({ label: c.deviceCredentialName || String(c.deviceCredentialId), value: String(c.deviceCredentialId) }))
  } catch {
    // 凭据字典失败不阻塞列表
  }
  void refreshSummary()
  void loadCallbacks()
})
</script>

<style scoped>
/* ============================================================
   同步记录
   沿用「告警中心」的 Deck 语言：细边卡片、16px 圆角、
   主色只做点缀；方向用 tag 表达，计数用四段彩色数字。
   ============================================================ */
.dsr {
  display: flex;
  flex-direction: column;
  gap: 12px;
  height: 100%;
  min-height: 0;
  padding: 10px 2px 0;
  box-sizing: border-box;
  color: var(--el-text-color-primary);
}

/* ---------- 顶部标题条 ---------- */
.dsr-top {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-xl, 16px);
  box-shadow: var(--el-box-shadow-light, var(--shadow-sm));
}

.dsr-top__main {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.dsr-top__bar {
  flex: none;
  width: 4px;
  height: 14px;
  border-radius: 999px;
  background: var(--el-color-primary);
}

.dsr-top__title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
}

.dsr-top__count {
  font-family: var(--el-font-family-mono, ui-monospace, monospace);
  font-size: 11px;
  color: var(--el-text-color-secondary);
}

.dsr-top__scope {
  overflow: hidden;
  font-size: 11.5px;
  color: var(--el-text-color-secondary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsr-top__ops {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

.dsr-top__at {
  font-size: 11.5px;
  color: var(--el-text-color-secondary);
}

.dsr-auto {
  width: 108px;
}

/* ---------- 概览卡 ---------- */
.dsr-kpis {
  display: grid;
  flex: none;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

/* KPI 卡可点：点卡切筛选 */
.dsr-kpi {
  cursor: pointer;
  transition:
    box-shadow var(--el-transition-duration, 0.2s) var(--ease-out, ease),
    border-color var(--el-transition-duration, 0.2s) var(--ease-out, ease);
}

/* KPI 激活态：当前筛选命中的口径高亮（inset 环描边，不引起布局抖动） */
.dsr-kpi.is-active {
  background: var(--el-color-primary-light-9);
  border-color: var(--el-color-primary);
  box-shadow: inset 0 0 0 1px var(--el-color-primary);
}

/* ---------- 行详情抽屉 ---------- */
.dsr-detail__grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px 16px;
  margin: 0;
}

.dsr-detail__grid > div {
  min-width: 0;
}

.dsr-detail__grid > .dsr-detail__full {
  grid-column: 1 / -1;
}

.dsr-detail__grid dt {
  margin-bottom: 2px;
  font-size: 11.5px;
  color: var(--el-text-color-secondary);
}

.dsr-detail__grid dd {
  margin: 0;
  font-size: 13px;
  word-break: break-all;
  white-space: pre-wrap;
}

.dsr-detail__copy {
  margin-left: 6px;
}

/* 抽屉内操作区：重试按钮 + 行为说明 */
.dsr-detail__ops {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px solid var(--el-border-color-lighter, var(--el-border-color));
}

.dsr-detail__hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

/* ---------- 筛选条 ---------- */
.dsr-bar {
  flex: none;
  padding: 8px 12px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-lg, 12px);
}

.dsr-bar__row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.dsr-f--vendor {
  width: 128px;
}

.dsr-f--mode {
  width: 108px;
}

.dsr-f--phase {
  width: 116px;
}

.dsr-f--cred {
  width: 176px;
}

.dsr-f--status {
  width: 116px;
}

.dsr-f--device {
  width: 170px;
}

.dsr-f--range {
  width: 330px;
}

.dsr-bar__hint {
  font-size: 11.5px;
  color: var(--el-text-color-secondary);
  white-space: nowrap;
}

.dsr-grow {
  flex: 1 1 auto;
}

/* ---------- 列表 ---------- */
.dsr-table {
  flex: 1 1 auto;
  min-height: 0;
}

.dsr-mono {
  font-family: var(--el-font-family-mono, ui-monospace, monospace);
  font-size: 12px;
}

/* 队列设备 ID：可点开设备详情 */
.dsr-device-link {
  padding: 0;
  font-family: var(--el-font-family-mono, ui-monospace, monospace);
  font-size: 12px;
  color: var(--el-color-primary);
  background: none;
  border: 0;
  cursor: pointer;
}

.dsr-device-link:hover {
  text-decoration: underline;
}

.dsr-msg {
  display: inline-block;
  max-width: 320px;
  overflow: hidden;
  font-size: 12px;
  color: var(--el-text-color-regular);
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: bottom;
}

/* 增/改/删/败 四段计数：颜色固定语义，失败为 0 时弱化 */
.dsr-counts {
  display: inline-flex;
  gap: 6px;
  font-family: var(--el-font-family-mono, ui-monospace, monospace);
  font-size: 12px;
}

.dsr-counts em {
  font-style: normal;
}

.dsr-counts .is-add {
  color: var(--el-color-success);
}

.dsr-counts .is-upd {
  color: var(--el-color-primary);
}

.dsr-counts .is-del {
  color: var(--el-color-info);
}

.dsr-counts .is-fail {
  color: var(--el-color-danger);
  font-weight: 600;
}

.dsr-counts .is-fail.is-zero {
  color: var(--el-text-color-placeholder);
  font-weight: 400;
}

@media (max-width: 900px) {
  .dsr-kpis {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .dsr-f--range {
    width: 100%;
  }
}

/* ---------- 生命周期回调 ---------- */
.dsr-cb {
  border: 1px solid var(--el-border-color-lighter, var(--el-border-color));
  border-radius: 12px;
  background: var(--el-bg-color);
}
.dsr-cb__head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  cursor: default;
}
.dsr-cb__title {
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.dsr-cb__meta {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.dsr-cb__body {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 0 12px 12px;
}
.dsr-cb__list {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.dsr-cb__label {
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
}
.dsr-cb__muted {
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}
.dsr-cb__grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 0 12px;
}
.dsr-cb__ops {
  display: flex;
  align-items: center;
  gap: 8px;
}

/* ---------- 批量重试结果弹窗 ---------- */
.dsr-bresult__sum {
  margin: 0 0 10px;
  font-size: 13px;
  color: var(--el-text-color-primary);
}
.dsr-bresult__sub {
  margin: 0 0 6px;
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
}
.dsr-bresult__list {
  max-height: 240px;
  margin: 0;
  overflow-y: auto;
  list-style: none;
  border: 1px solid var(--el-border-color-lighter, var(--el-border-color));
  border-radius: 8px;
}
.dsr-bresult__item {
  display: flex;
  align-items: baseline;
  gap: 10px;
  padding: 6px 10px;
}
.dsr-bresult__item + .dsr-bresult__item {
  border-top: 1px solid var(--el-border-color-lighter, var(--el-border-color));
}
.dsr-bresult__msg {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
