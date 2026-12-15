<template>
  <!--
    触发字符选择器（/ 命令、@ 提及、$ 技能）。
    ── 贴光标弹出的紧凑列表：光标坐标由 ChatInput 用 Tiptap coordsAtPos 计算后传入，
       本组件只负责在视口内定位（position: fixed），不依赖输入卡布局，也不会被卡片裁切。
    ── 选中指示是一条会滑动的 pill（键盘上下键 / 悬停同一套），与 Lucian #451 一致。
    ── 条目：首字头像 + 名称（命中片段加粗）+ 类型标签；查询就是触发字符后面已经输入的文本。
  -->
  <div
    v-if="visible"
    ref="pickerRef"
    class="cmd-pop"
    :class="[
      `cmd-pop--${trigger}`,
      anchor ? `cmd-pop--${anchor.placement || 'bottom'}` : 'cmd-pop--legacy',
    ]"
    :style="popStyle"
  >
    <div
      ref="listRef"
      class="cmd-pop__list"
      role="listbox"
      :aria-label="listLabel"
    >
      <i class="cmd-pop__pill" aria-hidden="true" :style="pillStyle"></i>

      <button
        v-for="(item, index) in filteredCommands"
        :key="`${item?.providerId || 'item'}-${item?.name || index}`"
        type="button"
        class="cmd-pop__opt"
        role="option"
        :aria-selected="index === localSelectedIndex"
        :class="{ 'is-active': index === localSelectedIndex }"
        @mouseenter="hover(index)"
        @mousedown.prevent
        @click="handleSelect(item)"
      >
        <span class="cmd-pop__avatar" aria-hidden="true" :style="avatarStyle(item)">
          {{ initialOf(item) }}
        </span>
        <span class="cmd-pop__body">
          <span class="cmd-pop__name">
            <template v-for="(seg, si) in segments(item)" :key="si">
              <mark v-if="seg.hit">{{ seg.text }}</mark>
              <template v-else>{{ seg.text }}</template>
            </template>
          </span>
          <!-- # 片段没有独立描述列，条目自带的 description 就是正文预览（单行截断） -->
          <span v-if="trigger === 'prompt' && item?.description" class="cmd-pop__desc">{{ item.description }}</span>
        </span>
        <span v-if="trigger === 'prompt' && item?.source" class="cmd-pop__source"
          :class="`cmd-pop__source--${item.source}`">{{ item.source === 'fav' ? t('chat.input.promptSourceFav') : t('chat.input.promptSourceHistory') }}</span>
        <span class="cmd-pop__kind">{{ kindLabel(item) }}</span>
        <button v-if="trigger === 'prompt' && item?.source === 'history'" type="button" class="cmd-pop__save"
          :aria-label="t('chat.input.promptSave')" :title="t('chat.input.promptSave')"
          @mousedown.prevent.stop @click.stop="emit('save-prompt', item.fragment)">＋</button>
        <button v-if="trigger === 'prompt' && item?.source === 'fav'" type="button" class="cmd-pop__save"
          :aria-label="t('chat.input.promptDelete')" :title="t('chat.input.promptDelete')"
          @mousedown.prevent.stop @click.stop="emit('delete-prompt', item)">×</button>
      </button>

      <p v-if="!loading && filteredCommands.length === 0" class="cmd-pop__empty">
        {{ t('chat.input.noMatchCommand') }}
      </p>
      <p v-else-if="loading && filteredCommands.length === 0" class="cmd-pop__empty">
        {{ t('chat.input.menuLoading') }}
      </p>
    </div>

    <p class="cmd-pop__live" role="status" aria-live="polite">{{ liveText }}</p>
  </div>
</template>

<script setup lang="ts">
/**
 * 光标锚定的触发选择器。
 *
 * <p>键盘交互仍由 ChatInput 处理（编辑器保持焦点，方向键/回车/ Esc 转发到
 * {@code moveDown} / {@code moveUp} / {@code confirmSelection} / {@code close}），
 * 本组件只维护「本地选中项 + 滚动可见 + 播报」。</p>
 */
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

/** 视口锚点：left/top 为 client 坐标，placement 决定向上还是向下展开 */
interface CommandPickerAnchor {
  left: number
  top: number
  placement: 'top' | 'bottom'
}

const props = withDefaults(
  defineProps<{
    visible: boolean
    items: any[]
    query: string
    selectedIndex: number
    trigger: 'slash' | 'mention' | 'skill' | 'prompt'
    /** 候选集还在加载：空列表时显示「加载中」而不是「未找到」 */
    loading?: boolean
    /** 光标锚点；缺失时退化为视口居中偏下 */
    anchor?: CommandPickerAnchor | null
  }>(),
  { loading: false, anchor: null },
)

const emit = defineEmits<{
  'update:visible': [value: boolean]
  'update:selected-index': [value: number]
  select: [item: any]
  close: []
  /** # 历史片段存入收藏夹（正文） */
  'save-prompt': [text: string]
  /** # 收藏片段删除（条目本身，含 favIndex） */
  'delete-prompt': [item: any]
}>()

/** 单行高度：pill 位移与滚动定位共用同一常量。# 片段带正文预览行，比普通条目高一档。 */
const ROW = 38
const PROMPT_ROW = 52
/** pill 相对列表内容顶部的偏移（列表 5px 内边距） */
const PILL_TOP = 5
const rowHeight = computed(() => (props.trigger === 'prompt' ? PROMPT_ROW : ROW))

const pickerRef = ref<HTMLElement | null>(null)
const listRef = ref<HTMLElement | null>(null)
const localSelectedIndex = ref(0)

const popStyle = computed(() => {
  const anchor = props.anchor
  // 没有锚点（例如生成页的 composer 仍按旧口径挂载）时不写内联定位，
  // 由 .cmd-pop--legacy 回到「贴在输入卡上方、与卡片同宽」的绝对定位
  if (!anchor) return {}
  return {
    left: `${Math.round(anchor.left)}px`,
    top: `${Math.round(anchor.top)}px`,
  }
})

const pillStyle = computed(() => ({
  transform: `translateY(${localSelectedIndex.value * rowHeight.value}px)`,
  height: `${rowHeight.value}px`,
}))

const listLabel = computed(() => {
  if (props.trigger === 'prompt') return '提示词片段选择'
  if (props.trigger === 'skill') return '技能选择'
  return props.trigger === 'mention' ? '提及选择' : '命令选择'
})

const liveText = computed(() => {
  const list = filteredCommands.value
  if (!list.length) return props.loading ? '正在加载候选' : '没有匹配项'
  const active = list[localSelectedIndex.value]
  const name = active?.label || active?.name || ''
  return `已选 ${name}，第 ${localSelectedIndex.value + 1} 项，共 ${list.length} 项`
})

// 外部 selectedIndex → 内部
watch(
  () => props.selectedIndex,
  (val) => {
    localSelectedIndex.value = val
  },
  { immediate: true },
)

// 内部 → 外部
watch(localSelectedIndex, (val) => {
  emit('update:selected-index', val)
})

// 打开 / 查询变化时重置选中
watch(
  () => props.visible,
  (val) => {
    if (val) localSelectedIndex.value = 0
  },
)
watch(
  () => props.query,
  () => {
    localSelectedIndex.value = 0
  },
)

// 选中项变化时滚入可见区
watch(localSelectedIndex, () => {
  scrollToSelectedItem()
})

const filteredCommands = computed(() => {
  const q = (props.query || '').trim().toLowerCase()
  if (!q) return props.items
  return props.items.filter((item: any) => {
    const name = String(item?.name || '').toLowerCase()
    const label = String(item?.label || '').toLowerCase()
    const desc = String(item?.description || '').toLowerCase()
    return name.includes(q) || label.includes(q) || desc.includes(q)
  })
})

/** 名称命中片段：前 / 中 / 后三段，中间标红加粗 */
function segments(item: any): Array<{ text: string; hit: boolean }> {
  const text = String(item?.label || item?.name || '')
  const q = (props.query || '').trim()
  if (!q || !text) return [{ text, hit: false }]
  const index = text.toLowerCase().indexOf(q.toLowerCase())
  if (index < 0) return [{ text, hit: false }]
  return [
    { text: text.slice(0, index), hit: false },
    { text: text.slice(index, index + q.length), hit: true },
    { text: text.slice(index + q.length), hit: false },
  ].filter((seg) => seg.text.length > 0)
}

/** 首字头像 */
function initialOf(item: any): string {
  const text = String(item?.label || item?.name || '?').trim()
  return (text.charAt(0) || '?').toUpperCase()
}

/**
 * 头像色相：品牌渐变做基底，按名称哈希做 hue-rotate。
 *
 * <p>这样既只依赖 koi 令牌（不写死每种颜色），又能让相邻条目的头像可区分。</p>
 */
function avatarStyle(item: any): Record<string, string> {
  const text = String(item?.name || item?.label || '')
  let hash = 0
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) % 360
  }
  return { filter: `hue-rotate(${hash}deg)` }
}

/** 右侧类型标签：按 providerId 归类，未知回落触发字符 */
function kindLabel(item: any): string {
  const provider = String(item?.providerId || '').toLowerCase()
  if (provider === 'prompt') return '片段'
  if (provider === 'skill') return '技能'
  if (provider === 'mcp') return 'MCP'
  if (provider === 'file') return '文件'
  if (provider === 'image') return '图片'
  if (provider === 'knowledge') return '知识库'
  if (item?.builtin) return '内置'
  return props.trigger === 'prompt' ? '片段' : props.trigger === 'mention' ? '提及' : '命令'
}

function scrollToSelectedItem() {
  void nextTick(() => {
    const list = listRef.value
    if (!list) return
    const option = list.querySelectorAll<HTMLElement>('.cmd-pop__opt')[localSelectedIndex.value]
    if (!option) return
    const top = option.offsetTop - PILL_TOP
    const bottom = top + option.offsetHeight
    if (top < list.scrollTop) {
      list.scrollTop = top
    } else if (bottom > list.scrollTop + list.clientHeight) {
      list.scrollTop = bottom - list.clientHeight
    }
  })
}

function hover(index: number) {
  if (index === localSelectedIndex.value) return
  localSelectedIndex.value = index
}

const handleSelect = (item: any) => {
  emit('select', item)
}

const moveDown = () => {
  if (filteredCommands.value.length === 0) return
  localSelectedIndex.value = (localSelectedIndex.value + 1) % filteredCommands.value.length
}

const moveUp = () => {
  if (filteredCommands.value.length === 0) return
  localSelectedIndex.value =
    (localSelectedIndex.value - 1 + filteredCommands.value.length) % filteredCommands.value.length
}

const confirmSelection = () => {
  const item = filteredCommands.value[localSelectedIndex.value]
  if (item) emit('select', item)
}

const close = () => {
  emit('close')
}

defineExpose({
  moveDown,
  moveUp,
  confirmSelection,
  close,
})
</script>

<style scoped>
/* 浮层：贴光标、视口内定位；颜色/圆角/阴影/缓动全部取 koi 令牌 */
.cmd-pop {
  position: fixed;
  z-index: 2000;
  width: 232px;
  padding: 0;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-lg);
  background: var(--bg-elevated);
  box-shadow: var(--shadow-overlay-soft);
  transform-origin: 12px 0;
}

/* 向上展开：以底边为锚，避免遮挡光标所在行 */
.cmd-pop--top {
  transform: translateY(-100%);
  transform-origin: 12px 100%;
}

/* 旧口径（无光标锚点）：贴在输入卡上方、与卡片同宽。
   生成页 composer 仍用这个形态，改版不影响它。 */
.cmd-pop--legacy {
  position: absolute;
  right: -1px;
  bottom: calc(100% + 8px);
  left: -1px;
  width: auto;
}

.cmd-pop__list {
  position: relative;
  max-height: 244px;
  padding: 5px;
  overflow-y: auto;
  overscroll-behavior: contain;
}

/* 选中指示：一条随键盘/悬停滑动的 pill */
.cmd-pop__pill {
  position: absolute;
  top: 5px;
  right: 5px;
  left: 5px;
  height: 38px;
  border-radius: calc(var(--radius-md) + 2px);
  background: color-mix(in srgb, var(--text-primary) 7%, transparent);
  transition: transform 0.42s var(--ease-out);
  pointer-events: none;
}

.cmd-pop__opt {
  position: relative;
  display: flex;
  width: 100%;
  align-items: center;
  gap: 10px;
  height: 38px;
  padding: 0 9px;
  border: 0;
  border-radius: calc(var(--radius-md) + 2px);
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.cmd-pop__opt:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

.cmd-pop__avatar {
  display: grid;
  width: 26px;
  height: 26px;
  flex: none;
  place-items: center;
  border-radius: 50%;
  background: linear-gradient(145deg, var(--brand-400), var(--brand-600));
  box-shadow:
    inset 0 0 0 1px color-mix(in srgb, var(--text-inverse) 22%, transparent),
    inset 0 -3px 6px color-mix(in srgb, var(--text-primary) 12%, transparent);
  color: var(--text-inverse);
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: 0;
}

.cmd-pop__name {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  color: var(--text-secondary);
  font-size: 13.5px;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: color 0.15s var(--ease-out);
}

/* 条目主体：名称在上，# 片段的正文预览在下（两行条目比普通条目高一档） */
.cmd-pop__body {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 1px;
}

.cmd-pop__desc {
  overflow: hidden;
  color: var(--text-tertiary);
  font-size: 11.5px;
  line-height: 1.3;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cmd-pop--prompt .cmd-pop__opt {
  height: 52px;
}

.cmd-pop--prompt .cmd-pop__pill {
  height: 52px;
}

.cmd-pop__name mark {
  background: none;
  color: var(--text-primary);
  font-weight: 700;
}

.cmd-pop__opt.is-active .cmd-pop__name {
  color: var(--text-primary);
}

.cmd-pop__kind {
  flex: none;
  color: var(--text-tertiary);
  font-size: 11.5px;
}

.cmd-pop__source {
  flex: none;
  padding: 0 5px;
  border-radius: var(--radius-sm, 6px);
  font-size: 10.5px;
  line-height: 16px;
  white-space: nowrap;
  color: var(--text-tertiary);
  background: color-mix(in srgb, var(--text-primary) 6%, transparent);
}

.cmd-pop__source--fav {
  color: var(--el-color-primary);
  background: color-mix(in srgb, var(--el-color-primary) 10%, transparent);
}

.cmd-pop__save {
  flex: none;
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: none;
  border-radius: var(--radius-sm, 6px);
  background: transparent;
  color: var(--text-tertiary);
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}

.cmd-pop__save:hover {
  color: var(--el-color-primary);
  background: color-mix(in srgb, var(--el-color-primary) 10%, transparent);
}

.cmd-pop--prompt {
  width: min(340px, calc(100vw - 16px));
}

.cmd-pop__empty {
  margin: 0;
  padding: 14px 12px;
  color: var(--text-tertiary);
  font-size: 12.5px;
  text-align: center;
}

.cmd-pop__live {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

/* 滚动条：细、低对比，不打断列表节奏 */
.cmd-pop__list::-webkit-scrollbar {
  width: 6px;
}

.cmd-pop__list::-webkit-scrollbar-track {
  background: transparent;
}

.cmd-pop__list::-webkit-scrollbar-thumb {
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--text-primary) 14%, transparent);
}

@media (prefers-reduced-motion: reduce) {
  .cmd-pop,
  .cmd-pop *,
  .cmd-pop *::before,
  .cmd-pop *::after {
    animation-duration: 0.001ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.001ms !important;
  }
}
</style>
