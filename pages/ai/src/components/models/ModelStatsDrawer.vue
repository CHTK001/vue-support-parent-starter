<template>
  <el-drawer
    v-model="visible"
    title="模型统计"
    size="920px"
    append-to-body
    class="mstat-drawer"
  >
    <div v-if="loading" class="mstat-loading">
      <el-icon class="is-loading" :size="22"><Loading /></el-icon>
      <span>正在加载模型统计…</span>
    </div>

    <div v-else-if="loadError" class="mstat-empty" role="alert">
      <el-icon :size="36"><WarningFilled /></el-icon>
      <p>模型统计加载失败</p>
      <span>{{ loadError }}</span>
      <ReButton @click="open(lastLimit)">重试</ReButton>
    </div>

    <div v-else-if="!summary.total" class="mstat-empty">
      <el-icon :size="36" style="opacity: 0.4"><TrendCharts /></el-icon>
      <p>暂无模型指标数据</p>
      <span>先在指标库采集模型指标（Artificial Analysis）后再看统计</span>
    </div>

    <div v-else class="mstat-body">
      <!-- 概览 -->
      <div class="mstat-summary">
        <span class="mstat-chip">模型 <b>{{ summary.total }}</b></span>
        <span class="mstat-chip">有智能指数 <b>{{ summary.withIntelligence }}</b></span>
        <span class="mstat-chip">有价格 <b>{{ summary.withPrice }}</b></span>
        <span class="mstat-chip">有速度 <b>{{ summary.withSpeed }}</b></span>
      </div>

      <section v-for="card in cards" :key="card.key" class="mstat-card">
        <h4 class="mstat-card-title">{{ card.title }}</h4>
        <p v-if="card.desc" class="mstat-card-desc">{{ card.desc }}</p>
        <div v-if="!card.has" class="mstat-card-empty">暂无数据</div>
        <template v-else>
          <!-- 版本对比用表格，其余用 ECharts -->
          <table v-if="card.key === 'versions'" class="mstat-vtable">
            <thead>
              <tr><th>家族</th><th>版本</th><th>智能</th><th>价格(USD/M)</th><th>上下文</th></tr>
            </thead>
            <tbody>
              <template v-for="fam in data.versions" :key="fam.family">
                <tr v-for="(v, i) in fam.versions" :key="fam.family + ':' + v.model">
                  <td class="mstat-fam">{{ i === 0 ? fam.family : '' }}</td>
                  <td class="mstat-vmodel" :title="v.model">{{ v.model }}</td>
                  <td>{{ fmt(v.intelligence) }}</td>
                  <td>{{ fmt(v.price) }}</td>
                  <td>{{ v.contextWindow != null ? v.contextWindow.toLocaleString('en-US') : '—' }}</td>
                </tr>
              </template>
            </tbody>
          </table>
          <ReEcharts v-else :option="card.option" :height="card.height || '280px'" not-merge />
        </template>
      </section>
    </div>
  </el-drawer>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import ReEcharts from '@repo/ui/re-echarts'
import ReButton from '@repo/ui/re-button'
import type { EChartsOption } from 'echarts'
import { Loading, TrendCharts, WarningFilled } from '@element-plus/icons-vue'
import { modelMetricsApi } from '@/services/javaApi'

/**
 * 模型统计抽屉。
 *
 * <p>数据来自 {@code GET /api/model-metrics/stats}：一次返回智能 / 成本 / 价格散点 /
 * 能力指数 / 速度 / 延迟 / 上下文 / token 用量 / 同族版本对比，前端用 ReEcharts 渲染。
 * 全部取自真实指标库与本地用量，缺数据的图显示「暂无数据」，不伪造。</p>
 */
const visible = ref(false)
const loading = ref(false)
const loadError = ref('')
const lastLimit = ref(20)
const data = ref<any>({ summary: {}, intelligence: [], price: [], cost: [], speed: [], latency: [], context: [], capability: [], usage: [], versions: [] })

const summary = computed(() => ({
  total: data.value.summary?.total || 0,
  withIntelligence: data.value.summary?.withIntelligence || 0,
  withPrice: data.value.summary?.withPrice || 0,
  withSpeed: data.value.summary?.withSpeed || 0,
}))

const open = async (limit = 20) => {
  visible.value = true
  loading.value = true
  loadError.value = ''
  lastLimit.value = limit
  try {
    const res: any = await modelMetricsApi.stats(limit)
    let body = res
    while (body && typeof body === 'object' && !Array.isArray(body)) {
      if (body.success === false || body.ok === false) throw new Error(body.message || '查询失败')
      if (body.data !== undefined) { body = body.data; continue }
      break
    }
    data.value = body && body.summary !== undefined ? body : { summary: {}, intelligence: [], price: [], cost: [], speed: [], latency: [], context: [], capability: [], usage: [], versions: [] }
  } catch (e: any) {
    console.error('加载模型统计失败:', e)
    loadError.value = e?.message || '网络异常或服务暂不可用'
  } finally {
    loading.value = false
  }
}
defineExpose({ open })

const fmt = (v: any): string => (v == null || v === '' ? '—' : Number(v).toLocaleString('en-US', { maximumFractionDigits: 3 }))

/** 横向条形图：类别倒序，最高的放最上面 */
const hBarOption = (rows: any[], labelKey: string, valueKey: string, unit: string): EChartsOption => {
  const list = Array.isArray(rows) ? rows.filter((r) => r?.[valueKey] != null) : []
  const cats = list.map((r) => r[labelKey]).reverse()
  const vals = list.map((r) => Number(r[valueKey])).reverse()
  return {
    grid: { left: 8, right: 60, top: 8, bottom: 8, containLabel: true },
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
    xAxis: { type: 'value', name: unit, nameTextStyle: { fontSize: 10 }, axisLabel: { fontSize: 10 } },
    yAxis: { type: 'category', data: cats, axisLabel: { fontSize: 10, width: 150, overflow: 'truncate' } },
    series: [{ type: 'bar', data: vals, barMaxWidth: 14, label: { show: true, position: 'right', fontSize: 10 } }],
  } as EChartsOption
}

/** 智能 × 价格散点 */
const scatterOption = (rows: any[]): EChartsOption => {
  const pts = (Array.isArray(rows) ? rows : [])
    .filter((r) => r?.intelligence != null && r?.price != null)
    .map((r) => [Number(r.price), Number(r.intelligence), r.model])
  return {
    grid: { left: 8, right: 24, top: 16, bottom: 28, containLabel: true },
    tooltip: {
      trigger: 'item',
      formatter: (p: any) => `${p.data[2]}<br/>价格 $${p.data[0]} /M<br/>智能 ${p.data[1]}`,
    },
    xAxis: { type: 'value', name: '价格 $/M', nameTextStyle: { fontSize: 10 }, axisLabel: { fontSize: 10 } },
    yAxis: { type: 'value', name: '智能指数', nameTextStyle: { fontSize: 10 }, axisLabel: { fontSize: 10 } },
    series: [{ type: 'scatter', symbolSize: 9, data: pts }],
  } as EChartsOption
}

/** 能力指数均值柱：各基准 0-1 分，按均值降序 */
const capabilityOption = (rows: any[]): EChartsOption => {
  const list = (Array.isArray(rows) ? rows : []).filter((r) => r?.average != null)
    .slice().sort((a, b) => Number(b.average) - Number(a.average))
  return {
    grid: { left: 8, right: 24, top: 24, bottom: 8, containLabel: true },
    tooltip: { trigger: 'axis', formatter: (p: any) => { const it = list[p[0].dataIndex]; return `${it.label}<br/>均值 ${it.average}（样本 ${it.count}）` } },
    xAxis: { type: 'category', data: list.map((r) => r.label), axisLabel: { fontSize: 9, rotate: 35, interval: 0 } },
    yAxis: { type: 'value', name: '均值', nameTextStyle: { fontSize: 10 }, axisLabel: { fontSize: 10 } },
    series: [{ type: 'bar', data: list.map((r) => Number(r.average)), barMaxWidth: 22, label: { show: true, position: 'top', fontSize: 9, formatter: (p: any) => Number(p.value).toFixed(2) } }],
  } as EChartsOption
}

const cards = computed(() => {
  const d = data.value
  const mk = (key: string, title: string, desc: string, option: EChartsOption, has: boolean, height?: string) =>
    ({ key, title, desc, option, has, height })
  return [
    mk('intelligence', '智能指数 TOP', 'Artificial Analysis Intelligence Index，越高越好', hBarOption(d.intelligence, 'model', 'intelligence', '分'), d.intelligence?.length > 0),
    mk('price', '智能 × 价格', '右下=高智能低价（越靠右下越划算）', scatterOption(d.price), d.price?.length > 0, '300px'),
    mk('cost', '单任务成本', '跑完一轮 Intelligence Index 的平均成本（USD），越低越好', hBarOption(d.cost, 'model', 'cost', '$'), d.cost?.length > 0),
    mk('speed', '输出速度', '端到端输出速度（token/秒），越高越好', hBarOption(d.speed, 'model', 'speed', 'tok/s'), d.speed?.length > 0),
    mk('latency', '首 token 延迟', '首个回答 token 的秒数，越低越好', hBarOption(d.latency, 'model', 'latency', 's'), d.latency?.length > 0),
    mk('context', '上下文窗口', 'token 上限，越高越好', hBarOption(d.context, 'model', 'contextWindow', 'token'), d.context?.length > 0),
    mk('capability', '能力指数（基准均值）', '各基准在全部模型上的平均分（0-1），按均值降序', capabilityOption(d.capability), d.capability?.length > 0),
    mk('usage', 'Token 使用量', '本地实测用量按模型聚合（令牌），越高越常用', hBarOption(d.usage, 'model', 'tokens', 'token'), d.usage?.length > 0),
    mk('versions', '同族不同版本对比', '按模型家族分组（名称前缀），对比版本间智能 / 价格 / 上下文', {} as EChartsOption, d.versions?.length > 0),
  ]
})
</script>

<style scoped>
.mstat-loading { display: flex; align-items: center; justify-content: center; gap: 10px; padding: 60px 0; color: var(--el-text-color-secondary); }
.mstat-empty { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 48px 0 40px; color: var(--el-text-color-secondary); }
.mstat-empty p { margin: 6px 0 0; font-size: 14px; color: var(--el-text-color-primary); }

.mstat-body { display: flex; flex-direction: column; gap: 16px; }
.mstat-summary { display: flex; flex-wrap: wrap; gap: 8px; }
.mstat-chip { padding: 4px 12px; border-radius: 999px; background: var(--el-fill-color-light); font-size: 12.5px; color: var(--el-text-color-regular); }
.mstat-chip b { color: var(--el-color-primary); font-size: 13.5px; }

.mstat-card { border: 1px solid var(--el-border-color-lighter); border-radius: 10px; padding: 12px 14px; }
.mstat-card-title { margin: 0; font-size: 14px; font-weight: 600; color: var(--el-text-color-primary); }
.mstat-card-desc { margin: 3px 0 6px; font-size: 12px; color: var(--el-text-color-secondary); }
.mstat-card-empty { padding: 24px 0; text-align: center; font-size: 12.5px; color: var(--el-text-color-secondary); }

.mstat-vtable { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.mstat-vtable th { text-align: left; padding: 6px 8px; color: var(--el-text-color-secondary); font-weight: 500; border-bottom: 1px solid var(--el-border-color-lighter); }
.mstat-vtable td { padding: 5px 8px; border-bottom: 1px solid var(--el-border-color-lighter); color: var(--el-text-color-regular); }
.mstat-fam { font-weight: 600; color: var(--el-text-color-primary); }
.mstat-vmodel { max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
