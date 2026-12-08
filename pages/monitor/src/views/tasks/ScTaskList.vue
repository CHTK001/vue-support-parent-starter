<template>
  <div class="task-list fade-in">
    <ReSkeleton v-if="!loadError" :loading="loading" :rows="3" :count="1" animated>
      <div class="summary-row">
        <ReStatCard
          size="compact"
          v-for="(s, i) in summary"
          :key="s.label"
          :title="s.label"
          :value="s.value"
          :icon-color="statMeta[i].color"
        >
          <template #icon><component :is="statMeta[i].icon" /></template>
          <template #value><ReCountup :value="s.value" /></template>
        </ReStatCard>
      </div>
    </ReSkeleton>

    <ReCard layout="simple" :radius="12" :padding="14" shadow="never">
      <div class="filter-bar">
        <ReSelect v-model="filters.monitorId" placeholder="选择资产" class="filter-select" clearable filterable
          :data="monitors.map((m: MonitorItem) => ({ label: `${m.monitorName} (${m.monitorHost})`, value: String(m.id) }))" />
        <ReSelect v-model="filters.taskType" placeholder="任务类型" class="filter-select" clearable
          :data="[{ label: '全部', value: '' }, { label: '健康检查', value: 'HEALTH' }, { label: '指标采集', value: 'COLLECT' }, { label: '告警任务', value: 'ALERT' }, { label: '自定义', value: 'CUSTOM' }]" />
        <span class="filter-divider"></span>
        <ReButton show-text icon="RefreshLeft" plain @click="fetchList">刷新</ReButton>
        <ReButton show-text icon="Plus" type="primary" :disabled="loading || !!loadError" @click="openAdd">新增任务</ReButton>
      </div>
    </ReCard>

    <ReErrorState v-if="loadError" :type="loadErrorType" :description="loadError" :loading="loading" @retry="fetchList" />
    <ReTable v-else :data="filtered" :loading="loading" border stripe class="task-table" :config="{ pagination: { enable: false }, toolbar: { enable: false } }" table-id="task-list">
      <ReTableColumn prop="taskName" label="任务名称" min-width="160">
        <template #default="{ row }"><span class="name-cell">{{ row.taskName }}</span></template>
      </ReTableColumn>
      <ReTableColumn prop="taskType" label="任务类型" width="100" align="center">
        <template #default="{ row }">
          <ReTag :class="['type-tag', typeClass(row.taskType)]" effect="plain" >{{ typeLabel(row.taskType) }}</ReTag>
        </template>
      </ReTableColumn>
      <ReTableColumn label="所属资产" width="130" align="center">
        <template #default="{ row }">
          <span v-if="monitorMap.get(row.monitorId)" class="dim">{{ monitorMap.get(row.monitorId).monitorName }}</span>
          <span v-else class="dim">—</span>
        </template>
      </ReTableColumn>
      <ReTableColumn prop="taskCron" label="Cron" width="140" align="center" />
      <ReTableColumn prop="taskStatus" label="运行状态" width="100" align="center">
        <template #default="{ row }">
          <ReTag v-if="row.taskStatus" :class="['status-pill', statusClass(row.taskStatus)]" effect="plain" >
            {{ statusLabel(row.taskStatus) }}
          </ReTag>
          <span v-else class="dim">—</span>
        </template>
      </ReTableColumn>
      <ReTableColumn prop="taskEnabled" label="启用" width="70" align="center">
        <template #default="{ row }">
          <ReSwitch
            :model-value="row.taskEnabled === 1"
            :loading="row._toggling"

            inline-prompt
            active-text="开"
            inactive-text="关"
            @change="handleToggleEnabled(row)"
          />
        </template>
      </ReTableColumn>
      <ReTableColumn prop="lastRunTime" label="最近执行" width="160" align="center">
        <template #default="{ row }">
          <span class="dim">{{ fmtTime(row.lastRunTime) }}</span>
        </template>
      </ReTableColumn>
      <ReTableColumn prop="createTime" label="创建时间" width="160" align="center">
        <template #default="{ row }">
          <span class="dim">{{ fmtTime(row.createTime) }}</span>
        </template>
      </ReTableColumn>
      <ReTableColumn label="操作" width="160" fixed="right">
        <template #default="{ row }">
          <ReButton text @click="handleTrigger(row.id)">采集</ReButton>
          <ReButton text @click="editRow(row)">编辑</ReButton>
          <ReButton text type="danger" @click="handleDelete(row.id)">删除</ReButton>
        </template>
      </ReTableColumn>
    </ReTable>

    <ReDialog append-to-body v-model="showDialog" :title="editId ? '编辑任务' : '新增采集任务'" width="520" :height="460" destroy-on-close confirm-text="保存" cancel-text="取消" compact :footer-hidden="false" @confirm="handleSave" @cancel="showDialog = false">
      <ReForm :model="form" label-position="top" class="task-form">
        <ReFormItem label="任务名称"><ReInput v-model="form.taskName" placeholder="例如：Redis 健康检查" /></ReFormItem>
        <ReFormItem label="所属资产">
          <ReSelect v-model="form.monitorId" style="width:100%" placeholder="请选择资产"
            :data="monitors.map((m: MonitorItem) => ({ label: `${m.monitorName} (${m.monitorHost}:${m.monitorPort})`, value: m.id }))" />
        </ReFormItem>
        <ReFormItem label="任务类型">
          <ReSelect v-model="form.taskType" style="width:100%"
            :data="[{ label: '健康检查 (HEALTH)', value: 'HEALTH' }, { label: '指标采集 (COLLECT)', value: 'COLLECT' }, { label: '告警任务 (ALERT)', value: 'ALERT' }, { label: '自定义 (CUSTOM)', value: 'CUSTOM' }]" />
        </ReFormItem>
        <ReFormItem label="采集方式">
          <ReSelect v-model="form.provider" style="width:100%"
            :data="[{ label: '本机采集（自动：sysinformer / metrics，不可用回退 OSHI）', value: 'LOCAL' }, { label: '终端命令 (TERMINAL)', value: 'TERMINAL' }, { label: 'HTTP 接口 (HTTP)', value: 'HTTP' }, { label: 'Prometheus (PROMETHEUS)', value: 'PROMETHEUS' }]" />
        </ReFormItem>
        <ReFormItem v-if="form.provider === 'HTTP'" label="HTTP 地址">
          <ReInput v-model="form.httpUrl" placeholder="http://host:port/actuator/prometheus" />
        </ReFormItem>
        <ReFormItem label="任务配置 (JSON)">
          <ReInput v-model="form.collectConfig" type="textarea" :rows="3" placeholder='{"host":"192.168.1.10","port":6379}' />
        </ReFormItem>
        <ReFormItem label="Cron 表达式">
          <ReInput v-model="form.taskCron" placeholder="0/30 * * * * ?" />
          <div class="cron-preview">
            <span v-if="cronError" class="cron-err">{{ cronError }}</span>
            <span v-else-if="cronNext" class="dim">下次执行：{{ cronNext }}</span>
          </div>
        </ReFormItem>
        <ReFormItem label="描述"><ReInput v-model="form.taskDescription" placeholder="任务说明" /></ReFormItem>
        <ReFormItem label="启用状态"><ReSwitch v-model="form.taskEnabled" :active-value="1" :inactive-value="0" /></ReFormItem>
      </ReForm>
    </ReDialog>

    <ReCard v-if="!loadError" layout="simple" :radius="14" :padding="0" shadow="never">
      <template #header>
        <div class="bars-head">
          <div class="bars-title-wrap">
            <ReIcon name="PieChart" :size="18" />
            <span class="bars-title">任务状态分布</span>
          </div>
          <span class="bars-sub">按 taskType 统计 | 高度=任务数</span>
        </div>
      </template>
      <div class="bars-body">
        <div v-if="tasks.length" ref="chartEl" class="bars-chart"></div>
        <div v-else class="bars-empty">暂无任务，新增任务后展示类型分布</div>
      </div>
    </ReCard>
  </div>
</template>

<script setup lang="ts" name="ReTaskList">
import { ref, computed, onMounted, onBeforeUnmount, nextTick, watch } from 'vue'
import { CronExpressionParser } from 'cron-parser'
import { message } from '@repo/core'
import { usePersistentFilters } from '@repo/utils'
import { getTasks, saveTask, delTask, getMonitors, setTaskEnabled, triggerCollect } from '../../api'
import type { MonitorItem } from '../../api/monitorApi'
import ReErrorState, { type ErrorStateType } from '@repo/ui/re-error-state'
import { useEchart } from '@repo/ui/hooks/useEchart'

const tasks = ref<any[]>([])
const monitors = ref<any[]>([])
const monitorMap = ref(new Map<number, any>())
const loading = ref(false)
const loadError = ref('')
const loadErrorType = ref<ErrorStateType>('error')
const showDialog = ref(false)
const editId = ref<number | null>(null)
const form = ref<any>({ taskType: 'COLLECT', taskEnabled: 1 })
/** 筛选持久化：localStorage 记忆 + 路由 query 同步，切走再回来不丢筛选 */
const { filters } = usePersistentFilters({
  key: 'monitor.taskList',
  defaults: { monitorId: '', taskType: '' },
  queryKeys: ['monitorId', 'taskType'],
})
// 旧持久化数据可能保留数字 ID，统一到 URL 与选项使用的字符串类型。
filters.monitorId = String(filters.monitorId ?? '')

const summary = computed(() => [
  { label: '任务总数', value: tasks.value.length, color: 'var(--el-color-primary)' },
  { label: '已启用', value: tasks.value.filter(r => r.taskEnabled === 1).length, color: 'var(--el-color-success)' },
  { label: '已禁用', value: tasks.value.filter(r => r.taskEnabled === 0).length, color: 'var(--el-color-info)' },
  { label: '最近执行', value: tasks.value.filter(r => r.lastRunTime).length, color: 'var(--el-color-primary)' },
])

/** 纯展示：摘要卡图标与配色（对齐 tokens --metric-* / --status-*），与 summary 按下标一一对应 */
const statMeta = computed(() => [
  { icon: 'DataLine', color: 'var(--metric-cpu)' },
  { icon: 'Open', color: 'var(--status-success)' },
  { icon: 'TurnOff', color: 'var(--text-tertiary)' },
  { icon: 'Timer', color: 'var(--el-color-primary)' },
])

const filtered = computed(() => {
  let r = tasks.value
  if (filters.monitorId) r = r.filter(x => String(x.monitorId) === String(filters.monitorId))
  if (filters.taskType) r = r.filter(x => x.taskType === filters.taskType)
  return r
})

/** 时间展示统一处理：截到秒、T 换空格；空值显示占位符 */
const fmtTime = (v?: string) => (v ? v.slice(0, 19).replace('T', ' ') : '—')

/** 任务分布 2D 柱状图：容器与绘制回调交给 useEchart（动态加载 echarts + 尺寸自适应 + dispose） */
const chartEl = ref<HTMLElement | null>(null)
const drawTaskBars = (chart: import('echarts').ECharts) => {
  const counts: Record<string, number> = {}
  tasks.value.forEach(t => { counts[t.taskType || 'CUSTOM'] = (counts[t.taskType || 'CUSTOM'] || 0) + 1 })
  const entries = Object.entries(counts)
  // echarts 画的是 canvas，读不了 CSS 变量；渲染前解析成真实色值。
  const css = getComputedStyle(document.documentElement)
  const tokenColor = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback
  const typeColor: Record<string, string> = {
    HEALTH: tokenColor('--status-success', '#16c916'),
    COLLECT: tokenColor('--el-color-primary', '#1677ff'),
    ALERT: tokenColor('--status-warning', '#ff9730'),
    CUSTOM: tokenColor('--text-tertiary', '#8d9196'),
  }
  chart.setOption({
    grid: { left: 8, right: 16, top: 28, bottom: 4, containLabel: true },
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
    xAxis: { type: 'category', data: entries.map(([t]) => typeLabel(t)), axisTick: { alignWithLabel: true } },
    yAxis: { type: 'value', minInterval: 1 },
    series: [{
      name: '任务数',
      type: 'bar',
      barWidth: 28,
      label: { show: true, position: 'top' },
      data: entries.map(([t, count]) => ({ value: count, itemStyle: { color: typeColor[t] || tokenColor('--el-color-info', '#909399') } })),
    }],
  })
}
const { render: renderChart } = useEchart(chartEl, drawTaskBars)

const typeClass = (t: string) => {
  const map: Record<string, string> = { HEALTH: 'green', COLLECT: 'blue', ALERT: 'orange', CUSTOM: 'gray' }
  return map[t] || 'gray'
}
const typeLabel = (t: string) => {
  const map: Record<string, string> = { HEALTH: '健康', COLLECT: '采集', ALERT: '告警', CUSTOM: '自定义' }
  return map[t] || t
}
const statusClass = (s: string) => {
  const map: Record<string, string> = { RUNNING: 'on', STOPPED: 'off', ERROR: 'err' }
  return map[s] || 'off'
}
const statusLabel = (s: string) => {
  const map: Record<string, string> = { RUNNING: '运行中', STOPPED: '已停止', ERROR: '异常' }
  return map[s] || s
}

/**
 * 归一化后端任务实体到前端展示结构
 *
 * 后端字段: monitorTaskName/monitorTaskCron/monitorTaskEnabled/serviceType/provider/lastRunTime
 * 前端字段: taskName/taskCron/taskEnabled/taskType/taskStatus(派生)
 */
const normalizeTask = (raw: any) => {
  const enabled = raw.monitorTaskEnabled ?? raw.taskEnabled ?? 0
  return {
    ...raw,
    taskName: raw.taskName ?? raw.monitorTaskName,
    taskCron: raw.taskCron ?? raw.monitorTaskCron,
    taskEnabled: enabled,
    taskType: raw.taskType ?? raw.serviceType ?? raw.provider ?? 'COLLECT',
    taskStatus: raw.taskStatus ?? (enabled === 1 ? 'RUNNING' : 'STOPPED'),
  }
}

let listRequestId = 0
const fetchList = async () => {
  const requestId = ++listRequestId
  loading.value = true
  try {
    const [t, m] = await Promise.all([
      filters.monitorId ? getTasks(Number(filters.monitorId)) : getTasks(),
      getMonitors(),
    ])
    if (requestId !== listRequestId) return
    tasks.value = (t || []).map(normalizeTask)
    monitors.value = m
    monitorMap.value = new Map(m.map((x: any) => [x.id, x]))
    loadError.value = ''
    // 数据变化后重绘分布图（容器 v-if 刚挂载时需等 DOM 更新完成）
    await nextTick()
    renderChart()
  } catch (e: any) {
    if (requestId === listRequestId) {
      const status = e.response?.status
      loadErrorType.value = status === 401 || status === 403 ? 'auth'
        : status === 404 ? 'notFound'
        : status >= 500 ? 'server'
        : ['ERR_NETWORK', 'ECONNABORTED', 'ETIMEDOUT'].includes(e.code) ? 'network' : 'error'
      loadError.value = e.message || '任务数据加载失败，请重新加载。'
    }
  } finally {
    if (requestId === listRequestId) loading.value = false
  }
}

/** 筛选变更即时重查：切换资产后按新 monitorId 重新拉取任务列表（此前只在挂载时查一次，切筛选不刷新） */
watch(() => filters.monitorId, () => { void fetchList() })

/** Cron 实时校验 + 下次执行时间预览（输入防抖 300ms；预览仅提示，最终以后端保存校验为准） */
const cronError = ref('')
const cronNext = ref('')
let cronTimer: ReturnType<typeof setTimeout> | null = null
const pad2 = (n: number) => String(n).padStart(2, '0')
const fmtLocal = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
const calcCron = () => {
  cronError.value = ''
  cronNext.value = ''
  const expr = (form.value.taskCron || '').trim()
  if (!expr) return
  // 后端用 Spring CronTrigger 解析（固定 6 段：秒 分 时 日 月 周）；
  // cron-parser 对 5 段 unix crontab 也放行，这里先按段数对齐后端口径再解析
  const parts = expr.split(/\s+/)
  if (parts.length !== 6) {
    cronError.value = `Cron 表达式需为 6 段格式：秒 分 时 日 月 周，当前 ${parts.length} 段`
    return
  }
  try {
    // cron-parser v5 的 next() 返回 luxon DateTime（toJSDate），v4 返回 Date；这里做兼容取值
    const next = CronExpressionParser.parse(expr).next() as unknown as { toJSDate?: () => Date; toDate?: () => Date }
    const d = next?.toJSDate?.() ?? next?.toDate?.() ?? new Date(String(next))
    cronNext.value = fmtLocal(d)
  } catch (e: any) {
    cronError.value = e?.message || 'Cron 表达式无法解析'
  }
}
watch(() => form.value.taskCron, () => {
  if (cronTimer) clearTimeout(cronTimer)
  cronTimer = setTimeout(calcCron, 300)
})
watch(showDialog, open => {
  if (!open) {
    if (cronTimer) { clearTimeout(cronTimer); cronTimer = null }
    cronError.value = ''
    cronNext.value = ''
  }
})
onBeforeUnmount(() => { listRequestId++; if (cronTimer) clearTimeout(cronTimer) })

const openAdd = () => { editId.value = null; form.value = { taskType: 'COLLECT', taskEnabled: 1, collectConfig: '', provider: 'LOCAL' }; showDialog.value = true; calcCron() } /* provider 缺省 LOCAL：DDL NOT NULL 无默认，缺字段 insert 失败；调度端 ProviderType.of(null) 亦兜底 LOCAL */
const editRow = (row: any) => { editId.value = row.id; form.value = { ...row }; showDialog.value = true; calcCron() }

/** 提交载荷：前端表单字段映射回后端实体列 */
const toBackendPayload = (f: any) => {
  // HTTP 采集的地址统一写入 collectConfig.url，与 ServerHttpProvider 的读取口径一致；
  // 表单单独给一个 URL 框，避免用户手拼 JSON 拼错键名。
  let collectConfig = f.collectConfig
  if (f.provider === 'HTTP' && f.httpUrl) {
    let cfg: Record<string, unknown> = {}
    try { cfg = JSON.parse((collectConfig || '').trim() || '{}') } catch { cfg = {} }
    cfg.url = String(f.httpUrl).trim()
    collectConfig = JSON.stringify(cfg)
  }
  return {
    id: f.id,
    monitorId: f.monitorId,
    monitorTaskName: f.taskName,
    serviceType: f.taskType,
    provider: f.provider,
    collectConfig,
    monitorTaskCron: f.taskCron,
    monitorTaskTimeout: f.monitorTaskTimeout,
    monitorTaskEnabled: f.taskEnabled,
    monitorTaskRemark: f.taskDescription || f.monitorTaskRemark,
  }
}

const handleSave = async () => {
  // 保存前同步校验：JSON 合法性 + Cron 必填 + Cron 可解析；失败提示且不关弹窗、不发请求
  const cfg = (form.value.collectConfig || '').trim()
  if (cfg) {
    try { JSON.parse(cfg) } catch (e: any) {
      message.error(`任务配置不是合法 JSON：${e?.message || e}`)
      return
    }
  }
  const cron = (form.value.taskCron || '').trim()
  if (!cron) { message.error('请填写 Cron 表达式'); return }
  calcCron()
  if (cronError.value) { message.error(cronError.value); return }
  try { await saveTask(editId.value as number, toBackendPayload(form.value)); showDialog.value = false; await fetchList() } /* 新增(editId=null)走 POST /task 创建；原 `|| 0` 会发 PUT /task/0 更新不存在的记录（后端无 upsert），任务永不落库 */
  catch (e: any) { message.error(e.message || '保存失败') }
}

const handleDelete = async (id: number) => {
  try { await message.confirm('确认删除该任务？'); await delTask(id); await fetchList() }
  catch (e: any) { if (!e) return; message.error(e.message || '删除失败') }
}

const handleTrigger = async (id: number) => {
  try {
    await triggerCollect(id)
    message.success('已触发采集，结果稍后可在列表「最近执行」查看')
    // 立即回拉列表，让 lastRunTime（最近执行）第一时间可见
    await fetchList()
  } catch (e: any) { message.error(e.message || '触发失败') }
}

const handleToggleEnabled = async (row: any) => {
  row._toggling = true
  try {
    const newEnabled = row.taskEnabled === 1 ? 0 : 1
    await setTaskEnabled(row.id, newEnabled === 1)
    row.taskEnabled = newEnabled
    message.success(newEnabled === 1 ? '任务已启用' : '任务已暂停')
  } catch (e: any) {
    message.error(e.message || '操作失败')
  } finally {
    row._toggling = false
  }
}

onMounted(fetchList)
</script>

 <style scoped>
.fade-in { animation: fadeIn 0.35s ease both; }
@keyframes fadeIn { from { opacity: 0; transform: translateY(8px) } to { opacity: 1; transform: none } }

.task-list { display: flex; flex-direction: column; gap: 14px; }
.summary-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 14px;
}
/* 统计卡视觉（圆角/无边框/双层柔光/悬停上浮）由 ReStatCard 的 re-surface 基线提供，
   此处不再覆写一遍，避免与基线重复且互相打架。 */

.filter-bar {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.filter-bar :deep(.filter-select) { flex: 0 1 200px; min-width: 160px; }
.filter-divider {
  width: 1px;
  height: 24px;
  background: var(--border-subtle);
}

.task-table {
  border-radius: var(--border-radius);
  overflow: hidden;
  box-shadow: var(--shadow-card);
}
.task-table :deep(.el-table__header th) {
  background: var(--bg-fill);
  color: var(--text-secondary);
  font-weight: 600;
  font-size: 12px;
  padding: 10px 12px;
}
.task-table :deep(.el-table__row td) { padding: 9px 12px; }
.task-table :deep(.el-table__row) {
  transition: background-color var(--transition-base);
}
.task-table :deep(.el-table__row:hover) {
  background: color-mix(in srgb, var(--brand-500) 6%, transparent) !important;
}
.dim { color: var(--text-tertiary); font-size: 11.5px; }

.type-tag { font-size: 11px; font-weight: 600; padding: 1px 6px; }
.type-tag.green { color: var(--status-success); }
.type-tag.blue { color: var(--metric-cpu); }
.type-tag.orange { color: var(--metric-disk); }
.type-tag.gray { color: var(--text-tertiary); }
.status-pill { font-size: 11px; font-weight: 600; }
.status-pill.on { color: var(--status-success); }
.status-pill.off { color: var(--text-tertiary); }
.status-pill.err { color: var(--status-error); }

.task-form :deep(.el-form-item__label) {
  font-weight: 500;
  color: var(--text-secondary);
  font-size: 13px;
}


.bars-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
.bars-title-wrap { display: flex; align-items: center; gap: 8px; }
.bars-title { font-size: 14px; font-weight: 600; color: var(--text-primary); }
.bars-sub { font-size: 11.5px; color: var(--text-tertiary); }
.bars-body { width: 100%; }
.bars-chart { width: 100%; height: 220px; }
.bars-empty {
  height: 180px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-tertiary);
  font-size: 13px;
}

.cron-preview { min-height: 18px; margin-top: 4px; font-size: 12px; }
.cron-err { color: var(--status-error); }

.task-list :deep(.el-switch),
.task-list :deep(.el-button) {
  cursor: pointer;
}
.task-list :deep(.el-button:focus-visible),
.task-list :deep(.el-switch:focus-visible) {
  box-shadow: var(--focus-ring);
  outline: none;
}

@media (max-width: 768px) {
  .summary-row { grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 10px; }
  .filter-bar :deep(.filter-select) { flex-basis: 100%; min-width: 0; }
  .filter-divider { display: none; }
}
 </style>
