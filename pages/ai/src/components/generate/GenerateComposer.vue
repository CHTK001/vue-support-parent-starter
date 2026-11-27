<template>
  <div class="w-full flex flex-col items-center">
    <!-- 输入框区域 -->
    <div
      class="input-area p-[12px_8px_10px_8px] min-h-15 w-full bg-(--color-input-bg) border border-(--color-input-border) rounded-(--size-rounded-radius) transition-[border-color,background-color] duration-150"
      :class="[styleClass, { 'drag-over': isDragOver }, { 'bg-(--color-input-bg)': !backdrop }, { 'bg-(--color-input-bg)/60 backdrop-blur-xl ': backdrop }]"
      @dragover.prevent @dragenter.prevent="handleDragEnter" @dragleave.prevent="handleDragLeave"
      @drop.prevent="handleDrop">
      <!-- 风格选择面板：输入 @ 触发。
           用 fixed + 视口居中，而不是贴光标的 popper：
           风格项是带缩略图的宫格，贴光标会被输入框边缘裁掉、也挡住正在输入的句子。
           teleported 到 body，避免被 .input-area 的 overflow 裁剪。 -->
      <Teleport to="body">
        <div
          v-if="stylePanelOpen && allowStylePanel"
          class="gsp-mask"
          @mousedown.self="emit('update:stylePanelOpen', false)"
        >
          <div class="gsp-panel" role="dialog" aria-label="选择风格">
            <p class="gsp-title">选择风格<span class="gsp-hint">风格会拼在提示词最前面</span></p>
            <div class="gsp-grid">
              <button
                v-for="item in styleItems"
                :key="item.key || 'none'"
                type="button"
                class="gsp-item"
                :class="{ 'is-active': styleValue === item.key }"
                :aria-pressed="styleValue === item.key"
                @click="onPickStyle(item)"
              >
                <span class="gsp-thumb">
                  <img
                    v-if="item.thumb && !failedStyleThumbs.has(item.key)"
                    :src="item.thumb"
                    :alt="item.name"
                    loading="lazy"
                    @error="failedStyleThumbs.add(item.key)"
                  />
                  <span v-else class="gsp-fallback">{{ item.name }}</span>
                </span>
                <span class="gsp-name">{{ item.name }}</span>
                <span v-if="item.prompt" class="gsp-desc">{{ item.prompt }}</span>
              </button>
            </div>
          </div>
        </div>
      </Teleport>

      <!-- 参考图（图生图）：由外部注入，挂在输入框内顶部，
           与下面的文件列表 / 知识库标签同层；不能放到输入框外面，
           否则缩略图会掉到输入条下方，和输入区脱节。
           这里不加包裹层：插槽内容为空时不能留下空白间距（v-if 对空插槽恒真），
           上下间距由注入方自己的 margin 承担 -->
      <slot name="reference"></slot>

      <!-- 文件列表显示区域 -->
      <div class="file-list flex flex-wrap gap-2 mb-3" v-if="uploadFiles.length > 0">
        <FileItem v-for="file in uploadFiles" :key="file.id" :name="file.displayName" :type="file.fileType"
          :ext="file.fileExtension" :size="file.fileSize"
          :preview-url="file.fileType === 'image' ? previewUrls.get(file.id) : undefined" closable
          :clickable="!!(file.isPasted && file.originalContent && file.fileType === 'text')"
          :upload-progress="file.uploadProgress" :upload-status="file.uploadStatus" @close="removeFile(file.id)"
          @click="showFilePreview(file)">
        </FileItem>
      </div>

      <!-- 已选知识库 + 附加连接标签显示区域（同一排） -->
      <div class="kb-list flex flex-wrap gap-2 mb-1.5 mx-1.5"
        v-if="selectedKnowledgeBases.length > 0 || selectedAttachmentTags.length > 0">
        <ReTag v-for="kb in selectedKnowledgeBases" :key="`kb-${kb.id}`" closable type="info"
          @close="removeKnowledgeBase(kb.id)" class="text-xs">
          <span class="flex items-center gap-1">
            <el-icon size="14">
              <BookSearch24Regular />
            </el-icon>
            {{ kb.name }}
          </span>
        </ReTag>
        <ReTag v-for="tag in selectedAttachmentTags" :key="`att-${tag.typeId}-${tag.id}`" closable type="info"
          @close="removeAttachmentTag(tag.typeId, tag.id)" class="text-xs">
          <span class="flex items-center gap-1">
            <el-icon size="14">
              <Cloud24Regular />
            </el-icon>
            {{ tag.name }}
          </span>
        </ReTag>
      </div>

      <!-- Tiptap 编辑器（替换 textarea） -->
      <div class="editor-container">
        <template v-if="props.readonly">
          <div class="readonly-placeholder"
            style="min-height: 58px; padding: 0 8px; font-size: var(--size-text-base, 14px); line-height: 1.8; color: var(--el-text-color-placeholder, #a8abb2); display: flex; align-items: center;">
            {{ t('chat.input.readonlyPlaceholder') }}
          </div>
        </template>
        <template v-else>
          <component :is="EditorContent" :editor="editor" class="message-editor" />
          <!-- 命令选择弹窗 -->
          <CommandPicker v-if="commandPickerVisible" ref="commandPickerRef" :visible="commandPickerVisible"
            :items="commandsCache[commandTrigger]" :query="pickerQuery" :selected-index="selectedIndex"
            :trigger="commandTrigger" @select="selectCommand" @close="closeCommandPicker"
            @update:selected-index="selectedIndex = $event" />
          <!-- 输入历史提示：↑↓ 翻历史的能力一直都在（本机 IndexedDB，按用户 + 生图分组），
               但没有任何可见线索，用户根本不知道能按 ↑ 翻。空框聚焦时引导一句，
               翻历史过程中显示进度（第几条 / 共几条），让「正在翻历史」看得见。 -->
          <div v-if="historyHint" class="history-hint" aria-live="polite">{{ historyHint }}</div>
        </template>
      </div>

      <!-- 隐藏的文件输入框 -->
      <input type="file" ref="fileInputRef" style="display: none" multiple
        :accept="getFileExtensionsFromType('TEXT').join(',')" @change="handleFileSelect">
      <input type="file" ref="imageInputRef" style="display: none" multiple
        :accept="getFileExtensionsFromType('IMAGE').join(',')" @change="handleImageSelect">

      <!-- 参数轨（生图）：张数 / 画幅 / 尺寸（视频为时长），由外部注入。
           与模型 / 风格 / 参考图 / 优化 / 发送同一条基线：参数决定「这次出图怎么出」，
           工具条是「用什么模型、对提示词做什么、发出去」。 -->
      <div class="bottom-rail w-full">
        <!-- 前置槽：生图页把「模型」放在参数轨最左。
             先定「用什么模型」，再看张数 / 画幅 / 尺寸，顺序与出图工作流一致。 -->
        <div v-if="$slots.leading" class="leading-rail">
          <slot name="leading"></slot>
        </div>

        <div v-if="$slots['param-rail']" class="param-rail">
          <slot name="param-rail"></slot>
        </div>

        <div class="input-actions flex justify-between">
        <div class="tools left-tools flex gap-0.5 items-center">
          <!-- 通用工具条插槽：生图页把模型芯片放这里，和优化 / 参考图 / 发送同一行 -->
          <slot name="buttons"></slot>
          <!-- 提示词优化：把当前输入交给大模型扩写成完整提示词，结果由外部回填 -->
          <button
            v-if="allowOptimize"
            class="tool-btn"
            :class="{ 'is-busy': optimizing }"
            :disabled="props.readonly || optimizing || !inputContent.trim()"
            aria-label="优化提示词"
            :title="optimizing ? '正在优化…' : '优化提示词'"
            @click.stop="$emit('optimize')"
          >
            <el-icon v-if="!optimizing" size="16">
              <Wand20Regular />
            </el-icon>
            <span v-else class="tool-spinner" aria-hidden="true"></span>
          </button>
          <!-- 参考图入口：模型不支持图生图时隐藏（能力见 sys_ai_provider_model_capabilities） -->
          <button
            v-if="allowReference"
            class="tool-btn"
            aria-label="添加参考图"
            title="添加参考图"
            @click.stop="$emit('pick-reference')"
          >
            <el-icon size="16">
              <Image24Regular />
            </el-icon>
          </button>
        </div>
        <div class="right-actions flex items-center gap-1">
          <slot name="right-actions-before" />
          <!-- 生图只有「提交」，没有会话的停止/入队 -->
          <LTooltip content="生成" placement="top">
            <button class="send-btn" aria-label="生成" :disabled="props.readonly || !inputContent.trim() || busy" @click="submit">
              <el-icon size="18">
                <Send24Filled />
              </el-icon>
            </button>
          </LTooltip>
        </div>
      </div>
      </div>

      <!-- 模型选择器弹窗 -->
      <ModelSelectorPanel v-model:visible="modelPanelVisible" :anchor-el="modelButtonRef" :models="models"
        :providers="providers" :current-model-id="props.config?.modelId || null"
        :thinking-effort-options="thinkingEffortOptions" :thinking-effort-value="localThinkingEffort"
        @select="handleModelSelect" @favorite-changed="handleFavoriteChanged"
        @select-thinking-effort="handleThinkingEffortChange" />

      <!-- 粘贴文本预览弹窗（利用 el-dialog 原生滚动） -->
      <ReDialog v-model="previewDialogVisible" :title="t('chat.input.previewTitle', { name: previewFileName })"
        width="640px" :close-on-click-modal="false" destroy-on-close class="pasted-preview-dialog"
        @close="closeFilePreview">
        <pre class="pasted-preview-text">{{ previewContent }}</pre>
      </ReDialog>
    </div>
  </div>
</template>


<script setup lang="ts">
import {
  ref,
  watch,
  computed,
  nextTick,
  onUnmounted,
  onMounted,
  reactive,
  type PropType } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElIcon,
  ElButton,
  ElTag,
  ElMessage,
} from "element-plus";
import type { Model, ModelProvider } from '@/types/api';
import { Editor, EditorContent } from '@tiptap/vue-3';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import FileItem from '../ui/FileItem.vue';
import LTooltip from '../ui/LTooltip.vue';
import { getModelThinkingEfforts, getThinkingEffortLabel } from '@/utils/modelUtils';
import Avatar from '../ui/Avatar.vue';
import { getModelAvatarPath } from '@/utils/modelUtils';
import { detectModelProvider } from '@/utils/modelUtils';
import { Image24Regular } from '@vicons/fluent';
import {

  Send24Filled, Stop24Filled, BookSearch24Regular, Cloud24Regular,
  Flash24Regular, ClipboardTask24Regular, Add24Regular, Wrench24Regular, BrainCircuit20Regular, GlobeShield20Regular, Wand20Regular, PlugConnected20Regular
} from '@vicons/fluent'
import { usePopup } from '@/composables/usePopup';
import { useBreakpoints, breakpointsTailwind } from '@vueuse/core'
import { apiService } from '@/services/ApiService';
import { isAdmin, message } from '@repo/core';
import ReDialog from '@repo/ui/re-dialog';
// 斜杠命令面板与模型选择面板：模板里按 <CommandPicker> / <ModelSelectorPanel> 使用，
// 漏了这两行会静默降级成未解析自定义元素（控制台 Failed to resolve component），
// 表现是「输入 / 或点模型按钮，弹层永远不出现」。ChatInput 里是同样的引入方式。
import CommandPicker from '../chat/chat-input/CommandPicker.vue';
import ModelSelectorPanel from '../chat/chat-input/ModelSelectorPanel.vue';
import ReTag from '@repo/ui/re-tag';

/** File object managed by ChatInput (created via createFileObject) */
interface ChatFile {
  id: number
  fileName: string
  fileSize: number
  fileExtension: string
  fileType: string
  displayName: string
  file: File
  isPasted: boolean
  originalContent?: string
  uploadProgress: number
  uploadStatus: 'queued' | 'uploading' | 'uploaded' | 'failed' | undefined
  previewUrl?: string
  url?: string
  localPath?: string
}

/** Chat session config passed from parent */
interface ChatConfig {
  modelId?: string | null
  thinkingEffort?: string
  workspacePath?: string | null
  maxTokensLimit?: number | null
  knowledgeBaseIds?: string[]
  runMode?: string
  attachments?: Record<string, string[]>
  defaultThink?: boolean
  defaultSearch?: boolean
}

/** File with optional _originalContent attached by paste handler */
type FileWithContent = File & { _originalContent?: string }

const breakpoints = useBreakpoints(breakpointsTailwind)
const isMobile = breakpoints.smaller('lg') // md = 768px

const { confirm, toast } = usePopup();
const { t } = useI18n()

// 响应式数据
const isInputExpanded = ref(false);
const messageInputRef = ref<HTMLElement | null>(null);
const fileInputRef = ref<HTMLInputElement | null>(null);
const imageInputRef = ref<HTMLInputElement | null>(null);
let fileIdCounter = 0;
const focused = ref(false);
const isDragOver = ref(false);
// 模型选择器相关
const models = ref<Model[]>([]);
const providers = ref<ModelProvider[]>([]);
// 弹窗触发按钮引用
const modelButtonRef = ref<any>(null);
// Token 上限 popover
const settingsButtonRef = ref<HTMLElement | null>(null);
const settingsPopoverVisible = ref(false);
// 知识库选择器相关
const knowledgeBases = ref<any[]>([]); // 知识库列表
// 附加连接(插件注册的附件类型)相关
const attachmentTypes = ref<Array<{ id: string; label: string; icon: string; pluginId: string; _items?: Array<{ id: string; name: string; description?: string }> }>>([]);

// Tiptap 编辑器相关
const editor = ref<Editor>();
const commandPickerVisible = ref(false);
const pickerQuery = ref('');
const selectedIndex = ref(0);
const commandsCache = reactive<{ slash: any[]; mention: any[] }>({
  slash: [],
  mention: [],
});
const commandTrigger = ref<'slash' | 'mention'>('slash');
const editorContent = ref('');

// 命令选择弹窗 ref
const commandPickerRef = ref<any>();

// 弹窗面板状态（模型和知识库使用弹窗样式）
const modelPanelVisible = ref(false)
const modelButtonExpanded = ref(false)
const modelButtonWidth = ref<string | undefined>()
const attachPopoverVisible = ref(false)
const attachButtonRef = ref<any>(null)

// 常量定义
const FILE_TYPES: Record<string, { extensions: string[]; type: string }> = {
  TEXT: {
    extensions: [
      '.txt', '.md', '.js', '.ts', '.html', '.css', '.json', '.xml', '.csv', '.log',
      '.py', '.java', '.cpp', '.c', '.go', '.rs', '.php', '.rb', '.sql', '.sh',
      '.bat', '.yml', '.yaml', '.ini', '.conf', '.properties', '.vue', '.toml',
      '.env', '.cfg', '.config', '.reg', '.pem', '.tex', '.rst', '.adoc', '.org',
      '.swift', '.kt', '.scala', '.dart', '.ex', '.r', '.jl', '.ps1', '.vbs', '.fish',
      '.j2', '.ejs', '.hbs', '.lock', '.patch', '.diff', '.ics', '.vcf', '.srt',
      '.proto', '.graphql', '.sol', '.pdf',
      '.docx',  // Word 文档
      '.xlsx',  // Excel 文档
      '.dts', '.dtsi'   // 设备树源文件
    ],
    type: 'text'
  },
  IMAGE: {
    extensions: [
      '.jpg', '.jpeg', '.png', '.gif', '.bmp', '.svg', '.webp', '.ico',
      '.tif', '.tiff', '.psd', '.ai', '.eps'
    ],
    type: 'image'
  }
};

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/bmp': 'bmp',
  'image/svg+xml': 'svg', 'image/webp': 'webp', 'text/plain': 'txt', 'text/html': 'html',
  'text/css': 'css', 'application/javascript': 'js', 'application/json': 'json',
  'text/csv': 'csv', 'application/xml': 'xml'
};

// 配置
const showButtons = reactive({
  thinkingButton: false,
  webSearchButton: true,
  tokensButton: true,
});

// 图片预览 URL 字典（与 file 对象解耦）
const previewUrls = ref(new Map<number, string>());

const props = defineProps({
  value: { type: String, default: '' },
  files: { type: Array as PropType<ChatFile[]>, default: () => [] },
  streaming: { type: Boolean, default: false },
  readonly: { type: Boolean, default: false },
  // 生图提交中：禁用发送键（会话里对应的是流式状态）
  busy: { type: Boolean, default: false },
  placeholder: { type: String, default: '描述你所想象的场景...' },
  // 当前模型是否支持参考图：不支持时隐藏上传入口，避免选了却用不上
  allowReference: { type: Boolean, default: true },
  // 是否展示「优化提示词」入口：默认关，由调用方按页面需要显式打开
  allowOptimize: { type: Boolean, default: false },
  // 提示词优化进行中：按钮转圈并禁用，防重复点击
  optimizing: { type: Boolean, default: false },
  // @ 风格面板：是否可用（图像模型才有风格）
  allowStylePanel: { type: Boolean, default: false },
  // 风格面板是否打开：由输入 @ 触发
  stylePanelOpen: { type: Boolean, default: false },
  // @ 面板的风格项：key / name / prompt / thumb 由父级提供（缩略图与描述都在那边维护）
  styleItems: {
    type: Array as PropType<ReadonlyArray<StyleItem>>,
    default: () => []
  },
  // 当前选中的风格 key，用于面板内高亮
  styleValue: { type: String, default: '' },
  // 输入历史（↑↓ 在输入框里翻）：由父级提供，最新的在前
  history: {
    type: Array as PropType<ReadonlyArray<string>>,
    default: () => []
  },
  buttons: { type: Object as PropType<Record<string, boolean>>, default: () => ({}) },
  class: { type: String, default: '' },
  sessionId: { type: [String, Number], default: null },
  characterId: { type: String, default: null },
  // 模式：create 为创建会话模式，chat 为对话模式
  mode: { type: String, default: 'chat' },
  backdrop: { type: Boolean, default: false },
  config: {
    type: Object as PropType<ChatConfig>,
    default: () => ({
      modelId: null,
      thinkingEffort: 'none',
      workspacePath: null,
      maxTokensLimit: null,
      knowledgeBaseIds: [],
    })
  },
});

/**
 * 缩略图加载失败的风格 key。
 *
 * <p>地址非空不等于文件在：dev 下静态目录没接上时请求会被回成 index.html，
 * `<img>` 拿到 HTML 就是一张破图。失败后记下来，渲染退回风格名占位。</p>
 */
const failedStyleThumbs = reactive(new Set<string>())

// 计算属性
const styleClass = computed(() => {
  const classes = [];
  if (isInputExpanded.value) {
    classes.push('expanded');
  }
  // if (props.mode === 'create') {
  if (focused.value) {
    classes.push('shadow-[0_2px_22px_rgba(0,0,0,0.16)] dark:shadow-none');
  } else {
    classes.push('shadow-[0_2px_12px_rgba(0,0,0,0.08)] dark:shadow-none');
  }
  // }
  return classes.join(' ') + ' ' + props.class;
});

const inputContent = computed({
  get: () => props.value,
  set: (value) => emit('update:value', value)
});

/* ===== 输入历史（2026-11-14）=====
   输入框内按 ↑↓ 直接翻本机发送过的提示词（父级给这份列表，最新在前）：
   ↑ 往更早翻，↓ 往新翻；翻到最新一条再按 ↓ 回到正在写的那段草稿。
   只有「空输入框 / 光标在整篇开头」时 ↑ 才接管，否则会抢掉正常的光标移动；
   一旦开始翻历史（historyIndex >= 0），↑↓ 始终翻历史，直到用户接着打字。 */
const historyIndex = ref(-1)
/** 进入翻历史前的草稿：一路 ↓ 回到这里 */
const historyDraft = ref('')
/** 程序写入历史文本期间为 true：onUpdate 据此区分「用户打字」与「翻历史」 */
let writingHistory = false

/** 结束翻历史状态（用户继续打字 / 发送 / 清空后调用） */
const resetHistoryBrowse = () => {
  historyIndex.value = -1
  historyDraft.value = '';
}

/** 光标是否在整篇文档的最前面（含空文档） */
const isCaretAtStart = () => {
  const ed = editor.value
  if (!ed) return true
  const { selection } = ed.state
  if (!selection.empty) return false
  const { $from } = selection
  return $from.parentOffset === 0 && $from.index(0) === 0
}

/**
 * 把一段纯文本写成编辑器草稿。
 *
 * <p>按行拆成段落再插入：直接 insertContent 一段带 \n 的字符串会被当 HTML 解析，
 * 换行被吞成空格，翻回来的历史就成了「压平」的一行。</p>
 *
 * @param text 纯文本（可含换行）
 */
const setDraftText = (text: string) => {
  if (!editor.value) return
  writingHistory = true
  try {
    const paragraphs = text.split(/\r?\n/).map((line) =>
      line ? { type: 'paragraph', content: [{ type: 'text', text: line }] } : { type: 'paragraph' },
    )
    editor.value.chain().focus().clearContent().insertContent(paragraphs).run()
    editor.value.commands.focus('end')
    editorContent.value = editor.value.getText()
  } finally {
    writingHistory = false
  }
}

/**
 * 在历史里翻一格。
 *
 * @param delta +1 = 更早（↑），-1 = 更新（↓）
 */
const moveHistory = (delta: number) => {
  const len = props.history.length
  if (!len) return
  if (historyIndex.value < 0) {
    // 第一次按 ↑：记住当前草稿，再跳到最新的一条
    historyDraft.value = editorContent.value
    historyIndex.value = 0
    setDraftText(props.history[0])
    return
  }
  const next = historyIndex.value + delta
  if (next < 0) {
    // 已经是最新一条，再 ↓ 就回到自己刚写的那段
    resetHistoryBrowse()
    setDraftText(historyDraft.value || '')
    return
  }
  if (next >= len) return
  historyIndex.value = next
  setDraftText(props.history[next])
}

/**
 * 输入历史提示文案。
 *
 * <p>翻历史时报进度（第几条 / 共几条），提示 ↓ 还能回到草稿；
 * 空框聚焦时引导「按 ↑ 翻看输入历史」——功能没有可见线索等于不存在。
 * 斜杠命令 / @ 风格弹层打开时不显示，避免和弹层抢注意力。</p>
 */
const historyHint = computed(() => {
  if (commandPickerVisible.value || (props.allowStylePanel && props.stylePanelOpen)) return ''
  if (historyIndex.value >= 0) {
    return `输入历史 ${historyIndex.value + 1}/${props.history.length}，↓ 回到正在写的草稿`
  }
  if (props.history.length && focused.value && !inputContent.value) return '按 ↑ 翻看输入历史'
  return ''
})

// Tiptap 编辑器内容同步
watch(editorContent, (val) => {
  if (inputContent.value !== val) {
    inputContent.value = val;
  }
});

/**
 * 将纯文本中的 [/type:name ...] 标记转换为 HTML 标签
 * 供 Tiptap 解析为 Command 节点
 * 支持任意 key="value" 属性对（label, path, start, end, content, head, tail 等）
 */
const parseCommandTags = (text: string): string => {
  if (!text) return text;
  // 匹配 [/type:name key="val" key="val" ...] 或 [@type:name ...]
  return text.replace(
    /\[([\/@])([a-zA-Z][\w\-\/]*):([\w-]+)((?:\s+\w+="[^"]*")*)\s*\]/g,
    (match, prefix, provider, name, attrsStr) => {
      const attrs: Record<string, string> = { label: '' };
      if (attrsStr) {
        const attrRegex = /(\w+)="([^"]*)"/g;
        let m: RegExpExecArray | null;
        while ((m = attrRegex.exec(attrsStr)) !== null) {
          attrs[m[1]] = m[2];
        }
      }
      const displayText = attrs.label || `${prefix}${name}`;
      const dataAttrs = Object.entries(attrs)
        .filter(([k]) => k !== 'label')
        .map(([k, v]) => ` data-${k}="${v}"`)
        .join('');
      return `<span data-type="command" data-provider-id="${provider}" data-name="${name}" data-label="${attrs.label || ''}" data-trigger="${prefix}"${dataAttrs} class="command-badge" contenteditable="false">${displayText}</span>`;
    }
  );
};

watch(() => props.value, (val) => {
  // 外部把草稿清空（发送成功后父级会清）时，翻历史状态一并结束，
  // 否则下一次 ↑ 会从上一次翻到的那条继续往上，而不是从最新一条开始。
  if (!val) {
    resetHistoryBrowse()
  }
  if (editor.value && editor.value.getText() !== val) {
    // 将纯文本中的 \n 转换为 <br>，确保 setContent 作为 HTML 解析时保留换行
    const htmlContent = parseCommandTags(val).replace(/\n/g, '<br>');
    editor.value.commands.setContent(htmlContent, { emitUpdate: false });
  }
});

// 管理上传文件列表，自动处理图片预览 URL 的生命周期
const uploadFiles = computed({
  get: () => {
    const files = props.files;

    // 为每个图片文件确保有预览 URL（懒加载）
    files.forEach(file => {
      if (file.fileType === 'image' && !previewUrls.value.has(file.id)) {
        if (file.file) {
          // 本地文件（粘贴/新选择）：用 blob URL 预览
          const previewUrl = URL.createObjectURL(file.file);
          previewUrls.value.set(file.id, previewUrl);
        } else if (file.previewUrl || file.url) {
          // 已上传文件（如编辑消息回填）：直接用后端返回的资源 URL
          previewUrls.value.set(file.id, file.previewUrl || file.url || '');
        }
      }
    });

    // 清理不再存在的文件的预览 URL
    const currentFileIds = new Set(files.map(f => f.id));
    previewUrls.value.forEach((url, fileId) => {
      if (!currentFileIds.has(fileId)) {
        if (url?.startsWith('blob:')) {
          URL.revokeObjectURL(url);
        }
        previewUrls.value.delete(fileId);
      }
    });

    return files;
  },
  set: (newFiles) => {
    // 直接发射更新事件，让父组件处理
    emit('update:files', newFiles);
  }
});

// 当前选中的模型
const currentModel = computed(() => {
  if (props.config?.modelId) {
    const model = models.value.find(m => m.id === props.config.modelId);
    return model;
  }
  return null;
});

// 根据模型特性动态控制按钮显示
watch(() => currentModel.value?.config, (config) => {
  // 思考按钮：当模型支持 thinking 时显示
  showButtons.thinkingButton = config?.features?.includes('thinking') || false;
}, { immediate: true });

// 思考强度相关
const localThinkingEffort = ref<string>('none'); // 'none' | 'low' | 'medium' | 'high' | 'max' | ...

// 运行模式相关
const runModeButtonRef = ref<any>(null);
const runModePopoverVisible = ref(false);

const currentRunMode = computed(() => props.config?.runMode === 'plan' ? 'plan' : 'build');
const runModeLabel = computed(() => {
  return currentRunMode.value === 'plan' ? t('chat.input.runModePlan') : t('chat.input.runModeBuild');
});
const runModeIcon = computed(() => {
  return currentRunMode.value === 'plan' ? ClipboardTask24Regular : Flash24Regular;
});

const toggleRunModePopover = () => {
  runModePopoverVisible.value = !runModePopoverVisible.value;
};

const handleRunModeChange = (mode: string) => {
  emit('config-change', { runMode: mode });
};

const thinkingEffortOptions = computed(() => {
  if (!currentModel.value) return [];
  return getModelThinkingEfforts(currentModel.value, providers.value);
});

// 初始化思考强度（从 config 中读取保存的值）
const initThinkingEffort = () => {
  if (props.config?.thinkingEffort) {
    localThinkingEffort.value = props.config.thinkingEffort;
  } else {
    localThinkingEffort.value = 'none';
  }
};

// 获取思考强度的标签（用于按钮显示）
const getThinkingEffortShortLabel = (effort: string) => {
  return getThinkingEffortLabel(effort);
};

// 处理思考强度变更
const handleThinkingEffortChange = (effort: string) => {
  // 更新本地状态
  localThinkingEffort.value = effort;

  // 构建配置变更对象
  const configChanges = {
    thinkingEffort: effort, // 始终发送 effort 值，包括 'none'
  };

  console.log('Thinking effort changed:', configChanges);
  emit('config-change', configChanges);
};

const currentModelNameOnly = computed(() => {
  // 如果没有模型，显示"+添加模型"
  if (!models.value || models.value.length === 0) {
    return '+ 添加模型';
  }
  // 如果没有选中模型，显示"自动"
  const model = currentModel.value;
  return model ? model.modelName.split("/").pop() : '自动';
});

const currentThinkingLabel = computed(() => {
  if (!showButtons.thinkingButton) return '';
  const effort = localThinkingEffort.value;
  return getThinkingEffortLabel(effort);
});

const currentModelName = computed(() => {
  const name = currentModelNameOnly.value;
  const effort = currentThinkingLabel.value;
  return effort ? `${name} · ${effort}` : name;
});

// 当前选中的知识库列表（根据 ID 从完整列表中过滤）
const selectedKnowledgeBases = computed(() => {
  const kbIds = props.config?.knowledgeBaseIds || [];
  return knowledgeBases.value.filter(kb => kbIds.includes(kb.id));
});

// 当前选中的附加连接标签（根据 ID 从附件类型列表中解析名称）
const selectedAttachmentTags = computed(() => {
  const attachments = props.config?.attachments || {};
  const tags: Array<{ typeId: string; id: string; name: string }> = [];
  for (const [typeId, itemIds] of Object.entries(attachments) as [string, string[]][]) {
    const typeInfo = attachmentTypes.value.find(t => t.id === typeId);
    if (!typeInfo) continue;
    for (const itemId of itemIds) {
      const item = typeInfo._items?.find(i => i.id === itemId);
      if (item) tags.push({ typeId, id: itemId, name: item.name });
    }
  }
  return tags;
});

// 移除单个附加连接标签
const removeAttachmentTag = (typeId: string, itemId: string) => {
  toggleAttachmentSelection(typeId, itemId);
};

// 已选知识库但列表为空时（刷新后），按需加载一次以恢复标签显示
// watch 定义移至 loadKnowledgeBases 之后，避免 immediate 时 TDZ 引用

// Token 上限标签
const maxTokensLabel = computed(() => {
  const v = props.config?.maxTokensLimit;
  if (!v) return t('chat.input.unlimited');
  if (v >= 1000000 && v % 1000000 === 0) return `${v / 1000000}M`;
  if (v >= 1000 && v % 1000 === 0) return `${v / 1000}K`;
  return t('chat.input.custom');
});

// 切换 Token 上限 popover
const toggleSettingsPopover = () => {
  settingsPopoverVisible.value = !settingsPopoverVisible.value;
};

// 处理 Token 上限变更
const handleMaxTokensChange = (val: number | null) => {
  emit('config-change', { maxTokensLimit: val });
};



const getFeatureLabel = (type: string) => {
  switch (type) {
    case 'tools': return t('chat.input.featureTools');
    case 'thinking': return t('chat.input.featureThinking');
    default: return type;
  }
}

const emit = defineEmits([
  'update:value',
  'update:files',
  'files-change',
  'focus', 'blur',
  'update:modelId', 'config-change', 'update:knowledgeBaseIds',
  // 生图专用：提交提示词、请求选择参考图、请求优化提示词
  'submit', 'pick-reference', 'optimize',
  // @ 风格面板选中：父级把风格描述拼到提示词前
  'pick-style',
  'update:stylePanelOpen',
]);

/** @ 风格面板的一项（缩略图与描述由父级统一维护，避免两处各写一份） */
export interface StyleItem {
  key: string
  name: string
  /** 拼进提示词的风格描述；鼠标经过时展示 */
  prompt?: string
  /** 缩略图地址；为空时用风格名占位 */
  thumb?: string
}

// 工具函数
const getFileExtension = (fileName: string) => {
  const lastDotIndex = fileName.lastIndexOf('.');
  return lastDotIndex > 0 ? fileName.substring(lastDotIndex + 1).toUpperCase() : 'FILE';
};

const getFileNameWithoutExtension = (fileName: string) => {
  const lastDotIndex = fileName.lastIndexOf('.');
  return lastDotIndex > 0 ? fileName.substring(0, lastDotIndex) : fileName;
};

const getFileExtensionFromType = (mimeType: string) => {
  return MIME_TO_EXT[mimeType] || mimeType.split('/')[1] || 'file';
};

const isFileType = (file: File, fileType: string) => {
  const fileName = file.name.toLowerCase();
  return FILE_TYPES[fileType].extensions.some(ext => fileName.endsWith(ext));
};

const getFileExtensionsFromType = (type: string) => {
  return FILE_TYPES[type].extensions;
}

const createFileObject = (file: File, fileType: string, isPasted = false) => {
  const timestamp = Date.now();
  // 检测是否有通过粘贴附加的原始文本内容
  const hasOriginalContent = (file as FileWithContent)._originalContent;

  // Electron 模式下非图片文件：只存本地路径，不上传
  const isImageFile = FILE_TYPES[fileType].type === 'image';
  const electronLocalPath = isElectron && !isImageFile
    ? window.electronAPI?.getPathForFile(file)
    : undefined;

  return {
    id: fileIdCounter++,
    fileName: file.name || `pasted-${fileType.toLowerCase()}-${timestamp}.${getFileExtensionFromType(file.type)}`,
    fileSize: file.size,
    fileExtension: isPasted ? getFileExtensionFromType(file.type) : getFileExtension(file.name),
    fileType: FILE_TYPES[fileType].type,
    displayName: file.name ? getFileNameWithoutExtension(file.name) : `pasted-${fileType.toLowerCase()}-${timestamp}`,
    file: electronLocalPath ? undefined as unknown as File : file,
    // 标记是否为粘贴自动转换的文件
    isPasted: !!hasOriginalContent || isPasted,
    // 粘贴转换的原始文本内容（仅粘贴转文件时有值）
    originalContent: hasOriginalContent || undefined,
    // Electron 本地路径（非图片文件，不上传）
    localPath: electronLocalPath,
    // 新增：上传进度状态
    uploadProgress: 0,
    uploadStatus: undefined, // 'queued' | 'uploading' | 'uploaded' | 'failed'
  };
};

// 打开模型面板
const MODEL_BUTTON_MAX_WIDTH = 200
const MODEL_BUTTON_TRANSITION_MS = 200
let modelOpenTimer: ReturnType<typeof setTimeout> | null = null;
let modelCloseTimer: ReturnType<typeof setTimeout> | null = null;

function measureModelButtonNaturalWidth(): number {
  const button = modelButtonRef.value as HTMLElement | null
  if (!button) return 80

  const clone = button.cloneNode(true) as HTMLElement
  clone.classList.remove('is-open')
  clone.style.position = 'fixed'
  clone.style.visibility = 'hidden'
  clone.style.pointerEvents = 'none'
  clone.style.width = 'auto'
  clone.style.maxWidth = `${MODEL_BUTTON_MAX_WIDTH}px`
  clone.style.left = '-9999px'
  document.body.appendChild(clone)
  const width = Math.min(MODEL_BUTTON_MAX_WIDTH, Math.max(80, clone.getBoundingClientRect().width))
  clone.remove()
  return width
}

function collapseModelButton() {
  if (modelOpenTimer) {
    clearTimeout(modelOpenTimer)
    modelOpenTimer = null
  }
  if (modelCloseTimer) clearTimeout(modelCloseTimer)

  modelButtonExpanded.value = false
  modelButtonWidth.value = `${measureModelButtonNaturalWidth()}px`
  modelCloseTimer = setTimeout(() => {
    modelButtonWidth.value = undefined
    modelCloseTimer = null
  }, MODEL_BUTTON_TRANSITION_MS)
}

const openModelPanel = () => {
  // 如果没有模型，直接跳转到模型管理页面
  if (!models.value || models.value.length === 0) {
    window.location.href = '/models'
    return
  }

  if (modelPanelVisible.value) {
    modelPanelVisible.value = false
    return
  }

  const button = modelButtonRef.value as HTMLElement | null
  if (!button) return

  if (modelOpenTimer) clearTimeout(modelOpenTimer)
  if (modelCloseTimer) {
    clearTimeout(modelCloseTimer)
    modelCloseTimer = null
  }

  // 直接显示弹框，没有动画
  modelPanelVisible.value = true
};

// 外部点击或 ESC 关闭弹窗时，反向收起按钮
watch(modelPanelVisible, (val) => {
  if (!val && modelButtonExpanded.value) {
    collapseModelButton()
  }
})

// 处理模型选择
const handleModelSelect = (modelId: string) => {
  // 找到新模型对象
  const newModel = models.value.find(m => m.id === modelId);
  if (!newModel) {
    console.error('[ChatInput] Model not found:', modelId);
    return;
  }

  // 获取新模型的思考强度选项
  const options = getModelThinkingEfforts(newModel, providers.value);

  // 获取当前选择的思考强度
  const currentEffort = localThinkingEffort.value;

  // 智能迁移逻辑：
  let newThinkingEffort: string;

  if (options.includes(currentEffort)) {
    // 规则1：如果当前值在新选项中仍然有效，保持不变
    newThinkingEffort = currentEffort;
  } else {
    // 规则2：当前值无效，需要重新选择
    const nonOffOptions = options.filter(e => e !== 'none');

    if (currentEffort === 'none') {
      // 原来是 off 但新选项不含 off → 选最小思考档
      newThinkingEffort = nonOffOptions.length > 0 ? nonOffOptions[0] : 'none';
    } else {
      // 原来的非 off 值失效 → 选中间值
      newThinkingEffort = nonOffOptions.length > 0 ? nonOffOptions[Math.floor(nonOffOptions.length / 2)] : 'none';
    }
  }

  // 更新本地思考强度状态
  localThinkingEffort.value = newThinkingEffort;

  // 构建配置变更对象
  const configChanges = {
    modelId: modelId,
    thinkingEffort: newThinkingEffort,
  };

  emit('config-change', configChanges);
};

// 处理收藏状态变化（同步更新本地模型数据）
const handleFavoriteChanged = (modelId: string, isFavorite: boolean) => {
  const model = models.value.find(m => m.id === modelId);
  if (model) {
    model.isFavorite = isFavorite;
  }
};

// 附件弹窗切换
const toggleAttachPopover = async () => {
  if (attachPopoverVisible.value) {
    attachPopoverVisible.value = false;
    return;
  }
  try {
    await loadKnowledgeBases();
  } catch (error) {
    console.error('加载附件列表失败:', error);
  }
  attachPopoverVisible.value = true;
};

// 切换知识库选中状态 - 立即同步到父组件
const toggleKnowledgeBaseSelection = (kbId: string) => {
  const currentKbIds = props.config?.knowledgeBaseIds || [];
  const newKbIds = [...currentKbIds];
  const index = newKbIds.indexOf(kbId);

  if (index === -1) {
    // 添加知识库
    newKbIds.push(kbId);
  } else {
    // 移除知识库
    newKbIds.splice(index, 1);
  }

  // 立即触发配置变更事件
  emit('config-change', { knowledgeBaseIds: newKbIds });
};

// 切换附件选中状态 - 立即同步到父组件
const toggleAttachmentSelection = (typeId: string, itemId: string) => {
  const currentAttachments = { ...(props.config?.attachments || {}) };
  const ids = [...(currentAttachments[typeId] || [])];
  const index = ids.indexOf(itemId);

  if (index === -1) {
    ids.push(itemId);
  } else {
    ids.splice(index, 1);
  }

  if (ids.length === 0) {
    delete currentAttachments[typeId];
  } else {
    currentAttachments[typeId] = ids;
  }

  emit('config-change', { attachments: currentAttachments });
};



// 移除单个知识库
const removeKnowledgeBase = (kbId: string) => {
  const currentKbIds = props.config?.knowledgeBaseIds || [];
  const newKbIds = currentKbIds.filter(id => id !== kbId);

  //  修复：同时触发两个事件
  emit('update:knowledgeBaseIds', newKbIds);  // 更新本地状态
  emit('config-change', { knowledgeBaseIds: newKbIds });  // 通知父组件保存配置
};


// 加载知识库列表
const loadKnowledgeBases = async () => {
  try {
    const response = await apiService.fetchKnowledgeBases();
    knowledgeBases.value = response.items || [];

    //  新增：自动清理本地存储中的无效知识库ID
    const localKbIds = props.config?.knowledgeBaseIds || [];
    if (localKbIds.length > 0 && knowledgeBases.value.length > 0) {
      // 过滤出有效的知识库ID
      const validKbIds = localKbIds.filter(id =>
        knowledgeBases.value.some(kb => kb.id === id)
      );

      // 如果本地存储中有无效的ID，自动清理它们
      if (validKbIds.length !== localKbIds.length) {
        // 通知父组件更新配置，清除无效的知识库ID
        emit('config-change', { knowledgeBaseIds: validKbIds });
      }
    }
  } catch (error) {
    console.error('获取知识库列表失败:', error);
  }
};

// 加载附件类型（插件 registerAttachmentType 注册，含可选项列表）
const loadAttachmentTypes = async () => {
  try {
    const types = await apiService.getAttachmentTypes();
    const results: typeof attachmentTypes.value = [];
    for (const t of types) {
      let items: Array<{ id: string; name: string; description?: string }> = [];
      try {
        const lists = await apiService.getPluginAttachments(t.pluginId);
        const found = lists.find(l => l.typeId === t.id);
        items = found?.items || [];
      } catch { }
      results.push({ ...t, _items: items });
    }
    attachmentTypes.value = results;
  } catch {
    attachmentTypes.value = [];
  }
};

// 已选知识库但列表为空时（刷新后），按需加载一次以恢复标签显示
watch(() => props.config?.knowledgeBaseIds, (kbIds) => {
  if (kbIds && kbIds.length > 0 && knowledgeBases.value.length === 0) {
    loadKnowledgeBases();
  }
}, { immediate: true });

// 已选附加连接但类型列表为空时（刷新后），按需加载一次以恢复标签显示
watch(() => props.config?.attachments, (attachments) => {
  if (attachments && Object.keys(attachments).length > 0 && attachmentTypes.value.length === 0) {
    loadAttachmentTypes();
  }
}, { immediate: true });

// 文件处理函数
const checkFileConflict = async (newFileType: string) => {
  const currentFileType = uploadFiles.value[0]?.fileType;
  const conflictType = newFileType === 'image' ? t('common.fileType.file') : t('common.fileType.image');

  if (currentFileType && currentFileType !== newFileType) {
    const confirmed = await confirm(t('chat.input.overwriteTitle', { type: conflictType }), t('chat.input.overwriteConfirmDesc', { type: conflictType }));
    if (!confirmed) return false;

    uploadFiles.value = []; // setter 会自动清理预览 URL
  }
  return true;
};

const processFiles = async (files: File[], fileType: string) => {
  if (files.length === 0) return;

  const normalizedFileType = fileType.toUpperCase();
  if (!(await checkFileConflict(FILE_TYPES[normalizedFileType].type))) return;

  for (const file of files) {
    if (isFileType(file, normalizedFileType)) {
      const fileObj = createFileObject(file, normalizedFileType);
      uploadFiles.value.push(fileObj);
    }
  }
};

// 事件处理函数
const handleFileSelect = (event: Event) => {
  const target = event.target as HTMLInputElement;
  processFiles(Array.from(target.files ?? []), 'TEXT');
  target.value = '';
};

const handleImageSelect = (event: Event) => {
  const target = event.target as HTMLInputElement;
  processFiles(Array.from(target.files ?? []), 'IMAGE');
  target.value = '';
};

const handlePaste = async (event: ClipboardEvent) => {
  // 只有输入框被聚焦时才处理粘贴事件
  if (!focused.value) return;

  const clipboardData = event.clipboardData;
  if (!clipboardData?.items) return;

  // 立即阻止默认粘贴行为，避免浏览器自动插入内容
  event.preventDefault();

  const items = Array.from(clipboardData.items);
  let pastedText = '';
  const filesToProcess = [];

  // 提取所有文件项（包括可能的图片）
  for (const item of items) {
    if (item.kind === 'file') {
      const file = item.getAsFile();
      if (file) filesToProcess.push(file);
    }
  }

  // 提取文本内容（异步）
  const textItem = items.find(item => item.kind === 'string' && item.type.startsWith('text/'));
  if (textItem) {
    pastedText = await new Promise((resolve) => {
      textItem.getAsString(resolve);
    });
  }

  // Step 3: 判断文本长度并决定如何处理
  const MAX_TEXT_LENGTH = 2000;
  if (pastedText && pastedText.length > MAX_TEXT_LENGTH) {
    // 超长文本 → 转为 .txt 文件
    const blob = new Blob([pastedText], { type: 'text/plain' });
    const file = new File([blob], `pasted_text_${Date.now()}.txt`, { type: 'text/plain' }) as FileWithContent;
    // 在 File 对象上挂载原始文本，供 createFileObject 检测并存储
    file._originalContent = pastedText;
    filesToProcess.push(file);
  } else if (pastedText) {
    // 短文本 → 插入到 Tiptap 编辑器
    if (editor.value) {
      editor.value.chain().focus().insertContent(pastedText).scrollIntoView().run();
    }
  }

  // 处理文件（优先图片，否则文本类文件）
  if (filesToProcess.length > 0) {
    const imageFiles = filesToProcess.filter(file => isFileType(file, 'IMAGE'));
    const textFiles = filesToProcess.filter(file => isFileType(file, 'TEXT'));

    if (imageFiles.length > 0) {
      await processFiles(imageFiles, 'IMAGE');
    } else if (textFiles.length > 0) {
      await processFiles(textFiles, 'TEXT');
    } else {
      // 粘贴内容既不是图片也不是支持的文本类型：明确提示，不再静默忽略
      toast.warning(`已忽略 ${filesToProcess.length} 个不支持的文件（仅支持图片与文本类文件）`);
    }
  }
};


// ==================== 拖拽上传 ====================
const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined;

let dragCounter = 0;

const handleDragEnter = () => {
  dragCounter++;
  isDragOver.value = true;
};

const handleDragLeave = () => {
  dragCounter--;
  if (dragCounter <= 0) {
    dragCounter = 0;
    isDragOver.value = false;
  }
};

const handleDrop = async (event: DragEvent) => {
  dragCounter = 0;
  isDragOver.value = false;

  const droppedFiles = event.dataTransfer?.files;
  if (!droppedFiles || droppedFiles.length === 0) return;

  const files = Array.from(droppedFiles);
  const imageFiles = files.filter(file => isFileType(file, 'IMAGE'));
  const textFiles = files.filter(file => isFileType(file, 'TEXT'));

  if (imageFiles.length > 0) {
    await processFiles(imageFiles, 'IMAGE');
  }
  if (textFiles.length > 0) {
    await processFiles(textFiles, 'TEXT');
  }
  const ignoredCount = files.length - imageFiles.length - textFiles.length;
  if (ignoredCount > 0) {
    // 拖入文件既不是图片也不是支持的文本类型：明确提示，不再静默忽略
    toast.warning(`已忽略 ${ignoredCount} 个不支持的文件（仅支持图片与文本类文件）`);
  }
};

// 内容预览相关（粘贴自动转换的文本文件预览）
const previewDialogVisible = ref(false);
const previewContent = ref('');
const previewFileName = ref('');

const showFilePreview = (file: any) => {
  if (!file.isPasted || !file.originalContent) return;
  previewContent.value = file.originalContent;
  previewFileName.value = file.displayName;
  previewDialogVisible.value = true;
};

const closeFilePreview = () => {
  previewDialogVisible.value = false;
  previewContent.value = '';
  previewFileName.value = '';
};

const removeFile = (fileId: number) => {
  const index = uploadFiles.value.findIndex(file => file.id === fileId);
  if (index !== -1) {
    uploadFiles.value.splice(index, 1); // setter 会自动清理预览 URL
  }
};

// UI 交互函数
const triggerFileInput = () => fileInputRef.value?.click();
const triggerImageInput = () => imageInputRef.value?.click();

// 深度思考/网页搜索开关
const thinkingEnabled = ref(false);
const webSearchEnabled = ref(false);


// 从编辑器文档提取发送内容：纯文本（跳过技能徽标，避免 [/skill:...] 序列化文本污染消息）
// 同时收集显式选中的技能名
const extractSendContent = (): { text: string; skillNames: string[] } => {
  if (!editor.value) {
    return { text: inputContent.value, skillNames: [] };
  }
  const blocks: string[] = [];
  const skillNames: string[] = [];
  editor.value.state.doc.forEach((block: any) => {
    let line = '';
    block.descendants((node: any) => {
      const t = node.type.name;
      if (t === 'text') {
        line += node.text || '';
      } else if (t === 'hardBreak') {
        line += '\n';
      } else if (t === 'command') {
        const provider = node.attrs.providerId;
        const name = node.attrs.name;
        if (provider === 'skill' && name && !skillNames.includes(name)) {
          skillNames.push(name);
        }
      }
      return true;
    });
    blocks.push(line);
  });
  return { text: blocks.join('\n'), skillNames };
};

/**
 * 提交生成：只把提示词原文交给父组件，
 * 参考图 / 尺寸 / 张数 / 风格等参数都由父组件通过 slot 芯片收集。
 */
const submit = () => {
  const content = editor.value?.getText() ?? inputContent.value ?? '';
  if (!content.trim()) {
    return;
  }
  // 发送后历史游标归零：下一次 ↑ 从最新一条开始，而不是接着上一次的位置
  resetHistoryBrowse();
  emit('submit', content.trim());
};

// 显示上传等待对话框
async function showUploadWaitingDialog(uploadingCount: number): Promise<boolean> {
  try {
    await message.confirm(
      t('chat.input.uploadingDesc', { count: uploadingCount }),
      t('chat.input.uploadingTitle'),
      t('chat.input.continueWaiting'),
      t('chat.input.sendDirectly'),
      'warning',
      { closeOnClickModal: false },
    );
    return true; // 用户点击"继续等待"
  } catch {
    return false; // 用户点击"直接发送"或关闭弹窗
  }
}


const adjustTextareaHeight = () => {
  const textarea = messageInputRef.value;
  if (!textarea) return;

  textarea.style.height = "auto";
  let height = Math.min(textarea.scrollHeight, 240);
  if (height < 45) height = 45;
  textarea.style.height = height + "px";
  isInputExpanded.value = textarea.scrollHeight > 60;
};


// ==================== 命令选择弹窗（斜杠/艾特） ====================
const openCommandPicker = async (query: string = '', trigger: 'slash' | 'mention' = 'slash') => {
  pickerQuery.value = query;
  selectedIndex.value = 0;
  commandTrigger.value = trigger;
  // 按需加载对应触发方式的命令
  await loadCommands(trigger);
  commandPickerVisible.value = true;
};

const closeCommandPicker = () => {
  commandPickerVisible.value = false;
  pickerQuery.value = '';
  selectedIndex.value = 0;
};

/**
 * 触发风格面板时记下的 @ 位置。
 *
 * 用「节点绝对偏移」而不是「第几个字符」：Tiptap 的文档是多段结构，
 * 直接按字符数 insertContent 会插到错误的段落里。
 */
let atFrom = -1
let atTo = -1

/**
 * @ 触发风格面板。
 *
 * 与 / 命令共用「光标前文本」判定，但**不查询**（不像 / 会带 query 过滤）：
 * 风格一共十来项，全列出来更好选。
 *
 * 触发条件刻意只要求「光标前最后一个字符是 @」：早期版本还要求 @ 前是空格或行首，
 * 结果「生成全新的博美图片@」这种最自然的输入（@ 紧跟在中文后）根本不触发。
 * 位置由 {@link atFrom}/{@link atTo} 记下，选中风格时替换掉这个 @。
 */
const checkAtTrigger = () => {
  if (!editor.value || !props.allowStylePanel) return;
  const { $from } = editor.value.state.selection;
  const textBefore = $from.parent.textBetween(0, $from.parentOffset, '\n', '\n');
  const lastAt = textBefore.lastIndexOf('@');
  if (lastAt < 0) return;
  if (textBefore.slice(lastAt + 1).includes(' ')) return;
  const atPos = $from.pos - (textBefore.length - lastAt);
  atFrom = atPos;
  atTo = atPos + 1;
  emit('update:stylePanelOpen', true);
};

/**
 * 选中风格后的处理。
 *
 * 面板是被 @ 唤起的。以前会把风格描述写进 @ 所在位置——现在不再写：
 * 输入条本身有「选择器 + 芯片上缩略图」就能看出选了哪个风格，把描述文本
 * 塞进输入框是多余的，还可能和用户手打的文字重复。这里只把触发用的 @ 删掉，
 * 风格描述由提交端统一拼到提示词最前面。
 * 「无风格」同样只删 @。
 *
 * @param item 选中的风格项
 */
const onPickStyle = (item: StyleItem) => {
  emit('pick-style', item.key);
  if (!editor.value || atFrom < 0) {
    emit('update:stylePanelOpen', false);
    return;
  }
  editor.value
    .chain()
    .focus()
    .deleteRange({ from: atFrom, to: atTo })
    .run();
  atFrom = -1;
  atTo = -1;
  emit('update:stylePanelOpen', false);
};

const checkCommandTrigger = () => {
  if (!editor.value) return;

  const { state } = editor.value;
  const { selection } = state;
  const { $from } = selection;

  const textBefore = $from.parent.textBetween(0, $from.parentOffset, '\n', '\n');

  // 检测 / 触发（斜杠命令）
  const lastSlashIndex = textBefore.lastIndexOf('/');
  if (lastSlashIndex >= 0) {
    const charBeforeSlash = textBefore[lastSlashIndex - 1];
    if (lastSlashIndex === 0 || charBeforeSlash === ' ' || charBeforeSlash === '\n') {
      const query = textBefore.slice(lastSlashIndex + 1);
      if (!query.includes(' ')) {
        openCommandPicker(query, 'slash');
        return;
      }
    }
  }

  // 检测 @ 触发：会话里 @ 是「提及对象」，生图页 @ 打开风格面板，两者互斥。
  // 有风格面板时把 @ 让给面板，否则退回原有的 mention 命令。
  const lastAtIndex = textBefore.lastIndexOf('@');
  if (!props.allowStylePanel && lastAtIndex >= 0) {
    const charBeforeAt = textBefore[lastAtIndex - 1];
    if (lastAtIndex === 0 || charBeforeAt === ' ' || charBeforeAt === '\n') {
      const query = textBefore.slice(lastAtIndex + 1);
      if (!query.includes(' ')) {
        openCommandPicker(query, 'mention');
        return;
      }
    }
  }

  closeCommandPicker();
};

const handlePickerKeydown = (e: KeyboardEvent) => {
  if (!commandPickerVisible.value || !commandPickerRef.value) return;

  switch (e.key) {
    case 'ArrowDown':
      e.preventDefault();
      commandPickerRef.value.moveDown();
      break;
    case 'ArrowUp':
      e.preventDefault();
      commandPickerRef.value.moveUp();
      break;
    case 'Enter':
      e.preventDefault();
      commandPickerRef.value.confirmSelection();
      break;
    case 'Escape':
      e.preventDefault();
      closeCommandPicker();
      break;
  }
};

const selectCommand = (item: any) => {
  if (!editor.value) return;

  const { state } = editor.value;
  const { selection } = state;
  const { $from } = selection;

  const textBefore = $from.parent.textBetween(0, $from.parentOffset, '\n', '\n');
  const slashIndex = textBefore.lastIndexOf('/');

  // 删除触发字符（/ 或 @）及其后的查询文本
  const triggerIndex = textBefore.lastIndexOf('/');
  const atIndex = textBefore.lastIndexOf('@');
  const delIndex = Math.max(triggerIndex, atIndex);

  if (delIndex >= 0) {
    const from = $from.start() + delIndex;
    const to = $from.pos;
    editor.value.chain().focus().deleteRange({ from, to }).run();
  }

  const providerId = item.providerId || 'skill';
  const name = item.name;
  const label = item.label || item.name;
  const trigger = commandTrigger.value === 'mention' ? '@' : '/';

  editor.value
    .chain()
    .focus()
    .insertContent({
      type: 'command',
      attrs: { providerId, name, label, trigger },
    })
    .run();

  closeCommandPicker();
  editorContent.value = editor.value.getText();
};

// ==================== 命令数据加载（按需 + 缓存） ====================
const loadCommands = async (trigger: 'slash' | 'mention') => {
  try {
    const res = await apiService.fetchCommands(trigger, props.characterId || undefined);
    commandsCache[trigger] = res.items || [];
  } catch (error) {
    console.error('获取命令列表失败:', error);
  }
};


// 编辑器高度自适应
watch(editorContent, () => {
  nextTick(() => {
    const pmEl = document.querySelector('.message-editor .ProseMirror') as HTMLElement | null;
    if (pmEl) {
      pmEl.style.minHeight = '52px';
      pmEl.style.maxHeight = '240px';
      isInputExpanded.value = pmEl.scrollHeight > 60;
    }
  });
});

// 监听思考强度配置变化，同步到本地状态
watch(() => props.config?.thinkingEffort, (newEffort) => {
  if (newEffort !== undefined && newEffort !== localThinkingEffort.value) {
    localThinkingEffort.value = newEffort;
  }
}, { immediate: true });

// 角色/会话级默认能力：进入会话时预置深度思考、在线检索开关
watch(() => props.config?.defaultThink, (val) => {
  if (val === true || val === false) thinkingEnabled.value = val;
}, { immediate: true });
watch(() => props.config?.defaultSearch, (val) => {
  if (val === true || val === false) webSearchEnabled.value = val;
}, { immediate: true });

watch(() => props.buttons, (value) => {
  // 外部传入的按钮配置只影响非模型特性控制的按钮
  Object.keys(showButtons).forEach(key => {
    const k = key as keyof typeof showButtons;
    if (value && k in value) {
      showButtons[k] = value[k];
    }
  });
}, { immediate: true });

// 全局点击事件：点击外部关闭技能弹层
const handleClickOutside = (e: MouseEvent) => {
  if (commandPickerVisible.value) {
    const pickerEl = commandPickerRef.value?.$el as HTMLElement;
    const skillBtn = document.querySelector('.skill-btn') as HTMLElement;
    if (pickerEl && !pickerEl.contains(e.target as Node) && 
        skillBtn && !skillBtn.contains(e.target as Node)) {
      closeCommandPicker();
    }
  }
};

onMounted(() => {
  adjustTextareaHeight();
  initThinkingEffort(); // 初始化思考强度
  document.addEventListener('click', handleClickOutside);

  // 初始化 Tiptap 编辑器
  try {
    const tiptapEditor = new Editor({
      extensions: [
        StarterKit,
        Placeholder.configure({
          placeholder: props.placeholder,
        }),
      ],
      content: props.value || '',
      editable: true,
      editorProps: {
        handleKeyDown: (_view, event) => {
          // 弹窗打开时拦截键盘事件
          if (commandPickerVisible.value) {
            if (['ArrowUp', 'ArrowDown', 'Enter', 'Escape'].includes(event.key)) {
              handlePickerKeydown(event);
              return true;
            }
          }
          // 输入历史：↑ 往更早翻（空输入框 / 光标在开头时接管），↓ 往新翻。
          // 组合键不接管：Shift+↑ 选字、Ctrl+↑ 跳段这些语义要保留。
          if ((event.key === 'ArrowUp' || event.key === 'ArrowDown')
            && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey
            && props.history.length) {
            const browsing = historyIndex.value >= 0
            if (event.key === 'ArrowUp' && (browsing || isCaretAtStart())) {
              event.preventDefault();
              moveHistory(1);
              return true;
            }
            if (event.key === 'ArrowDown' && browsing) {
              event.preventDefault();
              moveHistory(-1);
              return true;
            }
          }
          // Shift+Enter 换行，Enter 发送消息
          if (event.key === 'Enter' && !event.shiftKey) {
            // 与发送按钮相同的禁用条件
            if (props.readonly || !inputContent.value.trim() || props.busy) {
              event.preventDefault();
              return true;
            }
            event.preventDefault();
            submit();
            return true;
          }
          // Shift+Enter 允许默认行为（换行）
          if (event.key === 'Enter' && event.shiftKey) {
            return false;
          }
          return false;
        },
        handlePaste: (_view, event) => {
          // 调用自定义粘贴处理，阻止 Tiptap 默认行为
          handlePaste(event);
          return true;
        },
      },
      onUpdate: ({ editor: ed }) => {
        editorContent.value = ed.getText();
        // 用户接着打字（不是翻历史触发的写入）就结束翻历史状态
        if (!writingHistory) {
          resetHistoryBrowse();
        }
        checkCommandTrigger();
        checkAtTrigger();
        nextTick(() => {
          const pmEl = document.querySelector('.message-editor .ProseMirror') as HTMLElement | null;
          if (pmEl) {
            const height = Math.min(pmEl.scrollHeight, 240);
            pmEl.style.minHeight = '58px';
            pmEl.style.maxHeight = '240px';
            isInputExpanded.value = pmEl.scrollHeight > 60;
            // 自动滚动光标到可见区域（修复 Shift+Enter 换行时光标被遮挡）
            ed.commands.scrollIntoView();
          }
        });
      },
      onFocus: () => {
        focused.value = true;
        emit('focus');
      },
      onBlur: () => {
        focused.value = false;
        emit('blur');
        setTimeout(() => {
          if (!document.querySelector('.command-picker:hover')) {
            closeCommandPicker();
          }
        }, 200);
      },
    });
    editor.value = tiptapEditor;

    // 将编辑器处理器挂载到 DOM 元素，供全局右键菜单使用（解耦方式）
    const editorEl = document.querySelector('.message-editor') as (HTMLElement & { __editorHandler?: unknown }) | null;
    if (editorEl) {
      editorEl.__editorHandler = {
        getSelectionText: () => {
          return tiptapEditor.state.doc.textBetween(
            tiptapEditor.state.selection.from,
            tiptapEditor.state.selection.to,
            '',
          );
        },
        paste: (text: string) => {
          tiptapEditor.chain().focus().insertContent(text).scrollIntoView().run();
        },
        deleteSelection: () => {
          tiptapEditor.commands.deleteSelection();
        },
        selectAll: () => {
          tiptapEditor.commands.focus();
          tiptapEditor.commands.selectAll();
        },
      };
      editorEl.setAttribute('data-editor-handler', 'true');
    }
  } catch (err) {
    console.error('[ChatInput] Tiptap editor init failed:', err);
  }
});

// 清理事件监听器和预览 URL
onUnmounted(() => {
  document.removeEventListener('click', handleClickOutside);
  if (modelOpenTimer) clearTimeout(modelOpenTimer)
  if (modelCloseTimer) clearTimeout(modelCloseTimer)

  // 销毁编辑器
  if (editor.value) {
    editor.value.destroy();
  }

  // 清理所有预览 URL，防止内存泄漏
  previewUrls.value.forEach((url, fileId) => {
    if (url?.startsWith('blob:')) {
      URL.revokeObjectURL(url);
    }
  });
  previewUrls.value.clear();
});

/**
 * 在光标处插入文本
 */
function insertText(text: string) {
  if (!editor.value || !text) return;
  editor.value.chain().focus().insertContent(text).scrollIntoView().run();
}

/**
 * 插入 snip 选区徽标
 */
function insertBadge(data: {
  path: string;
  fileName: string;
  startLine?: number;
  endLine?: number;
  content: string;
  label: string;
}) {
  if (!editor.value) return;
  editor.value
    .chain()
    .focus()
    .insertContent({
      type: 'command',
      attrs: {
        providerId: 'snip',
        name: 'quote',
        label: data.label,
        trigger: '/',
        path: data.path,
        start: data.startLine ? String(data.startLine) : '',
        end: data.endLine ? String(data.endLine) : '',
        content: data.content,
      },
    })
    .run();
  editorContent.value = editor.value.getText();
}

/**
 * 清空当前画布草稿：清空编辑器文本与本地内容镜像。
 *
 * <p>参考图由父页面持有（本组件只发 {@code pick-reference}），故由父页面一并清。</p>
 */
function clearDraft() {
  try {
    editor.value?.commands?.clearContent?.(true);
  } catch {
    // 编辑器未就绪时忽略
  }
  editorContent.value = '';
}

defineExpose({ insertText, insertBadge, clearDraft });
</script>
<style scoped>
/* ============================================================================
   令牌口径（与本应用其余已改组件统一）：
   1. 圆角、过渡统一取 --el-radius-* / --el-transition-duration-fast 令牌。
      --el-transition-duration 在 EP base.css 里恒为 .3s 且 koi 不覆盖，
      写 var(--el-transition-duration, 0.2s) 的兜底是死代码、实际 .3s，
      所以微交互一律用 -fast 档。
   2. 卡片 / 容器不加投影。.thinking-active 的 drop-shadow 不是卡片投影，
      是「灯泡亮起」的发光反馈，关掉就看不出深度思考已开启，故保留，
      只把色源从写死的翠绿换成成功语义色。
   3. 结构色统一走 --el-*；--color-text-gray / --color-text /
      --color-primary* 在 refactor.css 里都映射到 --el-* 同名档。
   ============================================================================ */

/* 思考按钮激活状态 - 灯泡亮起
   翠绿 #10b981 就是「成功 / 已开启」的语义，改用 --el-color-success
   后跟主题统一（且亮暗两套都有对应档）。 */
.thinking-active {
  color: var(--el-color-success) !important;
  filter: drop-shadow(0 0 4px color-mix(in srgb, var(--el-color-success) 50%, transparent));
}

.thinking-active-text {
  color: var(--el-color-success) !important;
  font-weight: 600;
}

/* 输入框区域样式 */
.input-area {
  position: relative;
  z-index: 10;
}

/* 拖拽悬停高亮 */
.input-area.drag-over {
  border-color: var(--el-color-primary) !important;
  background-color: color-mix(in srgb, var(--el-color-primary) 8%, var(--el-bg-color)) !important;
}

/* Tiptap 编辑器样式 - 模拟 textarea */
:deep(.message-editor .ProseMirror) {
  width: 100%;
  min-height: 52px;
  max-height: 240px;
  border: none;
  resize: none;
  outline: none;
  font-size: var(--size-text-base, 14px);
  line-height: calc(var(--size-text-base) * 1.6);
  padding: 0 8px;
  background: transparent;
  overflow-y: auto;
  box-sizing: border-box;
  transition: height var(--el-transition-duration-fast, 0.2s) ease;
  color: inherit;
}

:deep(.message-editor .ProseMirror p) {
  margin: 0;
}

/* Placeholder 灰色提示文案样式 */
:deep(.message-editor .ProseMirror p.is-editor-empty:first-child::before) {
  content: attr(data-placeholder);
  float: left;
  color: var(--el-text-color-placeholder);
  pointer-events: none;
  height: 0;
}

/* 编辑器容器 */
.editor-container {
  position: relative;
}

/* 输入历史提示：钉在编辑器右下角的小字，不占布局、不接事件、不挡输入。
   带同色底避免和正文重叠时发虚；弹层打开 / 开始输入后随 historyHint 消失。 */
.history-hint {
  position: absolute;
  right: 8px;
  bottom: 4px;
  max-width: 70%;
  padding: 0 6px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-placeholder);
  background: var(--color-input-bg, transparent);
  border-radius: 4px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
  user-select: none;
}

/* 参数轨（生图）：张数 / 画幅 / 尺寸（视频为时长），与工具条同排、窄窗横向滚动不换行。
   与上方提示词留 6px、与下方工具条留 2px，让「输入」和「参数」同排显示。 */
/* 输入框底部只有一条横向基线：参数 + 工具 + 发送同排。
   参数组与左工具组各自可横向滚动、都不换行，右组发送始终贴右。 */
.bottom-rail {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 8px;
  padding-top: 6px;
  min-width: 0;
}

.param-rail {
  display: flex;
  flex: 0 1 auto;
  flex-wrap: nowrap;
  align-items: center;
  gap: 6px 10px;
  padding: 0 6px;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
}

.param-rail::-webkit-scrollbar {
  display: none;
}

/* 参数轨最左的前置控件组（模型）：不参与横向滚动，始终可见 ——
   模型是这一行的起点，滚走了用户就不知道当前用的是什么模型。 */
.leading-rail {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

/* 命令徽标样式 */
:deep(.command-badge) {
  display: inline;
  font-size: 12px;
  line-height: inherit;
  cursor: pointer;
  user-select: none;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-primary);
  padding: 0 8px;
  /* 原值 4px → xs 档 */
  border-radius: var(--el-radius-xs, 4px);
  margin-right: 4px;
}

/* 保留旧样式兼容 */
.message-input {
  width: 100%;
  height: auto;
  border: none;
  resize: none;
  outline: none;
  font-size: var(--size-text-base);
  line-height: 1.8;
  padding: 0 8px;
  background: transparent;
  overflow-y: auto;
  box-sizing: border-box;
  transition: height var(--el-transition-duration-fast, 0.2s) ease;
  min-height: 58px;
}


/* 底部工具条始终一行：左右两组都不换行，左组内容超宽时横向滚动（滚动条隐藏）。
   右组 margin-left:auto 保证仍贴右。 */
.input-actions {
  flex: 1 1 auto;
  min-width: 0;
  flex-wrap: nowrap;
  justify-content: flex-start;
}

.left-tools {
  display: flex;
  align-items: center;
  /* 参数 chips 很宽（实测组内 min-content 540px），一行放不下就横向滚动，不换行 */
  flex-wrap: nowrap;
  row-gap: 4px;
  flex: 1 1 auto;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
}

.left-tools::-webkit-scrollbar {
  display: none;
}

:deep(.el-button+.el-button) {
  margin-left: 0;
}

.right-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-left: auto;
}

.right-tools {
  display: flex;
  align-items: center;
}


/* 工具按钮 - 原生 button */
.tool-btn {
  color: var(--el-text-color-secondary);
  cursor: pointer;
  font-size: 14px;
  height: 28px;
  padding: 0 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  transition:
    background-color var(--el-transition-duration-fast, 0.2s) ease,
    color var(--el-transition-duration-fast, 0.2s) ease;
  background: transparent;
  border: none;
  /* 原值 6px → sm 档 */
  border-radius: var(--el-radius-sm, 6px);
  outline: none;
}

/* 28px 高的纯图标按钮，浏览器默认 outline 太弱，改用主色光环 */
.tool-btn:focus-visible {
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--el-color-primary) 12%, transparent);
}

.tool-btn:hover {
  background: var(--el-fill-color-light);
  color: var(--el-text-color-primary);
}

.tool-btn:active {
  background: var(--el-fill-color);
}

/* 提示词优化进行中：按钮禁用但保留可点区域，避免行宽跳动 */
.tool-btn.is-busy,
.tool-btn:disabled {
  cursor: default;
  opacity: 0.75;
}

.tool-btn.is-busy:hover {
  background: transparent;
  color: var(--el-text-color-secondary);
}

/* 纯 CSS 转圈：不引图标库的 loading 组件，避免为一个 14px 指示器多打一个依赖 */
.tool-spinner {
  width: 13px;
  height: 13px;
  border: 2px solid color-mix(in srgb, currentColor 25%, transparent);
  border-top-color: currentColor;
  border-radius: 50%;
  animation: tool-spin 0.7s linear infinite;
}

@keyframes tool-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {

  .tool-spinner {
    animation-duration: 2.4s;
  }
}

/* 激活态底色原为写死的 #e6f7ff / hover #bae7ff（Ant Design 蓝），
   在 9 套主题下都不会跟随，且与主按钮撞色。改用主色的浅底档 */
.tool-btn-active {
  background: var(--el-color-primary-light-9) !important;
  color: var(--el-color-primary) !important;
}

.tool-btn-active:hover {
  background: var(--el-color-primary-light-8) !important;
  color: var(--el-color-primary) !important;
}

/* 模型选择器按钮 - 原生 button */
/* 响应式：窗口太窄时隐藏按钮文字 */
@media (max-width: 1100px) {
  .btn-label {
    display: none;
  }
}

/* 响应式：更窄窗口隐藏技能/深度思考/在线检索按钮，收敛到 + 菜单 */
@media (max-width: 900px) {
  .skill-btn,
  .thinking-toggle,
  .search-toggle {
    display: none !important;
  }
}

/* 技能按钮 */
.skill-btn {
  display: flex;
  align-items: center;
  gap: 4px;
}

.model-selector-btn {
  cursor: pointer;
  height: 28px;
  padding: 0 8px;
  border: none;
  /* 原值 16px → xl 档（28px 高的按钮，16px 即胶囊） */
  border-radius: var(--el-radius-xl, 16px);
  background-color: transparent;
  color: var(--el-text-color-primary);
  display: flex;
  align-items: center;
  justify-content: center;
  width: 90px;
  overflow: hidden;
  outline: none;
  font-size: 12px;
  transition: background-color var(--el-transition-duration-fast, 0.2s) ease;
}

.model-selector-btn:focus-visible {
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--el-color-primary) 12%, transparent);
}

.model-selector-btn:hover {
  background: var(--el-fill-color-light);
  color: var(--el-text-color-primary);
}

.model-selector-btn:active {
  background: var(--el-fill-color);
}

.model-selector-btn.is-open {
  background: var(--el-fill-color);
}

/* 发送按钮 - 原生 button */
.send-btn {
  cursor: pointer;
  width: 28px;
  height: 28px;
  border: none;
  /* 原值 50%（正圆）→ full 档 */
  border-radius: var(--el-radius-full, 9999px);
  background-color: var(--el-color-primary);
  color: var(--el-color-white);
  display: flex;
  align-items: center;
  justify-content: center;
  transition:
    background-color var(--el-transition-duration-fast, 0.2s) ease,
    transform var(--el-transition-duration-fast, 0.2s) ease;
  outline: none;
  flex-shrink: 0;
}

/* 28px 的正圆图标按钮，浏览器默认 outline 会贴着圆边几乎看不见 */
.send-btn:focus-visible {
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--el-color-primary) 12%, transparent);
}

.send-btn:hover:not(:disabled) {
  background-color: var(--el-color-primary-dark-2);
}

.send-btn:active:not(:disabled) {
  background-color: var(--el-color-primary-dark-2);
  transform: scale(0.92);
}

.send-btn:disabled {
  background-color: var(--el-text-color-disabled);
  cursor: not-allowed;
  /* 禁用态可读性：主题色系的禁用底色只是"淡化的主题色"（如涂鸦本的
     米色、蒸汽朋克的黄铜色），看不出"关"。降不透明度 + 去饱和，
     任何主题下都能一眼区分 */
  opacity: 0.45;
  filter: saturate(0.4);
}

/* 停止按钮：语义是「危险 / 中断」，改用 --el-color-danger 及派生档，
   原值 #f56c6c 是写死的 EP danger，与本应用 refactor.css 的 #dc2626 不同步 */
.send-btn.stop-btn {
  background-color: var(--el-color-danger);
  color: var(--el-color-white);
}

/* hover / active 用「与纯白 / 纯黑混合」表达原值 #f78989（提亮）与 #e64242（压暗），
   这样深色模式下也不会出现「深色底上越按越亮」的怪异手感 */
.send-btn.stop-btn:hover {
  background-color: color-mix(in srgb, var(--el-color-danger) 85%, white);
}

.send-btn.stop-btn:active {
  background-color: color-mix(in srgb, var(--el-color-danger) 80%, black);
}

.send-btn.queue-btn {
  background-color: var(--el-color-primary);
  position: relative;
}

.send-btn.queue-btn:hover:not(:disabled) {
  background-color: var(--el-color-primary-dark-2);
}

/* ========== 粘贴文本预览弹窗样式 ========== */

/* 弹窗 body 利用 el-dialog 原生滚动 */
.pasted-preview-dialog :deep(.el-dialog__body) {
  max-height: 65vh;
  overflow-y: auto;
  padding: 16px 20px;
}

.pasted-preview-text {
  margin: 0;
  padding: 16px;
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-light);
  /* 原值 8px → md 档 */
  border-radius: var(--el-radius-md, 8px);
  font-size: 13px;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: 'Cascadia Code', 'Fira Code', 'Consolas', 'Menlo', monospace;
  color: var(--el-text-color-primary);
}

/* 尊重系统「减少动态效果」偏好 */
@media (prefers-reduced-motion: reduce) {
  :deep(.message-editor .ProseMirror),
  .message-input,
  .tool-btn,
  .model-selector-btn,
  .send-btn {
    transition: none;
  }
  .send-btn:active:not(:disabled) {
    transform: none;
  }
}
</style>
