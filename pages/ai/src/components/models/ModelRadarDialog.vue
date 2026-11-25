<template>
  <ReDialog
    v-model="visible"
    width="620px"
    align-center
    append-to-body
    class="model-radar-dialog"
  >
    <template #header>
      <div class="mrd-header">
        <div class="mrd-header-ico">
          <el-icon :size="20"><DataAnalysis /></el-icon>
        </div>
        <div class="mrd-header-text">
          <span class="mrd-header-title">能力雷达</span>
          <span class="mrd-header-sub">{{ radar?.modelName || modelName || '—' }}</span>
        </div>
      </div>
    </template>

    <!-- 加载态：指标查询走真实指标库，慢网络下给明确反馈 -->
    <div v-if="loading" class="mrd-loading">
      <el-icon class="is-loading" :size="22"><Loading /></el-icon>
      <span>正在加载指标…</span>
    </div>

    <template v-else-if="radar">
      <div class="mrd-composite">
        <span class="mrd-composite-num">{{ fmtScore(radar.composite) }}</span>
        <span class="mrd-composite-meta">
          <span class="mrd-composite-label">综合分</span>
          <span class="mrd-composite-sub">六维等权均值（0-100）</span>
        </span>
      </div>
      <ReEcharts :option="radarOption" height="300px" />
      <!--
        六维明细：原始值 + 归一化得分条。轴序与后端固定顺序一致
        （上下文 / 推理 / 工具调用 / 多模态 / 输出速度 / 性价比）。
      -->
      <ul class="mrd-dims">
        <li v-for="d in radar.dimensions" :key="d.key" class="mrd-dim">
          <span class="mrd-dim-label">{{ d.label }}</span>
          <span class="mrd-dim-value" :title="rawTitle(d)">{{ fmtRaw(d.value) }}</span>
          <span class="mrd-dim-bar" aria-hidden="true">
            <i :style="{ width: scorePct(d) + '%' }"></i>
          </span>
          <span class="mrd-dim-score">{{ fmtScore(d.score) }}</span>
        </li>
      </ul>
    </template>

    <div v-else class="mrd-empty">
      <el-icon :size="36" style="opacity: 0.4"><DataAnalysis /></el-icon>
      <p>该模型暂无指标数据</p>
      <span>同步渠道或采集指标后即可生成雷达图</span>
    </div>
  </ReDialog>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import ReDialog from '@repo/ui/re-dialog'
import ReEcharts from '@repo/ui/re-echarts'
import type { EChartsOption } from 'echarts'
import { DataAnalysis, Loading } from '@element-plus/icons-vue'
import { modelMetricsApi } from '@/services/javaApi'

/**
 * 单模型六维能力雷达弹窗。
 *
 * <p>数据来自 {@code GET /api/model-metrics/radar?model_key=}（真实指标库，
 * 固定六维 0-100 归一）；模型键由后端归一化，这里传原始模型名即可。
 * 通过 {@code open(modelKey, modelName)} 打开并拉取。</p>
 */
const visible = ref(false)
const loading = ref(false)
const modelName = ref('')
const radar = ref<any>(null)

const open = async (modelKey: string, name?: string) => {
  modelName.value = name || modelKey
  radar.value = null
  visible.value = true
  loading.value = true
  try {
    const res: any = await modelMetricsApi.radar(modelKey)
    // apiHttp 不拆信封：res.data = ApiResult{success,data}，雷达载荷在 data.data
    const body = res?.data ?? res
    if (body?.success === false) throw new Error(body?.message || '查询失败')
    radar.value = body?.data ?? null
  } catch (error) {
    console.error('加载能力雷达失败:', error)
    radar.value = null
  } finally {
    loading.value = false
  }
}
defineExpose({ open })

const radarOption = computed<EChartsOption>(() => {
  const r = radar.value
  const dims: any[] = r?.dimensions ?? []
  return {
    tooltip: { trigger: 'item' },
    legend: { show: false },
    radar: {
      indicator: dims.map((d) => ({ name: d.label, max: 100 })),
      radius: '62%',
      center: ['50%', '52%'],
      axisName: { color: 'var(--el-text-color-secondary)', fontSize: 12 },
      splitLine: { lineStyle: { type: 'dashed' } },
      splitArea: { show: false },
    },
    series: [
      {
        type: 'radar',
        symbolSize: 4,
        emphasis: { areaStyle: { opacity: 0.35 } },
        data: [
          {
            value: dims.map((d) => Number(d.score ?? 0)),
            name: r?.modelName || r?.modelKey || modelName.value,
            areaStyle: { opacity: 0.22 },
          },
        ],
      },
    ],
  } as EChartsOption
})

const fmtScore = (v: any): string =>
  v === null || v === undefined ? '—' : Number(v).toFixed(1)

const scorePct = (d: any): number =>
  Math.max(0, Math.min(100, Number(d?.score ?? 0)))

const fmtRaw = (v: any): string => {
  if (v === null || v === undefined) return '无数据'
  const n = Number(v)
  if (!isFinite(n)) return String(v)
  if (Math.abs(n) >= 1000) return n.toLocaleString('en-US', { maximumFractionDigits: 0 })
  return String(Math.round(n * 100) / 100)
}

const rawTitle = (d: any): string =>
  d?.value === null || d?.value === undefined
    ? `${d?.label ?? ''}：无数据（计 0 分）`
    : `${d?.label ?? ''}原始值：${d.value}`
</script>

<style scoped>
.mrd-header { display: flex; align-items: center; gap: 12px; }
.mrd-header-ico {
  width: 38px; height: 38px; border-radius: var(--radius-lg, 10px);
  display: flex; align-items: center; justify-content: center;
  background: var(--el-color-primary-light-9); color: var(--el-color-primary);
}
.mrd-header-text { display: flex; flex-direction: column; gap: 2px; }
.mrd-header-title { font-size: 16px; font-weight: 600; color: var(--el-text-color-primary); }
.mrd-header-sub { font-size: 12px; color: var(--el-text-color-secondary); }

.mrd-loading { display: flex; align-items: center; justify-content: center; gap: 10px; padding: 60px 0; color: var(--el-text-color-secondary); }

.mrd-composite { display: flex; align-items: center; gap: 12px; margin-bottom: 4px; }
.mrd-composite-num { font-size: 30px; font-weight: 700; color: var(--el-color-primary); font-variant-numeric: tabular-nums; }
.mrd-composite-meta { display: flex; flex-direction: column; gap: 1px; }
.mrd-composite-label { font-size: 13px; font-weight: 600; color: var(--el-text-color-primary); }
.mrd-composite-sub { font-size: 11.5px; color: var(--el-text-color-secondary); }

.mrd-dims { list-style: none; margin: 12px 0 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.mrd-dim { display: grid; grid-template-columns: 76px 92px 1fr 52px; align-items: center; gap: 10px; }
.mrd-dim-label { font-size: 12.5px; color: var(--el-text-color-secondary); }
.mrd-dim-value { font-size: 12.5px; color: var(--el-text-color-regular); text-align: right; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
.mrd-dim-bar { height: 6px; border-radius: 3px; background: var(--el-fill-color); overflow: hidden; }
.mrd-dim-bar i { display: block; height: 100%; border-radius: 3px; background: var(--el-color-primary); transition: width 0.3s var(--ease-out, ease); }
.mrd-dim-score { font-size: 12.5px; color: var(--el-text-color-primary); text-align: right; font-variant-numeric: tabular-nums; }

.mrd-empty { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 48px 0 40px; color: var(--el-text-color-secondary); }
.mrd-empty p { margin: 6px 0 0; font-size: 14px; color: var(--el-text-color-primary); }
.mrd-empty span { font-size: 12px; }
</style>
