<template>
  <el-drawer
    v-model="visible"
    title="模型能力 TOP 榜"
    size="780px"
    append-to-body
    class="mcap-drawer"
  >
    <div class="mcap-sub">
      按固定六维综合分降序（上下文窗口 / 推理 / 工具调用 / 多模态 / 输出速度 / 性价比，
      等权 0-100）。仅含已添加且启用的模型；无指标数据的模型不参与排序。
    </div>

    <div v-if="loading" class="mcap-loading">
      <el-icon class="is-loading" :size="22"><Loading /></el-icon>
      <span>正在加载榜单…</span>
    </div>

    <div v-else-if="loadError" class="mcap-empty" role="alert">
      <el-icon :size="36"><WarningFilled /></el-icon>
      <p>能力榜单加载失败</p>
      <span>{{ loadError }}</span>
      <ReButton @click="open(lastLimit)">重试</ReButton>
    </div>

    <div v-else-if="rows.length === 0" class="mcap-empty">
      <el-icon :size="36" style="opacity: 0.4"><TrendCharts /></el-icon>
      <p>暂无参与排序的模型</p>
      <span>先在指标库中采集模型指标，或同步渠道计费与目录</span>
    </div>

    <div v-else class="mcap-table-wrap">
      <table class="mcap-table">
        <thead>
          <tr>
            <th class="col-rank">#</th>
            <th class="col-model">模型</th>
            <th class="col-composite">综合分</th>
            <th v-for="c in DIM_COLS" :key="c.key" class="col-dim" :title="c.title">{{ c.label }}</th>
            <th class="col-op"></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, idx) in rows" :key="row.modelKey">
            <td class="col-rank">
              <span class="mcap-rank" :class="{ top: idx < 3 }">{{ idx + 1 }}</span>
            </td>
            <td class="col-model">
              <span class="mcap-model-name" :title="row.modelKey">{{ row.modelName || row.modelKey }}</span>
            </td>
            <td class="col-composite">
              <span class="mcap-composite">
                <span class="mcap-composite-bar" aria-hidden="true">
                  <i :style="{ width: compositePct(row) + '%' }"></i>
                </span>
                <span class="mcap-composite-num">{{ fmtScore(row.composite) }}</span>
              </span>
            </td>
            <td v-for="c in DIM_COLS" :key="c.key" class="col-dim">
              <span class="mcap-dim" :class="{ none: dimScore(row, c.key) === null }">
                {{ dimScore(row, c.key) === null ? '—' : fmtScore(dimScore(row, c.key)) }}
              </span>
            </td>
            <td class="col-op">
              <button type="button" class="mcap-radar-btn" title="查看该模型的能力雷达图" @click="emit('radar', row)">
                <el-icon :size="14"><DataAnalysis /></el-icon>雷达
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <template #footer>
      <span class="mcap-foot-note">{{ loadError ? '榜单暂不可用' : `共 ${rows.length} 个模型参与排序` }}</span>
    </template>
  </el-drawer>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { DataAnalysis, Loading, TrendCharts, WarningFilled } from '@element-plus/icons-vue'
import { modelMetricsApi } from '@/services/javaApi'
import ReButton from '@repo/ui/re-button'

/**
 * 模型能力 TOP 榜抽屉。
 *
 * <p>数据来自 {@code GET /api/model-capability/ranking?limit=}：已添加（启用）
 * 模型按固定六维综合分降序；行内「雷达」按钮交由父级打开单模型雷达弹窗。</p>
 */
const emit = defineEmits<{ radar: [row: any] }>()

const visible = ref(false)
const loading = ref(false)
const rows = ref<any[]>([])
const loadError = ref('')
const lastLimit = ref(20)

/** 六维列（key 与后端维度标识一致，label 为展示短名） */
const DIM_COLS = [
  { key: 'context', label: '上下文', title: '上下文窗口（对数归一）' },
  { key: 'reasoning', label: '推理', title: '推理（GPQA/AIME/LCR 回退智能指数）' },
  { key: 'tool_calling', label: '工具', title: '工具调用（Tau2 分数）' },
  { key: 'multimodal', label: '多模态', title: '多模态（MMMU-Pro 分数）' },
  { key: 'speed', label: '速度', title: '输出速度（tok/s 线性归一）' },
  { key: 'value', label: '性价比', title: '性价比（智能指数 ÷ 混合单价）' },
] as const

const open = async (limit = 20) => {
  visible.value = true
  loading.value = true
  loadError.value = ''
  lastLimit.value = limit
  rows.value = []
  try {
    const res: any = await modelMetricsApi.capabilityRanking(limit)
    let body = res
    while (body && typeof body === 'object' && !Array.isArray(body)) {
      if (body.success === false || body.ok === false) {
        throw new Error(body.message || body.msg || body.error || '查询失败')
      }
      if (!('data' in body)) break
      body = body.data
    }
    if (!Array.isArray(body)) throw new Error('服务未返回有效榜单，请重试')
    rows.value = body
  } catch (error) {
    console.error('加载能力榜单失败:', error)
    rows.value = []
    loadError.value = error instanceof Error ? error.message : '查询失败，请重试'
  } finally {
    loading.value = false
  }
}
defineExpose({ open })

const fmtScore = (v: any): string =>
  v === null || v === undefined ? '—' : Number(v).toFixed(1)

const compositePct = (row: any): number =>
  Math.max(0, Math.min(100, Number(row?.composite ?? 0)))

const dimScore = (row: any, key: string): number | null => {
  const v = row?.scores?.[key]
  return v === null || v === undefined ? null : Number(v)
}
</script>

<style scoped>
.mcap-sub { font-size: 12.5px; color: var(--el-text-color-secondary); margin-bottom: 14px; line-height: 1.6; }

.mcap-loading { display: flex; align-items: center; justify-content: center; gap: 10px; padding: 60px 0; color: var(--el-text-color-secondary); }
.mcap-empty { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 60px 0; color: var(--el-text-color-secondary); }
.mcap-empty p { margin: 6px 0 0; font-size: 14px; color: var(--el-text-color-primary); }
.mcap-empty span { font-size: 12px; }

.mcap-table-wrap { overflow-x: auto; }
.mcap-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.mcap-table th {
  text-align: left; font-weight: 600; color: var(--el-text-color-secondary);
  padding: 8px 10px; border-bottom: 1px solid var(--el-border-color-lighter);
  white-space: nowrap;
}
.mcap-table td { padding: 9px 10px; border-bottom: 1px solid var(--el-border-color-lighter); }
.mcap-table tbody tr:hover td { background: var(--el-fill-color-light); }

.col-rank { width: 44px; text-align: center; }
.col-model { min-width: 180px; }
.col-composite { width: 150px; }
.col-dim { width: 64px; text-align: right; }
.col-op { width: 76px; text-align: right; }

.mcap-rank {
  display: inline-flex; align-items: center; justify-content: center;
  min-width: 22px; height: 22px; border-radius: var(--radius-sm, 6px);
  color: var(--el-text-color-secondary); font-variant-numeric: tabular-nums;
}
.mcap-rank.top { background: var(--el-color-primary-light-9); color: var(--el-color-primary); font-weight: 700; }

.mcap-model-name { color: var(--el-text-color-primary); font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: block; max-width: 240px; }

.mcap-composite { display: flex; align-items: center; gap: 8px; }
.mcap-composite-bar { flex: 1; height: 6px; border-radius: 3px; background: var(--el-fill-color); overflow: hidden; min-width: 56px; }
.mcap-composite-bar i { display: block; height: 100%; border-radius: 3px; background: var(--el-color-primary); }
.mcap-composite-num { font-variant-numeric: tabular-nums; color: var(--el-text-color-primary); font-weight: 600; min-width: 34px; text-align: right; }

.mcap-dim { font-variant-numeric: tabular-nums; color: var(--el-text-color-regular); }
.mcap-dim.none { color: var(--el-text-color-placeholder); }

.mcap-radar-btn {
  display: inline-flex; align-items: center; gap: 4px;
  border: 1px solid var(--el-border-color); background: transparent;
  color: var(--el-text-color-regular); border-radius: var(--radius-sm, 6px);
  padding: 3px 8px; font-size: 12px; cursor: pointer;
  transition: color 0.15s var(--ease-out, ease), border-color 0.15s var(--ease-out, ease), background 0.15s var(--ease-out, ease);
}
.mcap-radar-btn:hover { color: var(--el-color-primary); border-color: var(--el-color-primary); background: var(--el-color-primary-light-9); }

.mcap-foot-note { font-size: 12px; color: var(--el-text-color-secondary); }
</style>
