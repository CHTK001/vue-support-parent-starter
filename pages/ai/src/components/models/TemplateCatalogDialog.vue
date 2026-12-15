<template>
  <ReDialog
    v-model="visible"
    title="模板库"
    width="800px"
    align-center
    append-to-body
    :close-on-click-modal="false"
    class="template-catalog"
  >
    <template #header>
      <div class="tc-header">
        <div class="tc-header-ico">
          <el-icon :size="20"><StorefrontOutlined /></el-icon>
        </div>
        <div class="tc-header-text">
          <span class="tc-header-title">模板库</span>
          <span class="tc-header-sub">从预置供应商模板一键添加</span>
        </div>
      </div>
    </template>

    <div class="tc-search">
      <el-icon class="tc-search-icon" :size="17"><SearchOutlined /></el-icon>
      <input
        v-model="keyword"
        class="tc-search-input"
        type="text"
        placeholder="搜索供应商，如 DeepSeek、千问、Gemini…"
      />
      <button v-if="keyword" type="button" class="tc-search-clear" aria-label="清空搜索" @click="keyword = ''">
        <el-icon :size="15"><CloseOutlined /></el-icon>
      </button>
    </div>

    <!--
      五类筛查签：官方厂商 / 聚合中转 / 云厂商 / 本地模型 / 自建网关。
      与关键词搜索叠加过滤（先按类、再按词）；「全部」清掉分类条件。
    -->
    <div class="tc-cats">
      <button
        type="button"
        class="tc-cat"
        :class="{ on: activeCategory === '' }"
        :aria-pressed="activeCategory === ''"
        @click="activeCategory = ''"
      >全部<span class="tc-cat-n">{{ templates.length }}</span></button>
      <button
        v-for="meta in PROVIDER_CATEGORY_META"
        :key="meta.key"
        type="button"
        class="tc-cat"
        :class="{ on: activeCategory === meta.key }"
        :aria-pressed="activeCategory === meta.key"
        @click="activeCategory = meta.key"
      >{{ meta.label }}<span class="tc-cat-n">{{ countOfCategory(meta.key) }}</span></button>
    </div>

    <div class="tc-stats">
      <span class="tc-stat-item">
        <span class="tc-stat-num">{{ templates.length }}</span>
        <span class="tc-stat-label">全部</span>
      </span>
      <span class="tc-stat-item">
        <span class="tc-stat-num">{{ filtered.length }}</span>
        <span class="tc-stat-label">匹配</span>
      </span>
    </div>

    <div class="tc-grid">
      <button
        v-for="tpl in filtered"
        :key="`${tpl.id}|${tpl.name}`"
        type="button"
        class="tc-card"
        :class="{ 'is-added': isAddedTemplate(tpl) }"
        :disabled="isAddedTemplate(tpl)"
        :aria-label="isAddedTemplate(tpl) ? `已添加：${tpl.name}` : `添加供应商：${tpl.name}`"
        @click="choose(tpl)"
      >
        <span class="tc-logo">
          <ProviderLogo :pid="tpl.id" :name="tpl.name" size="md" />
        </span>
        <span class="tc-info">
          <span class="tc-title">
            <span class="tc-name">{{ tpl.name }}</span>
            <span v-if="isHotTemplate(tpl)" class="tc-hot">热门</span>
            <span class="tc-kind">{{ categoryLabelOf(tpl) }}</span>
          </span>
          <span v-if="tpl.description" class="tc-desc">{{ tpl.description }}</span>
          <span class="tc-meta">
            <span v-if="tpl.protocol" class="tc-meta-item">{{ protocolLabel(tpl.protocol) }}</span>
            <span class="tc-meta-item">{{ tpl.defaultAuthMode ? authModeLabel(tpl.defaultAuthMode) : 'API Key' }}</span>
            <span v-if="tpl.defaultApiUrl" class="tc-meta-item tc-meta-url" :title="tpl.defaultApiUrl">{{ hostOf(tpl.defaultApiUrl) }}</span>
          </span>
          <span v-if="tpl.keywords?.length" class="tc-tags">
            <span v-for="kw in tpl.keywords.slice(0, 3)" :key="kw" class="tc-tag">{{ kw }}</span>
          </span>
        </span>
        <span class="tc-add" :class="{ 'is-added': isAddedTemplate(tpl) }">
          <el-icon v-if="!isAddedTemplate(tpl)" :size="14"><AddOutlined /></el-icon>{{ isAddedTemplate(tpl) ? '已添加' : '添加' }}
        </span>
      </button>
      <div v-if="filtered.length === 0" class="tc-no">
        <el-icon :size="40" style="opacity: 0.4"><SearchOutlined /></el-icon>
        <p>未找到匹配的供应商</p>
        <span>换个分类或关键词试试</span>
      </div>
    </div>
  </ReDialog>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import { SearchOutlined, CloseOutlined, AddOutlined, StorefrontOutlined } from '@vicons/material'
import ReDialog from '@repo/ui/re-dialog'
import ProviderLogo from './ProviderLogo.vue'
import { isHotTemplate, PROVIDER_CATEGORY_META, providerCategoryOf, type ProviderCategory } from './model.constants'

const props = defineProps<{ templates: any[]; addedIds?: string[] }>()
const emit = defineEmits<{ select: [template: any] }>()

const visible = ref(false)
const keyword = ref('')
/** 当前筛选拼音分类；空串 = 全部 */
const activeCategory = ref<ProviderCategory | ''>('')

const filtered = computed(() => {
  const k = keyword.value.trim().toLowerCase()
  const cat = activeCategory.value
  return props.templates.filter((t) => {
    // 先按类、再按词：两个条件叠加，命中任一空条件即放行
    if (cat && providerCategoryOf(t) !== cat) return false
    if (!k) return true
    return (
      t.name.toLowerCase().includes(k) ||
      (t.description || '').toLowerCase().includes(k) ||
      t.id.toLowerCase().includes(k) ||
      (t.protocol || '').toLowerCase().includes(k) ||
      (t.defaultApiUrl || '').toLowerCase().includes(k) ||
      (t.keywords || []).some((kw: string) => kw.toLowerCase().includes(k))
    )
  })
})

/** 某分类下的模板数（筛选签右侧的计数） */
const countOfCategory = (key: ProviderCategory) =>
  props.templates.filter((t) => providerCategoryOf(t) === key).length

/** 卡片上的分类小标 */
const categoryLabelOf = (tpl: any) =>
  PROVIDER_CATEGORY_META.find((m) => m.key === providerCategoryOf(tpl))?.label || ''

/** 协议小标：与 ProviderFormDialog 的协议分段同口径 */
const PROTOCOL_LABELS: Record<string, string> = {
  openai: 'OpenAI 兼容',
  'openai-response': 'OpenAI Response',
  anthropic: 'Anthropic',
  gemini: 'Gemini',
}
const protocolLabel = (p: string) => PROTOCOL_LABELS[p] || p

/** 鉴权小标：模板未声明时默认 API Key */
const AUTH_MODE_LABELS: Record<string, string> = {
  bearer: 'Bearer',
  api_key: 'API Key',
  none: '免登录',
  custom: '自定义头',
}
const authModeLabel = (m: string) => AUTH_MODE_LABELS[m] || 'API Key'

/** 端点域名小标（只显示主机名，长地址走 title） */
const hostOf = (url: string) => {
  try { return new URL(url).host } catch { return url }
}

/** 该平台是否已建过渠道：已添加的模板只展示状态，不再触发添加（与父组件过滤同口径，用户能分清「未收录」与「已添加」）。 */
const isAddedTemplate = (tpl: any): boolean =>
  tpl?.id !== 'router-group' && (props.addedIds || []).includes(String(tpl?.id || ''))

const choose = (tpl: any) => {
  if (isAddedTemplate(tpl)) return
  visible.value = false
  emit('select', tpl)
}

const open = () => {
  keyword.value = ''
  activeCategory.value = ''
  visible.value = true
}
defineExpose({ open })
</script>

<style scoped>
/* --mp-* 令牌原定义在 src/styles/modern-polish.css，但该文件在整个仓库里并不存在
   （main.js 也从未引入），所以 --mp-radius / -sm / -lg / --mp-shadow-pop 全是取不到值的
   空令牌：var() 无回退值时整条声明失效，圆角/阴影直接掉回初始值。
   已统一到本项目实际在用的 --el-radius-* 刻度（sm 6 / md 8 / lg 12 / xl 16）。 */
.tc-header {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
}
.tc-header-ico {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  border-radius: var(--el-radius-lg, 12px);
  color: var(--el-color-white);
  background: linear-gradient(135deg, var(--el-color-primary) 0%, var(--el-color-primary-light-3) 100%);
  box-shadow: 0 2px 8px color-mix(in srgb, var(--el-color-primary) 25%, transparent);
  flex-shrink: 0;
}
.tc-header-text {
  display: flex;
  flex-direction: column;
  line-height: 1.3;
}
.tc-header-title {
  text-align: left;
  font-size: 15px;
  font-weight: 700;
  color: var(--el-text-color-primary);
}
.tc-header-sub {
  font-size: 11.5px;
  color: var(--el-text-color-regular);
}

.tc-search {
  position: relative;
  display: flex;
  align-items: center;
  margin-bottom: 14px;
}
.tc-search-icon {
  position: absolute;
  left: 14px;
  color: var(--el-text-color-disabled);
  z-index: 1;
}
.tc-search-input {
  width: 100%;
  height: 42px;
  padding: 0 44px;
  border: 1px solid var(--el-border-color-light);
  border-radius: var(--el-radius-lg, 12px);
  background: var(--el-bg-color-overlay);
  color: var(--el-text-color-primary);
  font-size: 14px;
  outline: none;
  transition: border-color 0.18s ease, box-shadow 0.18s ease;
}
.tc-search-clear {
  position: absolute;
  right: 10px;
  display: inline-flex;
  border: none;
  background: transparent;
  color: var(--el-text-color-disabled);
  cursor: pointer;
  padding: 4px;
  border-radius: var(--el-radius-md, 8px);
  transition: all 0.15s ease;
}
.tc-search-clear:hover { color: var(--el-text-color-primary); background: var(--el-fill-color-light); }

/* 五类筛查签：官方厂商 / 聚合中转 / 云厂商 / 本地模型 / 自建网关。
   胶囊签不抢搜索框的视觉重心，选中态用主色填充一眼可辨。 */
.tc-cats {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 12px;
}
.tc-cat {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border: 1px solid var(--el-border-color-light);
  border-radius: var(--el-border-radius-round, 999px);
  background: transparent;
  color: var(--el-text-color-regular);
  font-size: 12px;
  line-height: 1.4;
  cursor: pointer;
  transition: all 0.15s ease;
}
.tc-cat:hover {
  border-color: color-mix(in srgb, var(--el-color-primary) 45%, var(--el-border-color-light));
  color: var(--el-color-primary);
}
.tc-cat.on {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary);
  color: var(--el-color-white);
}
.tc-cat-n {
  font-size: 11px;
  opacity: 0.72;
  font-variant-numeric: tabular-nums;
}
/* 卡片分类小标：比热门角标更弱一档，只作归属提示 */
.tc-kind {
  flex-shrink: 0;
  font-size: 10px;
  line-height: 1;
  padding: 2px 6px;
  border-radius: var(--el-border-radius-round);
  background: var(--el-fill-color);
  color: var(--el-text-color-secondary);
  white-space: nowrap;
}

.tc-stats {
  display: flex;
  gap: 14px;
  margin-bottom: 14px;
  padding: 8px 12px;
  background: var(--el-fill-color-light);
  border-radius: var(--el-radius-lg, 12px);
}
.tc-stat-item {
  display: flex;
  align-items: baseline;
  gap: 5px;
}
.tc-stat-num {
  font-size: 16px;
  font-weight: 700;
  color: var(--el-color-primary);
}
.tc-stat-label {
  font-size: 12px;
  color: var(--el-text-color-regular);
}

/*
 * 滚动交给外层 .l-dialog__body（LDialog 已设 flex:1 / min-height:0 / overflow-y:auto）。
 * 这里不要再设 max-height + overflow，否则形成「双层滚动容器」：
 * 卡片被内层网格卡在 420px，外层再套一层滚动条，两端滚动条互相抢焦点。
 */
.tc-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
  /* 描述文字（如 NewAPI「国产 API 聚合平台，支持 GPT、Claude…」）很长，
     网格项默认 min-width:auto 时最小内容宽会被撑开、整行溢出出横向滚动条。
     这里把网格自身与卡片的收缩下限钉死，超长文本一律走省略号（用户需求 1）。 */
  min-width: 0;
  overflow-x: hidden;
}
.tc-card {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 12px;
  border: 1px solid var(--el-border-color-light);
  border-radius: var(--el-radius-lg, 12px);
  background: var(--el-bg-color-overlay);
  cursor: pointer;
  transition: all 0.18s ease;
  position: relative;
  min-width: 0;
  max-width: 100%;
  font: inherit;
  text-align: left;
  color: inherit;
  width: 100%;
}
.tc-card:hover {
  border-color: color-mix(in srgb, var(--el-color-primary) 55%, var(--el-border-color-light));
  box-shadow: var(--el-box-shadow-light);
  transform: translateY(-1px);
}
.tc-card:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
}
.tc-card.is-added {
  cursor: default;
  opacity: 0.62;
}
.tc-card.is-added:hover {
  border-color: var(--el-border-color-light);
  box-shadow: none;
  transform: none;
}
.tc-card.is-added .tc-add.is-added {
  background: var(--el-fill-color);
  color: var(--el-text-color-regular);
}
.tc-logo { flex-shrink: 0; }
.tc-info {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
  gap: 3px;
  overflow: hidden;
}
.tc-title {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.tc-name {
  font-size: 13px;
  font-weight: 700;
  color: var(--el-text-color-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
/* 热门供应商角标：与列表置顶顺序（HOT_PROVIDER_IDS）同源，仅作视觉提示 */
.tc-hot {
  flex-shrink: 0;
  font-size: 10px;
  line-height: 1;
  padding: 2px 6px;
  border-radius: var(--el-border-radius-round);
  background: color-mix(in srgb, var(--el-color-warning) 16%, transparent);
  color: var(--el-color-warning-dark-2, var(--el-color-warning));
  font-weight: 600;
}
.tc-desc {
  font-size: 11px;
  color: var(--el-text-color-regular);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tc-tags {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
}
.tc-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 10px;
  color: var(--el-text-color-secondary);
}
.tc-meta-item { flex-shrink: 0; }
.tc-meta-url {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tc-tag {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: var(--el-border-radius-round);
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
  white-space: nowrap;
}
.tc-add {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex-shrink: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--el-color-primary);
  padding: 4px 8px;
  border-radius: var(--el-radius-md, 8px);
  background: var(--el-color-primary-light-9);
  transition: all 0.15s ease;
}
.tc-card:hover .tc-add {
  background: var(--el-color-primary);
  color: var(--el-color-white);
}
.tc-no {
  grid-column: 1 / -1;
  padding: 48px 0;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  color: var(--el-text-color-disabled);
}
.tc-no p { margin: 0; font-size: 14px; font-weight: 600; }
.tc-no span { font-size: 12px; }
</style>