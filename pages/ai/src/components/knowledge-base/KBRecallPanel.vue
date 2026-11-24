<!-- KnowledgeBasePage/KBRecallPanel.vue -->
<template>
  <div class="kb-search__panel flex w-full h-full flex-1 flex-col gap-4 overflow-hidden min-h-0">
    <!-- 输入区：问题 + TopK + 相似度阈值；回车即跑，与检索面板同一交互习惯 -->
    <div class="kb-search__box shrink-0">
      <div class="flex flex-col gap-3">
        <div class="kb-search__row items-start">
          <ReInput
            v-model="form.query"
            :placeholder="t('knowledge.recall.queryPlaceholder')"
            clearable
            class="flex-1 min-w-0"
            @keyup.enter="handleRun"
          />
          <ReButton type="primary" :icon="Aim" :loading="isRunning" :disabled="!canRun" @click="handleRun">
            {{ t('knowledge.recall.runBtn') }}
          </ReButton>
        </div>

        <div class="flex items-center gap-4 flex-wrap">
          <div class="flex-1 min-w-[200px] flex items-center gap-3">
            <span class="text-sm text-[var(--rm-text-secondary)] shrink-0">{{ t('knowledge.recall.topK') }}</span>
            <ReInputNumber v-model="form.topK" :min="1" :max="20" :step="1" class="w-28 shrink-0" />
          </div>
          <div class="flex-1 min-w-[260px] flex items-center gap-3">
            <span class="text-sm text-[var(--rm-text-secondary)] shrink-0">{{ t('knowledge.recall.similarity') }}</span>
            <ReInputNumber v-model="form.similarity" :min="0" :max="1" :step="0.05" :precision="2" class="w-28 shrink-0" />
            <span class="text-xs text-[var(--rm-text-disabled)]">{{ t('knowledge.recall.thresholdHint') }}</span>
          </div>
        </div>

        <!-- Embedding 未就绪：召回测试完全靠向量检索，引擎不可用先讲明，别让用户白跑 -->
        <p v-if="semanticUnavailable" class="kb-search__warn">
          <ReTag type="warning" size="small" class="shrink-0">{{ t('knowledge.recall.semanticOff') }}</ReTag>
          <span class="flex-1 min-w-0">{{ t('knowledge.recall.semanticOffHint') }}</span>
        </p>
      </div>
    </div>

    <!-- 结果区 -->
    <div v-if="hits.length > 0 || isRunning" class="flex-1 min-h-0 overflow-hidden flex flex-col">
      <div v-if="isRunning" class="flex-1 flex flex-col items-center justify-center text-[var(--rm-text-secondary)]">
        <el-icon class="animate-spin text-3xl"><Loading /></el-icon>
        <p class="text-sm mt-2">{{ t('knowledge.recall.running') }}</p>
      </div>

      <div v-else class="flex-1 min-h-0 flex flex-col overflow-hidden">
        <div class="flex justify-between items-center gap-2 mb-3 pb-2 border-b border-[var(--rm-border-light)]">
          <span class="text-sm font-medium">{{ t('knowledge.recall.hits', { count: hits.length, scanned: scanned, ms: elapsedMs }) }}</span>
          <ReSquareButton layout="square" size="small" class="kb-btn" :icon="Delete"
            :tip="t('knowledge.recall.clearResults')" @click="clearResults" />
        </div>

        <div class="kb-search__results flex-1 overflow-y-auto flex flex-col gap-2">
          <div
            v-for="(hit, index) in hits"
            :key="`${hit.doc_id}-${index}`"
            class="kb-search__result cursor-pointer flex flex-col gap-2"
            role="button"
            tabindex="0"
            @click="handleResultClick(hit)"
            @keydown.enter.prevent="handleResultClick(hit)"
            @keydown.space.prevent="handleResultClick(hit)"
          >
            <!-- 分数 + 排名：分数条按 0~1 线性映射，一眼比出高低 -->
            <div class="kb-search__head flex items-center justify-between gap-2 flex-wrap">
              <div class="kb-recall__score">
                <ReTag type="success" size="small">
                  {{ t('knowledge.recall.score') }} <b class="ml-1">{{ (hit.score ?? 0).toFixed(4) }}</b>
                </ReTag>
                <span class="kb-recall__bar"><i :style="{ width: barWidth(hit.score) }" /></span>
              </div>
              <span class="kb-search__rank">{{ String(hit.index || index + 1).padStart(2, '0') }}</span>
            </div>

            <!-- 来源文件 -->
            <div v-if="hit.file_name" class="kb-search__file">
              <ReTag type="info" size="small">{{ hit.file_name }}</ReTag>
            </div>

            <!-- 片段预览（未展开时截三行） -->
            <!-- eslint-disable-next-line vue/no-v-html —— highlightText 已先做 HTML 转义再高亮 -->
            <div
              class="kb-search__snippet kb-search-hl text-sm leading-relaxed"
              :class="{ 'line-clamp-3': !isExpanded(index) }"
              v-html="highlightText(hit.snippet || hit.content, form.query)"
            />

            <!-- 展开全文：人工评审要看完整分块，不只看截断片段 -->
            <div v-if="isExpanded(index)" class="kb-recall__full">{{ hit.content }}</div>

            <div class="flex items-center gap-3 flex-wrap">
              <ReButton type="primary" link size="small" @click.stop="toggleExpand(index)">
                {{ isExpanded(index) ? t('knowledge.recall.collapse') : t('knowledge.recall.expand') }}
              </ReButton>
              <span class="kb-recall__stats">
                <span>doc: {{ hit.doc_path }}</span>
                <span v-if="hit.is_image">{{ t('knowledge.recall.imageChunk') }}</span>
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 已跑但零命中：给可操作的建议（降阈值 / 调大 TopK / 换问法） -->
    <div v-else-if="hasRun" class="kb-search__hint">
      <p class="kb-search__hint-t">{{ t('knowledge.recall.notFound') }}</p>
      <p class="kb-search__hint-d">{{ t('knowledge.recall.notFoundHint') }}</p>
      <p v-if="docCount === 0" class="kb-search__warn">
        这个卷宗还没有可检索的文档，召回一定为空。
        <ReButton type="primary" link @click="emit('goFiles')">去上传文档</ReButton>
      </p>
      <ul class="kb-search__tips">
        <li>把<b>相似度阈值</b>调低（如 0.2）：阈值是命中的准入线，太高会滤掉大部分分块。</li>
        <li>把 <b>Top K</b> 调大：它决定最多返回多少条命中。</li>
        <li>换一种问法：向量检索按语义匹配，问句和关键词都可以试。</li>
      </ul>
    </div>

    <!-- 初始态：讲清楚这个工具测什么、怎么读结果 -->
    <div v-else class="kb-search__hint">
      <p class="kb-search__hint-t">{{ t('knowledge.recall.initial') }}</p>
      <p class="kb-search__hint-d">{{ t('knowledge.recall.initialHint') }}</p>
      <p v-if="docCount === 0" class="kb-search__warn">
        这个卷宗还没有文档，先上传并等待索引完成。
        <ReButton type="primary" link @click="emit('goFiles')">去文档</ReButton>
      </p>
      <ul class="kb-search__tips">
        <li>只做<b>向量检索</b>，不调用大模型：测的是「能不能召回」，不是「答得好不好」。</li>
        <li>关注<b>分数</b>与<b>排序</b>：真正相关的片段分数应明显高于无关内容。</li>
        <li>点任一条结果可直接打开对应文档的原文。</li>
      </ul>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * 知识库召回测试面板。
 *
 * <p>与 {@code KBSearchPanel}（关键词/混合检索）不同，本面板走后端
 * {@code POST /api/knowledge/bases/{id}/recall-test} 纯向量检索链路：
 * 输入问题 + TopK + 相似度阈值，返回本库 TopK 命中分块（来源文件名 + 分数 + 片段），
 * 供人工评审「该知识库能不能召回出预期内容」；全程不调用大模型。</p>
 *
 * <p>版式与交互沿用 {@code KBSearchPanel}（同一套 kb-search__* 设计层样式）；
 * 分数条、展开全文为召回测试特有。命中卡片点击后经 {@code resultClick} 交给宿主
 * 打开原文预览（与搜索结果同一条 {@code openFilePreview} 通路）。</p>
 */
import { ref, computed, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Aim, Loading, Delete } from '@element-plus/icons-vue'
import type { KnowledgeBase } from '@/stores/knowledgeBase'
import { usePopup } from '@/composables/usePopup'
import { knowledgeBaseApi } from '@/services/modules/knowledge-base.api'
import { highlightText } from './searchHighlight'
import ReButton from '@repo/ui/re-button'
import ReSquareButton from '@repo/ui/re-button'
import ReInput from '@repo/ui/re-input'
import ReInputNumber from '@repo/ui/re-input-number'
import ReTag from '@/components/ui/ReTag.vue'

/** 召回命中条目（后端 recall-test 的 hits 元素） */
interface RecallHit {
  /** 序号（按分数降序，1 起） */
  index: number
  /** 知识库ID */
  kb_id: string
  /** 文档ID（&lt;kb_id&gt;/&lt;相对路径&gt;） */
  doc_id: string
  /** 库内相对路径，可去读原文预览 */
  doc_path: string
  /** 来源文件名 */
  file_name: string
  /** 相似度分数（后端已 round4） */
  score: number
  /** 片段摘要（≤400 字） */
  snippet: string
  /** 完整分块内容（≤4000 字） */
  content: string
  /** 是否图片分块 */
  is_image: boolean
}

/** 组件属性 */
interface Props {
  /** 知识库列表 */
  knowledgeBases: KnowledgeBase[]
  /** 默认测试的知识库 ID */
  defaultKbId?: string | null
  /**
   * 当前库的文档数。
   *
   * <p>0 篇时提前告知「召回一定为空」，并给出去上传的入口；
   * 不传（undefined）则不显示该提示。</p>
   */
  docCount?: number
  /**
   * 语义检索是否不可用（由宿主按后端 /v2/rag/runtime-status 传入）。
   *
   * <p>召回测试完全依赖 Embedding，引擎不可用意味着无法进行；
   * 判断语义是否可用属于后端契约，本组件只接收结论并预警。</p>
   */
  semanticUnavailable?: boolean
}

const props = defineProps<Props>()

const emit = defineEmits<{
  /** 点击某条命中结果 */
  resultClick: [hit: RecallHit]
  /** 空库时引导去文档视图 */
  goFiles: []
}>()

const { t } = useI18n()
const { toast } = usePopup()

/** 测试表单：TopK / 阈值缺省与后端口径一致（6 / 0.35） */
const form = ref({
  query: '',
  topK: 6,
  similarity: 0.35,
})

/** 是否运行中 */
const isRunning = ref(false)
/** 是否已执行过测试 */
const hasRun = ref(false)
/** 命中结果 */
const hits = ref<RecallHit[]>([])
/** 过滤前的候选总数 */
const scanned = ref(0)
/** 后端耗时 */
const elapsedMs = ref(0)
/** 展开了全文的行（按下标） */
const expanded = ref<Record<number, boolean>>({})

/** 是否可以运行（需选定知识库且问题非空） */
const canRun = computed(() => {
  return Boolean(props.defaultKbId) && form.value.query.trim().length > 0
})

/** 执行召回测试 */
async function handleRun() {
  if (!canRun.value) {
    toast.warning(t('knowledge.recall.selectKbWarning'))
    return
  }
  if (!props.defaultKbId) {
    toast.warning(t('knowledge.recall.selectKbWarning'))
    return
  }

  isRunning.value = true
  hasRun.value = false
  hits.value = []
  expanded.value = {}

  try {
    // 前端先做一遍宽松夹取，后端仍会严格校验（1~20 / 0~1）
    const topK = Math.min(20, Math.max(1, Math.round(Number(form.value.topK) || 6)))
    const similarity = Math.min(1, Math.max(0, Number(form.value.similarity)))
    if (Number.isNaN(similarity)) {
      form.value.similarity = 0.35
    }

    const response = await knowledgeBaseApi.recallTestKnowledgeBase(
      props.defaultKbId,
      form.value.query.trim(),
      topK,
      Number.isNaN(similarity) ? 0.35 : similarity,
    )

    hits.value = response.hits || []
    scanned.value = response.scanned ?? 0
    elapsedMs.value = response.elapsed_ms ?? 0
    hasRun.value = true

    if (hits.value.length === 0) {
      toast.info(t('knowledge.recall.notFound'))
    } else {
      toast.success(t('knowledge.recall.hits', { count: hits.value.length, scanned: scanned.value, ms: elapsedMs.value }))
    }
  } catch (error: any) {
    console.error('召回测试失败:', error)
    toast.error(error?.response?.data?.detail || error?.message || t('knowledge.recall.runFailed'))
  } finally {
    isRunning.value = false
  }
}

/** 清空结果 */
function clearResults() {
  hits.value = []
  hasRun.value = false
  expanded.value = {}
}

/**
 * 某行是否展开了全文。
 *
 * @param index 结果下标
 * @returns 是否展开
 */
function isExpanded(index: number): boolean {
  return !!expanded.value[index]
}

/**
 * 切换某行的全文展开。
 *
 * @param index 结果下标
 */
function toggleExpand(index: number) {
  expanded.value[index] = !expanded.value[index]
}

/**
 * 分数条宽度：0~1 线性映射为百分比，封顶兜底。
 *
 * @param score 相似度分数
 * @returns CSS 宽度
 */
function barWidth(score: number): string {
  const pct = Math.max(0, Math.min(1, Number(score) || 0)) * 100
  return `${Math.max(2, pct).toFixed(1)}%`
}

/**
 * 处理结果点击：交给宿主打开原文预览。
 *
 * @param hit 被点击的命中
 */
function handleResultClick(hit: RecallHit) {
  emit('resultClick', hit)
}

// 切换知识库时清空上次结果，避免结果与当前库不对应
watch(() => props.defaultKbId, (newKbId, oldKbId) => {
  if (oldKbId && newKbId !== oldKbId) {
    clearResults()
    form.value.query = ''
  }
})
</script>
