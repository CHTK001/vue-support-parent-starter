<template>
  <div
    class="lu-slot"
    :class="{ 'is-dragover': dragover, 'has-photo': !!previewUrl, 'is-disabled': disabled }"
    :tabindex="disabled ? -1 : 0"
    role="button"
    :aria-label="text"
    :aria-disabled="disabled"
    @click="open"
    @keydown.enter.prevent="open"
    @keydown.space.prevent="open"
    @dragover.prevent="dragover = true"
    @dragleave.prevent="dragover = false"
    @drop.prevent="onDrop"
    @paste="onPaste"
  >
    <input
      ref="inputRef"
      type="file"
      :accept="accept"
      :multiple="multiple"
      class="lu-input"
      :class="inputClass"
      :disabled="disabled"
      @change="onInputChange"
    />
    <img
      v-if="previewUrl"
      :src="previewUrl"
      class="lu-preview"
      :class="[`lu-preview--${fit}`, previewClass]"
      :style="previewStyle"
      :alt="alt"
    />
    <div v-else class="lu-empty">
      <!-- #empty：调用方可整体替换空态（如 ReID 的双行文案）；默认给图标 + 主/次文案 -->
      <slot name="empty">
        <el-icon :size="iconSize"><component :is="icon" /></el-icon>
        <span class="lu-empty-text">{{ text }}<template v-if="subtext"><br />{{ subtext }}</template></span>
      </slot>
    </div>
    <span
      v-if="clearable && previewUrl && !disabled"
      class="lu-clear"
      :class="`lu-clear--${clearVariant}`"
      role="button"
      tabindex="0"
      :title="clearTitle"
      :aria-label="clearTitle"
      @click.stop="emit('clear')"
      @keydown.enter.stop.prevent="emit('clear')"
      @keydown.space.stop.prevent="emit('clear')"
    >
      <el-icon><Close /></el-icon>
    </span>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, type Component } from 'vue'
import { Close, UploadFilled } from '@element-plus/icons-vue'

/**
 * 图像库通用上传槽：把「点击选图 + 拖放落图 + Ctrl+V 粘贴 + 预览 + 清除」
 * 收敛成一个组件，供人脸登记弹窗、人脸库（搜人/查重/比对/批量导入）与
 * ReID 登记弹窗复用 —— 此前四处分头手写 drop 区 + 隐藏 input + paste 处理，
 * 行为细节（能否拖放、能否粘贴、清除入口形态）各自漂移。
 *
 * <p><strong>职责边界</strong>：组件只负责「把用户选到的文件交出来」和展示预览，
 * 不做类型 / 大小 / 分辨率 / 单双脸校验 —— 这些口径各页面不同（人脸登记
 * 10MB/100px/单脸预检，批量导入按文件名映射姓名，ReID 走 submit 前预检），
 * 一律由调用方在 {@code picked} 回调里自行把握。</p>
 *
 * <p><strong>E2E 锚点兼容</strong>：历史验收脚本依赖
 * {@code .fe-dialog input.fe-hidden}、{@code .fl-batch-dialog input.fl-file-input}
 * 等 {@code setInputFiles} 锚点与 {@code img.fe-photo-img} 预览锚点。组件把
 * input / 预览图 / 清除按钮的附加类名以 props 透传（inputClass / previewClass），
 * 父级类名照旧挂在根节点上，锚点全部保持原样。</p>
 *
 * <p><strong>样式归属</strong>：父级样式是 scoped 的，只能作用到本组件根节点；
 * 预览图 / 空态 / 清除按钮的样式由组件自带，父级只通过根类名
 * （fe-drop / fl-search-drop / fl-batch-drop / lib-drop）控制外框观感。</p>
 */
const props = withDefaults(
  defineProps<{
    /** file input 的 accept 口径（image/* 或具体格式列表，由调用方按后端能力收窄） */
    accept?: string
    /** 是否允许多选（批量导入用） */
    multiple?: boolean
    /** 是否接住 Ctrl+V 粘贴图片（需要剪贴板入口的弹窗开这个开关；paste 事件落在获得焦点的根节点上） */
    paste?: boolean
    /** 预览图地址：有值展示图片并出现清除入口（若 clearable），空则展示空态 */
    previewUrl?: string
    /** 预览图替代文本 */
    alt?: string
    /** 预览图适配：cover 填满裁切（登记小方框），contain 等比缩放（搜人/比对长条框） */
    fit?: 'cover' | 'contain'
    /** contain 模式的预览图最大高度（px） */
    previewMaxHeight?: number
    /** contain 模式的预览图圆角（px，0 = 不设） */
    previewRadius?: number
    /** 空态图标（@element-plus/icons-vue 的图标组件） */
    icon?: Component
    /** 空态图标尺寸 */
    iconSize?: number
    /** 空态主文案 */
    text?: string
    /** 空态次文案（可省；有值时换行展示在主文案下） */
    subtext?: string
    /** 是否提供「清除已选照片」入口（有预览图时出现） */
    clearable?: boolean
    /** 清除按钮配色：dark 深色悬浮小圆（登记方框），light 浅色描边小圆（搜人/比对长框） */
    clearVariant?: 'dark' | 'light'
    /** 清除按钮 hover 提示 */
    clearTitle?: string
    /** 隐藏 input 的附加类名（兼容既有 E2E 锚点，如 fe-hidden / fl-file-input / lib-hidden） */
    inputClass?: string
    /** 预览图附加类名（兼容既有 E2E 锚点，如 fe-photo-img / rl-enroll-preview） */
    previewClass?: string
    /** 禁用整个上传槽（仅展示预览，不可再选） */
    disabled?: boolean
  }>(),
  {
    accept: 'image/*',
    multiple: false,
    paste: false,
    previewUrl: '',
    alt: '',
    fit: 'contain',
    previewMaxHeight: 128,
    previewRadius: 0,
    icon: UploadFilled,
    iconSize: 26,
    text: '点击选择，或把照片拖到这里',
    subtext: '',
    clearable: false,
    clearVariant: 'light',
    clearTitle: '清除照片',
    inputClass: '',
    previewClass: '',
    disabled: false,
  },
)

const emit = defineEmits<{
  /** 统一出口：点击 / 拖放 / 粘贴选到的文件（拖放与多选时为数组）。校验口径由调用方定。 */
  (e: 'picked', files: File[]): void
  /** 清除按钮点击（组件只发事件，状态清理由调用方做） */
  (e: 'clear'): void
}>()

const inputRef = ref<HTMLInputElement | null>(null)
/** 拖拽悬停态：仅用于高亮落点，拖离或落下即复位 */
const dragover = ref(false)

/** contain 模式下按 props 收敛预览图内联样式（cover 走类名即可） */
const previewStyle = computed(() => {
  if (props.fit !== 'contain') return undefined
  return {
    maxHeight: `${props.previewMaxHeight}px`,
    borderRadius: props.previewRadius ? `${props.previewRadius}px` : undefined,
  }
})

/** 编程式打开文件选择（expose 给父组件 ref 用；模板点击也走这里） */
function open() {
  if (!props.disabled) inputRef.value?.click()
}
defineExpose({ open })

function emitFiles(list: FileList | File[] | null | undefined) {
  const files = list ? Array.from(list) : []
  if (files.length) emit('picked', files)
}

function onInputChange() {
  const input = inputRef.value
  if (!input) return
  emitFiles(input.files)
  // 清空 value：同一张图选两次（或清除后再选同一张）也要能再次触发 change
  input.value = ''
}

function onDrop(e: DragEvent) {
  dragover.value = false
  if (props.disabled) return
  emitFiles(e.dataTransfer?.files)
}

/** 剪贴板里第一张图片（没有则返回 null）——与各弹窗原 fileFromClipboard 同口径 */
function firstImageFromClipboard(e: ClipboardEvent): File | null {
  const items = e.clipboardData?.items
  if (!items) return null
  for (let i = 0; i < items.length; i++) {
    const it = items[i]
    if (it.kind === 'file' && it.type.startsWith('image/')) {
      const f = it.getAsFile()
      if (f) return f
    }
  }
  return null
}

function onPaste(e: ClipboardEvent) {
  if (!props.paste || props.disabled) return
  const f = firstImageFromClipboard(e)
  if (f) {
    e.preventDefault()
    emit('picked', [f])
  }
}
</script>

<style scoped>
.lu-slot {
  position: relative;
  cursor: pointer;
}

/* 键盘可达：Tab 进入上传槽后 Enter/Space 打开选图；鼠标点击聚焦不画焦点框 */
.lu-slot:focus:not(:focus-visible) {
  outline: none;
}

.lu-slot:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
}

.lu-slot.is-disabled {
  cursor: not-allowed;
  opacity: 0.7;
}

.lu-input {
  display: none;
}

.lu-preview {
  display: block;
}

/* cover：小方框（人脸登记）填满整框裁切 */
.lu-preview--cover {
  width: 100%;
  height: 100%;
  border-radius: inherit;
  object-fit: cover;
}

/* contain：长条框（搜人/查重/比对/ReID）等比缩放不裁切，最大高与圆角走内联样式 */
.lu-preview--contain {
  max-width: 100%;
  object-fit: contain;
}

.lu-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 0 10px;
  text-align: center;
  color: var(--rm-text-secondary, var(--el-text-color-secondary));
  font-size: 12px;
  line-height: 1.5;
}

.lu-clear {
  position: absolute;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  cursor: pointer;
}

/* 键盘聚焦清除按钮时同样给焦点框（按钮本身已可 Tab 进入） */
.lu-clear:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 1px;
}

/* 深色悬浮小圆：登记方框用（hover 或槽内获得焦点时出现） */
.lu-clear--dark {
  top: 4px;
  right: 4px;
  width: 24px;
  height: 24px;
  color: var(--text-inverse);
  background: color-mix(in srgb, var(--el-text-color-primary) 55%, transparent);
  opacity: 0;
  transition: opacity var(--el-transition-duration);
}

.lu-slot:hover .lu-clear--dark,
.lu-slot:focus-within .lu-clear--dark {
  opacity: 1;
}

/* 浅色描边小圆：搜人/查重/比对/ReID 长框用（常显） */
.lu-clear--light {
  top: 6px;
  right: 6px;
  width: 24px;
  height: 24px;
  background: var(--rm-surface, var(--el-bg-color));
  color: var(--rm-text-secondary, var(--el-text-color-secondary));
  box-shadow: 0 1px 4px color-mix(in srgb, var(--media-black) 18%, transparent);
}
</style>
