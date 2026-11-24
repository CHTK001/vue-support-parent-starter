<template>
  <CustomPopover :show="visible" @update:show="onMainShowChange" :width="340" :max-height="440" :anchor-el="anchorEl"
    popper-class="model-popover simple-model-popover">
    <!-- 键盘导航容器：焦点落在检索框时，↑↓/Enter/Esc 由这里统一接管 -->
    <div ref="panelRef" class="model-panel" tabindex="-1" @keydown="onKeydown">
      <!-- 顶部：检索框 + 「添加新提供商」（截图右上角的灰色链接） -->
      <div class="model-search-row">
        <div v-if="allModels.length > 1" class="model-search">
          <el-icon :size="14" class="model-search__ico">
            <Search16Filled />
          </el-icon>
          <input ref="searchInputRef" v-model="searchKw" class="model-search__input" type="text"
            :placeholder="t('chat.input.modelSearchPlaceholder')" />
          <button v-if="searchKw" type="button" class="model-search__clear" :aria-label="t('common.clear')"
            @click="searchKw = ''">
            <el-icon :size="12">
              <Dismiss16Regular />
            </el-icon>
          </button>
        </div>
        <button type="button" class="model-add" @click="goToModelSettings">
          <span aria-hidden="true">+</span>
          <span>{{ t('chat.input.addProvider') }}</span>
        </button>
      </div>

      <!-- 列表标题固定在滚动区外：滚动时它不动，读者始终知道这一段是什么 -->
      <div class="panel-caption panel-caption--list">
        <span>{{ t('chat.input.modelSectionTitle') }}</span>
        <span class="panel-caption__count">{{ filteredModels.length }}</span>
      </div>

      <!-- 所有模型列表 -->
      <div class="models-list" @scroll.passive="repositionInfoCard">
        <!-- 空状态：显示添加模型按钮 -->
        <div v-if="allModels.length === 0" class="empty-models">
          <!-- role/tabindex/键盘处理：空态下没有检索框与模型行，容器的 ↑↓/Enter 键盘导航
               对空列表直接返回，这个添加入口键盘用户原本够不到；补上后 :focus-visible 环也生效 -->
          <div class="add-model-btn" role="button" tabindex="0" @click="goToModelSettings"
            @keydown.enter.prevent="goToModelSettings" @keydown.space.prevent="goToModelSettings">
            <el-icon :size="14">
              <Add24Regular />
            </el-icon>
            <span>{{ t('chat.input.addModel') }}</span>
          </div>
          <div class="empty-hint">{{ t('chat.input.noModelsHint') }}</div>
        </div>

        <!-- 筛选后无匹配 -->
        <div v-else-if="filteredModels.length === 0" class="ctx-no-match">
          {{ t('common.contextSize.noMatch') }}
        </div>

        <!-- 模型列表：一行一个模型（名称 + 上下文 + 选中勾），不再有「当前模型」分区 -->
        <template v-else>
          <div v-for="(model, i) in filteredModels" :key="model.id" class="model-item"
            :class="{ 'model-item-active': currentModelId === model.id, 'is-active': i === activeIndex }"
            :title="getModelProviderName(model) || undefined" @click="handleSelect(model.id)"
            @mouseenter="onItemEnter(model, $event)" @mouseleave="onItemLeave">
            <div class="model-avatar">
              <!-- 模型 logo 缺失 / 加载失败 → 先回退到这一行真正接的上游通道（opencode / kilo），
                   最后才回退到它自己供应商的 logo，与模型管理卡片同一口径 -->
              <ProviderLogo
                v-if="!modelAvatarOf(model) || avatarFailed.has(model.id)"
                :pid="modelChannelBrand(model) || providerPidOf(model)"
                :name="modelChannelBrand(model) || getModelProviderName(model) || getModelDisplayName(model.modelName)"
                :size="20"
              />
              <Avatar v-else :src="modelAvatarOf(model) || undefined"
                :name="getModelDisplayName(model.modelName)" type="assistant" :round="false" fit="contain"
                class="w-full h-full" @error="avatarFailed.add(model.id)" />
            </div>
            <span class="model-item__name">{{ model.alias || getModelDisplayName(model.modelName) }}</span>
            <!-- 真实模型 id：展示名（别名/映射名）与 id 不同时补一枚小字，web 目录行 id ≠ 展示名时可见 -->
            <span v-if="modelIdHintOf(model)" class="model-item__id" :title="modelIdTitleOf(model)">{{
              modelIdHintOf(model) }}</span>
            <!-- 输入 → 输出能力图标：与模型管理卡片的 mc-caps 同一套 KIND_ICONS 与语义色，
                 这里只画图标不写文字（行高 30px，塞不下两行文案） -->
            <span class="model-item__io" :title="ioTitleOf(model)">
              <el-icon v-for="(k, i) in ioOf(model).input" :key="'io-in-' + i"
                class="io-i" :class="'kind-' + k" :size="13">
                <component :is="KIND_ICONS[k] || KIND_ICONS.text" />
              </el-icon>
              <el-icon class="io-arrow" :size="11"><ArrowRight24Regular /></el-icon>
              <el-icon v-for="(k, i) in ioOf(model).output" :key="'io-out-' + i"
                class="io-i" :class="'kind-' + k" :size="13">
                <component :is="KIND_ICONS[k] || KIND_ICONS.text" />
              </el-icon>
            </span>
            <!-- 上下文徽标：128K / 1M；无数据显示空（不占位） -->
            <span v-if="formatContextSize(getModelContextWindow(model))" class="model-ctx">
              {{ formatContextSize(getModelContextWindow(model)) }}
            </span>
            <el-icon v-if="currentModelId === model.id" :size="14" class="model-item__check">
              <Checkmark24Regular />
            </el-icon>
          </div>
        </template>
      </div>

      <div class="panel-foot">
        <span>{{ t('chat.input.hintNavigate') }}</span>
        <span>{{ t('chat.input.hintSelect') }}</span>
        <span>{{ t('chat.input.hintClose') }}</span>
      </div>
    </div>
  </CustomPopover>

  <!-- 悬停模型 → 右侧信息卡（能力 / 模态 / 成本 / 限制 / 元数据） -->
  <ModelInfoCard :model="hoverModel" :position="hoverPos" :provider-name="hoverProviderName"
    :width="INFO_CARD_WIDTH" :max-height="INFO_CARD_HEIGHT" @mouseenter="onCardEnter" @mouseleave="onCardLeave"
    @close="closeHoverCard" />
</template>

<script setup lang="ts">
import { computed, nextTick, onUnmounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElIcon } from 'element-plus'
import {
  Checkmark24Regular, Add24Regular, Search16Filled, Dismiss16Regular, ArrowRight24Regular,
  TextT24Regular, Image24Regular, Speaker224Regular, Video24Regular, Group24Regular,
  DocumentText24Regular,
} from '@vicons/fluent'
import CustomPopover from '../../ui/CustomPopover.vue'
import Avatar from '../../ui/Avatar.vue'
import ModelInfoCard from './ModelInfoCard.vue'
import ProviderLogo from '../../models/ProviderLogo.vue'
import { resolveModelChannelBrand } from '../../models/providerIcons'
import { deriveModelTraits } from '../../models/model.utils'
import {
  getModelDisplayName, getModelAvatarPath,
  getModelContextWindow, formatContextSize,
} from '@/utils/modelUtils'

interface Model {
  id: string
  modelName: string
  /** 用户配置的模型别名：有则优先展示 */
  alias?: string
  providerId?: string
  /** 后端 /api/providers 的原始字段：供应商 id */
  provider_id?: string
  model?: string
  modelType?: string
  description?: string
  /** 后端能力数组：{ task, traits }，用于派生模态与特性 */
  capabilities?: unknown
  context_window?: number | null
  max_tokens?: number | null
  config?: {
    inputCapabilities?: string[]
    outputCapabilities?: string[]
    features?: string[]
    contextWindow?: number | null
    maxOutputTokens?: number | null
  }
  /** 官方指标（sys_ai_model_metrics 快照合并进模型行） */
  metrics?: Record<string, any>
  isFavorite?: boolean
  thinkingEfforts?: string[]
}

interface Provider {
  id?: string
  /** 后端 /api/providers 的原始字段：供应商 id */
  provider_id?: string
  /** 后端原始字段：品牌标识（openai / cline …），供应商 logo 兜底用它 */
  provider?: string
  /** 后端原始字段：平台标识，品牌 id 的另一来源 */
  platform?: string
  name: string
  models?: Model[]
}

const props = defineProps<{
  visible: boolean
  anchorEl: HTMLElement | null
  models: Model[]
  providers: Provider[]
  currentModelId: string | null
}>()

const emit = defineEmits<{
  'update:visible': [value: boolean]
  'select': [modelId: string]
  'favorite-changed': [modelId: string, isFavorite: boolean]
}>()

const { t } = useI18n()

const allModels = computed(() => {
  // 按收藏优先排序
  const favorites = props.models.filter(m => m.isFavorite)
  const others = props.models.filter(m => !m.isFavorite)
  return [...favorites, ...others]
})

/** 检索关键词：按显示名 / 裸模型名 / 供应商名匹配，不区分大小写（空 = 不过滤） */
const searchKw = ref('')

/** 检索命中的模型（只影响展示，不改数据源与收藏顺序） */
const filteredModels = computed(() => {
  const kw = searchKw.value.trim().toLowerCase()
  if (!kw) return allModels.value
  return allModels.value.filter((m) =>
    getModelDisplayName(m.modelName).toLowerCase().includes(kw)
    || (m.alias || '').toLowerCase().includes(kw)
    || (m.model || '').toLowerCase().includes(kw)
    || getModelProviderName(m).toLowerCase().includes(kw),
  )
})

/** 键盘高亮行：与「当前生效模型」分离，↑↓ 只移动高亮，Enter 才真正切换 */
const activeIndex = ref(0)
const panelRef = ref<HTMLElement | null>(null)

/**
 * 键盘导航：↑↓ 移动、Enter 选中、Esc 关闭。
 *
 * <p>检索框聚焦时事件从 input 冒泡到面板容器，因此这里统一接管，
 * 不需要额外给 input 挂监听。</p>
 *
 * @param e 键盘事件
 */
function onKeydown(e: KeyboardEvent): void {
  const len = filteredModels.value.length
  if (!len) {
    return
  }
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    activeIndex.value = (activeIndex.value + 1) % len
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    activeIndex.value = (activeIndex.value - 1 + len) % len
  } else if (e.key === 'Enter') {
    e.preventDefault()
    const model = filteredModels.value[activeIndex.value]
    if (model) {
      handleSelect(model.id)
    }
  } else if (e.key === 'Escape') {
    e.preventDefault()
    closePanel()
  }
}

/**
 * 供应商 id：模型侧优先 providerId（模型管理页映射后的字段）→ provider_id（后端原始字段）
 * → 复合主键 id 的前缀（后端为 providerId:model）。
 *
 * @param model 模型行
 * @returns 供应商 id，取不到时返回空串
 */
function providerIdOfModel(model: Model): string {
  if (!model) {
    return ''
  }
  if (model.providerId) {
    return model.providerId
  }
  if (model.provider_id) {
    return model.provider_id
  }
  const id = model.id || ''
  const idx = id.indexOf(':')
  return idx > 0 ? id.slice(0, idx) : ''
}

/**
 * 供应商 id：供应商侧 id → provider_id（后端原始字段）
 *
 * @param provider 供应商行
 * @returns 供应商 id，取不到时返回空串
 */
function providerIdOfProvider(provider: Provider): string {
  return provider?.id || provider?.provider_id || ''
}

/**
 * 模型所属供应商名
 *
 * @param model 模型行
 * @returns 供应商展示名，未关联到时返回空串
 */
function getModelProviderName(model: Model): string {
  const pid = providerIdOfModel(model)
  if (!pid) return ''
  const provider = props.providers.find(p => providerIdOfProvider(p) === pid)
  return provider ? provider.name : ''
}

/**
 * 行内展示名与真实模型 id 不同时，补显真实模型 id。
 *
 * <p>web 目录行的 model 列存真实脚本模型 id、alias 存展示名，二者不同；
 * 普通供应商无别名时展示名即 id，不重复占位。</p>
 *
 * @param model 模型行
 * @returns 真实模型 id，与展示名一致时返回空串（不渲染）
 */
function modelIdHintOf(model: Model): string {
  const id = String(model.modelName || model.model || '').trim()
  if (!id) return ''
  const shown = String(model.alias || getModelDisplayName(id)).trim()
  return shown === id ? '' : id
}

/** id 小字的悬浮说明：真实 id + 目录描述（描述缺失时只给 id） */
function modelIdTitleOf(model: Model): string {
  const id = modelIdHintOf(model)
  const desc = String(model.description || '').trim()
  return desc ? `${id} — ${desc}` : id
}

/* ==================== 头像 / 输入输出能力图标 ==================== */

/** 模态种类 → 图标（与模型管理卡片 mc-caps 同一套 KIND_ICONS） */
const KIND_ICONS: Record<string, any> = {
  text: TextT24Regular,
  image: Image24Regular,
  audio: Speaker224Regular,
  video: Video24Regular,
  vector: Group24Regular,
  file: DocumentText24Regular,
}

/** 模态种类 → 中文（悬停提示用） */
const KIND_LABELS: Record<string, string> = {
  text: '文本',
  image: '图片',
  audio: '音频',
  video: '视频',
  vector: '向量',
  file: '文档',
}

/**
 * 模型 logo 加载失败的模型 id 集合。
 *
 * <p>路径存在 ≠ 资源存在：按模型名猜出来的品牌图可能 404，
 * 此时不能再退回首字头像，改用供应商 logo。</p>
 */
const avatarFailed = reactive(new Set<string>())

/** 模型专属 logo 路径；拿不到返回 null，由模板回退到供应商 logo */
function modelAvatarOf(model: Model): string | null {
  return getModelAvatarPath(model.modelName, getModelProviderName(model))
}

/**
 * 模型真正接的上游通道品牌 id（opencode / kilo / xort …）。
 *
 * <p>与「从供应商获取模型」弹窗行首的通道图标、模型管理卡片同一口径：
 * 免费聚合渠道下每个模型走不同上游，不能一律显示聚合供应商的 logo。
 * 解析不出返回空串，模板回退到供应商 logo。</p>
 *
 * @param model 模型行
 * @returns 品牌 id 或空串
 */
function modelChannelBrand(model: Model): string {
  return resolveModelChannelBrand(model)
}

/**
 * 供应商 logo 的品牌 id：供应商行的 provider / platform / id。
 *
 * @param model 模型行
 * @returns 品牌 id；取不到返回空串（ProviderLogo 里没有映射会渲染首字，不会报错）
 */
function providerPidOf(model: Model): string {
  const pid = providerIdOfModel(model)
  if (!pid) return ''
  const provider = props.providers.find(p => providerIdOfProvider(p) === pid)
  return provider?.provider || provider?.platform || provider?.id || provider?.name || ''
}

/**
 * 输入 / 输出能力种类：与模型管理卡片同源，都走 {@link deriveModelTraits}。
 *
 * @param model 模型行
 * @returns 输入、输出的种类列表（内部总有兜底值，不会是空数组）
 */
function ioOf(model: Model): { input: string[]; output: string[] } {
  const traits = deriveModelTraits(model || {})
  return {
    input: traits?.inputCapabilities || ['text'],
    output: traits?.outputCapabilities || ['text'],
  }
}

/** 图标悬停提示：「输入 文本 + 图片 → 输出 文本」 */
function ioTitleOf(model: Model): string {
  const io = ioOf(model)
  const label = (list: string[]) => list.map(k => KIND_LABELS[k] || k).join(' + ')
  return `输入 ${label(io.input)} → 输出 ${label(io.output)}`
}

function handleSelect(modelId: string) {
  emit('select', modelId)
  closePanel()
}

function closePanel() {
  emit('update:visible', false)
}

function goToModelSettings() {
  // 跳转到模型管理页面
  window.location.href = '/models'
}

function onMainShowChange(val: boolean) {
  emit('update:visible', val)
}

/* ==================== 悬停信息卡 ==================== */

/** 悬停中的模型（null = 不显示信息卡） */
const hoverModel = ref<Model | null>(null)
/** 信息卡的视口坐标（fixed），按条目位置算出 */
const hoverPos = ref<{ left: number; top: number } | null>(null)
/** 悬停条目元素：列表滚动时按它重新定位 */
const hoverTarget = ref<HTMLElement | null>(null)
/** 信息卡尺寸：定位计算与卡片渲染共用同一份，避免宽度不一致导致越界 */
const INFO_CARD_WIDTH = 252
const INFO_CARD_HEIGHT = 420
/** 延迟显示：沿列表快速划过时不逐个弹卡 */
const HOVER_OPEN_DELAY = 140
/** 延迟隐藏：条目与卡片之间有 8px 间隙，留出移动到卡片的时间 */
const HOVER_CLOSE_DELAY = 240
/** 卡片与条目的间距 / 视口留白 */
const CARD_GAP = 8
const VIEWPORT_PAD = 10

let openTimer: number | undefined
let closeTimer: number | undefined

const hoverProviderName = computed(() =>
  hoverModel.value ? getModelProviderName(hoverModel.value) : '',
)

/** 按条目位置把卡片放到条目右侧；右侧放不下则翻到左侧 */
function placeInfoCard(rect: DOMRect): { left: number; top: number } {
  let left = rect.right + CARD_GAP
  if (left + INFO_CARD_WIDTH > window.innerWidth - VIEWPORT_PAD) {
    left = rect.left - INFO_CARD_WIDTH - CARD_GAP
  }
  if (left < VIEWPORT_PAD) {
    left = VIEWPORT_PAD
  }
  // 贴近条目顶部；同时夹住视口上下边界，超高时由卡片内部滚动
  const top = Math.max(
    VIEWPORT_PAD,
    Math.min(rect.top, window.innerHeight - INFO_CARD_HEIGHT - VIEWPORT_PAD),
  )
  return { left, top }
}

/** 列表滚动后卡片跟随条目（条目被滚出可视区时直接收起） */
function repositionInfoCard() {
  if (!hoverModel.value || !hoverTarget.value) {
    return
  }
  const rect = hoverTarget.value.getBoundingClientRect()
  if (rect.bottom < 0 || rect.top > window.innerHeight) {
    closeHoverCard()
    return
  }
  hoverPos.value = placeInfoCard(rect)
}

/**
 * 指针进入模型条目：延迟后弹出信息卡
 *
 * @param model 悬停的模型行
 * @param event 鼠标事件（currentTarget 必须在同步段取出，回调里已被置空）
 */
function onItemEnter(model: Model, event: MouseEvent) {
  window.clearTimeout(closeTimer)
  // 同一行重复进入不重置计时，避免卡片反复重绘
  if (hoverModel.value?.id === model.id) {
    return
  }
  const target = event.currentTarget as HTMLElement | null
  window.clearTimeout(openTimer)
  openTimer = window.setTimeout(() => {
    hoverTarget.value = target
    hoverModel.value = model
    hoverPos.value = target ? placeInfoCard(target.getBoundingClientRect()) : null
  }, HOVER_OPEN_DELAY)
}

/** 指针离开模型条目：延迟收起，给移动到卡片留时间 */
function onItemLeave() {
  window.clearTimeout(openTimer)
  scheduleClose()
}

/** 指针进入信息卡：取消收起 */
function onCardEnter() {
  window.clearTimeout(closeTimer)
}

/** 指针离开信息卡：延迟收起 */
function onCardLeave() {
  scheduleClose()
}

/** 清空悬停态 */
function resetHover() {
  hoverModel.value = null
  hoverPos.value = null
  hoverTarget.value = null
}

function scheduleClose() {
  window.clearTimeout(closeTimer)
  closeTimer = window.setTimeout(resetHover, HOVER_CLOSE_DELAY)
}

/** 立即收起信息卡（面板关闭 / Esc / 点击外部 / 组件卸载） */
function closeHoverCard() {
  window.clearTimeout(openTimer)
  window.clearTimeout(closeTimer)
  resetHover()
}

onUnmounted(closeHoverCard)

/** 检索框元素：面板打开后自动聚焦，立即可输入 */
const searchInputRef = ref<HTMLInputElement | null>(null)

watch(() => props.visible, (newVal) => {
  if (!newVal) {
    // 面板关闭：收起信息卡 + 清空检索词（下次打开回到完整列表）
    closeHoverCard()
    searchKw.value = ''
    return
  }
  // 打开时键盘高亮落在「当前生效模型」上；找不到就落第一行
  const idx = filteredModels.value.findIndex(m => m.id === props.currentModelId)
  activeIndex.value = idx === -1 ? 0 : idx
  // 打开即聚焦检索框（弹层内容可能晚一拍挂载 → 短重试兜底；
  // 单模型变体不渲染检索框，重试耗尽后把焦点交给面板本身，键盘导航仍可用）
  void nextTick(() => {
    if (searchInputRef.value) {
      searchInputRef.value.focus()
      return
    }
    let tries = 0
    const timer = setInterval(() => {
      tries++
      if (searchInputRef.value) {
        searchInputRef.value.focus()
        clearInterval(timer)
      } else if (tries >= 10) {
        clearInterval(timer)
        panelRef.value?.focus()
      }
    }, 50)
  })
})

// 检索词变化后列表行被整体替换，旧悬停元素已失效 → 立即收起信息卡，避免卡片挂空行
watch(searchKw, () => {
  closeHoverCard()
  activeIndex.value = 0
})
</script>

<style scoped>
/* ===== 模型下拉面板（2026-11-08 目标 UI 对齐） =====
   面板本体的圆角与底色由 CustomPopover 外壳负责，这里只管内容排版。
   行高收到 30px、主行 13px、辅助 11px，与思考 / 智能体两个下拉完全同源。 */

.model-panel {
  display: flex;
  flex-direction: column;
  padding: 4px 4px 2px;
  outline: none;
}

/* 顶部一行：检索框在左、添加提供商在右，两者共用一条 28px 基线 */
.model-search-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 2px 4px 2px;
}

/* 分区标题：小号、字重 500、字距微收，只做定位不做强调 */
.panel-caption {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 8px 4px;
  color: var(--text-tertiary, var(--el-text-color-secondary));
  font-size: 11px;
  line-height: 16px;
  font-weight: 500;
  letter-spacing: 0.02em;
  user-select: none;
}

.panel-caption__count {
  font-weight: 400;
  font-variant-numeric: tabular-nums;
  color: var(--text-tertiary, var(--el-text-color-secondary));
}

/* 头像统一 20px、5px 圆角：列表行唯一的图形元素，左侧对齐、与 30px 行高成比例 */
.model-avatar {
  flex-shrink: 0;
  width: 20px;
  height: 20px;
  overflow: hidden;
  border-radius: 5px;
}

/* ===== 检索框：无描边、无填充，只有放大镜与一行占位文字（目标 UI 的极简形态） ===== */
.model-search {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  min-width: 0;
  height: 28px;
  padding: 0 4px;
  border: none;
  border-radius: 6px;
  background: transparent;
  transition: background-color 0.15s ease;
}

.model-search:focus-within {
  background: color-mix(in srgb, var(--text-primary, #0f172a) 4%, transparent);
}

.model-search__ico {
  flex-shrink: 0;
  color: var(--text-tertiary, var(--el-text-color-placeholder));
}

.model-search__input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  font-size: 13px;
  line-height: 18px;
  color: var(--text-primary, var(--el-text-color-primary));
}

.model-search__input::placeholder {
  color: var(--text-tertiary, var(--el-text-color-placeholder));
}

.model-search__clear {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  padding: 0;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: var(--text-tertiary, var(--el-text-color-secondary));
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.model-search__clear:hover {
  background: var(--bg-hover, var(--el-fill-color-dark));
  color: var(--text-primary, var(--el-text-color-primary));
}

/* 「添加新提供商」：右对齐的低对比文字链接，不抢列表的视觉权重 */
.model-add {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex-shrink: 0;
  height: 24px;
  padding: 0 4px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-tertiary, var(--el-text-color-secondary));
  font-size: 11px;
  line-height: 16px;
  cursor: pointer;
  transition: color 0.15s ease, background-color 0.15s ease;
}

.model-add:hover {
  color: var(--text-primary, var(--el-text-color-primary));
  background: color-mix(in srgb, var(--text-primary, #0f172a) 5%, transparent);
}

/* ===== 模型列表 ===== */
.panel-caption--list {
  margin-top: 2px;
}

.models-list {
  padding: 0 2px 2px;
  max-height: 300px;
  overflow-y: auto;
  overscroll-behavior: contain;
}

/* 行高 30px：与思考 / 智能体下拉同源，三个面板来回切不会跳高度 */
.model-item {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 30px;
  padding: 0 8px;
  border-radius: 6px;
  cursor: pointer;
  transition: background-color 0.12s ease;
}

.model-item:hover,
.model-item.is-active {
  background: color-mix(in srgb, var(--text-primary, #0f172a) 5%, transparent);
}

/* 选中项：底色再加一档，并保留行尾的勾（勾才是「这就是当前项」的硬信号） */
.model-item-active {
  background: color-mix(in srgb, var(--text-primary, #0f172a) 7%, transparent);
}

.model-item__name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-primary, var(--el-text-color-primary));
  font-size: 13px;
  line-height: 18px;
  font-weight: 500;
}

/* 真实模型 id 小字：等宽字体 + 三级色，行高仍 30px，超长省略、全文在 title */
.model-item__id {
  flex-shrink: 0;
  max-width: 42%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  line-height: 18px;
  color: var(--text-tertiary, var(--el-text-color-placeholder));
}

/* 输入 → 输出能力图标：与模型管理卡片的 mc-caps 同一套语义色，
   紧挨行尾上下文徽标之前，名字被挤掉时先压缩名字不压缩图标。
   中间的箭头与两侧图标等距，读起来就是「输入 → 输出」。 */
.model-item__io {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 3px;
}
.model-item__io .io-arrow {
  color: var(--text-tertiary, var(--el-text-color-placeholder));
  margin: 0 1px;
}
.io-i.kind-text { color: var(--el-color-primary); }
.io-i.kind-image { color: var(--el-color-warning); }
.io-i.kind-audio { color: var(--el-color-info); }
.io-i.kind-video { color: var(--el-color-danger); }
.io-i.kind-vector { color: var(--el-color-success); }
.io-i.kind-file { color: var(--el-color-info); }

/* 行尾上下文：128K / 1M。目标 UI 里是纯灰文字，不做胶囊底 */
.model-ctx {
  flex-shrink: 0;
  color: var(--text-tertiary, var(--el-text-color-secondary));
  font-size: 11px;
  line-height: 16px;
  font-variant-numeric: tabular-nums;
}

.model-item__check {
  flex-shrink: 0;
  color: var(--text-primary, var(--el-text-color-primary));
}

/* 页脚按键提示：与内容用一条极淡分割线隔开 */
.panel-foot {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 2px;
  padding: 6px 8px 2px;
  border-top: 1px solid var(--border-default, var(--el-border-color-lighter));
  color: var(--text-tertiary, var(--el-text-color-placeholder));
  font-size: 11px;
  line-height: 16px;
  user-select: none;
}

/* ===== 空态 ===== */
.empty-models {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 10px 8px 16px;
  text-align: center;
}

.add-model-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border: 1px dashed var(--border-strong, var(--el-border-color));
  border-radius: 8px;
  color: var(--text-secondary, var(--el-text-color-secondary));
  font-size: 12px;
  line-height: 18px;
  cursor: pointer;
  transition: color 0.15s ease, border-color 0.15s ease, background-color 0.15s ease;
}

.add-model-btn:hover {
  color: var(--el-color-primary);
  border-color: var(--el-color-primary);
  background: color-mix(in srgb, var(--el-color-primary) 5%, transparent);
}

.empty-hint {
  color: var(--text-tertiary, var(--el-text-color-placeholder));
  font-size: 12px;
  line-height: 18px;
}

/* 筛选后无匹配 */
.ctx-no-match {
  padding: 14px 12px;
  text-align: center;
  font-size: 12px;
  line-height: 18px;
  color: var(--text-tertiary, var(--el-text-color-placeholder));
}

/* 推理强度/分割线相关样式已随「思考等级」入口一起合并到 ChatInput 工具条（用户需求 4.2），此处不再保留。 */

/* 滚动条美化 */
.models-list::-webkit-scrollbar {
  width: 6px;
}

.models-list::-webkit-scrollbar-track {
  background: transparent;
}

.models-list::-webkit-scrollbar-thumb {
  background: var(--border-default, var(--el-border-color-lighter));
  border-radius: 999px;
}

.models-list::-webkit-scrollbar-thumb:hover {
  background: var(--color-text-gray);
}

/* 动效降级：系统开启「减少动态效果」时，悬停/聚焦底色直接到位。
   逐个列出，不写通配，避免把 el-icon / Avatar / CustomPopover 内部组件的合法过渡一起掐掉。 */
@media (prefers-reduced-motion: reduce) {
  .model-item,
  .model-search,
  .model-search__clear,
  .model-add,
  .add-model-btn {
    transition: none;
  }
}

/* 键盘焦点可见性：模型行 / 添加入口都是带 @click 的 div（不是可聚焦控件），
   浏览器不给默认焦点环，这里补一个与输入卡同色的光环。 */
.model-item,
.add-model-btn {
  outline: none;
}

.model-item:focus-visible,
.add-model-btn:focus-visible {
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--el-color-primary) 18%, transparent);
}
</style>
