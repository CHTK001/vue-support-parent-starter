<script setup lang="ts">
/**
 * 终端右侧工具面板：文件管理 / 命令片段。
 *
 * <p>终端显示区右侧的一根小列（默认 300px，可拖宽并记忆），内部滚动：文件管理看
 * 「名称 / 大小 / 是否目录」，片段看「名称 / 首行 / 备注 / 体量」。双击或回车把片段
 * 下发到当前终端；双击目录进入。</p>
 *
 * <p><b>索引簿（Index Book）</b>：面板像一本通讯录 —— 片段按名称首字分节
 * （重启 nginx → 重、tail 命令 → T），文件按类型分节（目录 / 脚本 / 配置 / 归档 /
 * 日志 / 其他）。右缘一根字母索引条，点字即滚到该节，找东西从「滚动」变成「翻页」。
 * 分组判定全部在 {@link ./terminalPanelGroups} 纯函数层，可单独跑单测。</p>
 *
 * <p>面板属于主机工作区：页签和图标操作复用 Re* 控件，配色、圆角与留白取 koi
 * 系统令牌，随应用明暗主题切换。仅命令预览与路径使用等宽字体；终端画面继续
 * 使用其独立配色，不把 iframe 内的主题复制到工具面板。</p>
 *
 * <p><b>键盘与触屏</b>：列表容器可获得焦点，↑/↓ 移动、Enter 执行、Esc 取消选中；
 * 行尾常驻图标动作，不依赖双击或鼠标悬停。</p>
 *
 * 交互约定：
 * - 单击 = 选中；双击 / Enter / 行尾动作 = 执行（片段）或进入（目录）。
 * - 页面级快捷键由外层负责，本组件只处理列表内键盘。
 *
 * @author CH
 * @since 4.0.0.58
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { message } from '@repo/core'
import ReButton from '@repo/ui/re-button'
import ReButtonGroup from '@repo/ui/re-button-group'
import { getSnippets, sftpList } from '../api'
import type { SnippetView } from '../views/snippet/snippetView'
import { filterSnippets, toSnippetViews } from '../views/snippet/snippetView'
import {
  FILE_TYPE_TONE,
  groupFileEntries,
  groupSnippetViews,
  snippetGroupKeys,
  type PanelFileEntry,
  type PanelGroup,
} from './terminalPanelGroups'

const props = withDefaults(
  defineProps<{
    /** 当前终端所在主机（文件管理的目标主机；null 时文件管理待连接） */
    hostId: number | null
    /** 当前终端所在主机名（展示用） */
    hostName: string
    /** 双击片段时回填到终端的命令（由外层下发到 iframe 终端） */
    onCommand?: (command: string) => void
    /** 面板展开态（由外层工具条图标控制开关） */
    visible: boolean
    /** 终端 pwd 回传的当前目录（非空时文件页签自动定位过去） */
    path?: string
    /** 目录回传序号：同一路径重复 pwd 也要重新定位 */
    pathSeq?: number
    /**
     * 是否提供「文件」页签。
     *
     * <p>文件页签走的是 SFTP（`/ms/server/sftp/{hostId}`，本质是 SSH 通道）。
     * 只有 SSH / Telnet 会话才存在这条通道；VNC / RDP 会话没有 SSH 时强行调用，
     * 只会把「SSH 连接失败: xxx:22，远程计算机拒绝网络连接」这种底层报错抛给用户。
     * 所以由外层按会话协议决定开关，默认 true 兼容老调用方。</p>
     */
    fileEnabled?: boolean
  }>(),
  { hostId: null, hostName: '', onCommand: undefined, visible: true, path: '', pathSeq: 0, fileEnabled: true },
)

const emit = defineEmits<{
  (e: 'update:visible', visible: boolean): void
  (e: 'close'): void
}>()

/** 页签：文件管理 / 片段 */
const tab = ref<'files' | 'snippets'>('snippets')

/** 页签使用工作区已有的分段控件；不提供文件通道时只保留片段。 */
const tabOptions = computed(() => [
  { value: 'snippets', label: '片段', icon: 'DocumentCopy', count: snippetLoading.value ? undefined : search.value.length },
  ...(props.fileEnabled ? [{ value: 'files', label: '文件', icon: 'FolderOpened', count: filesLoaded.value ? entries.value.length : undefined }] : []),
])

/* ==================== 面板宽度 ==================== */

/** 宽度记忆键（平台级只有一处，按浏览器本地存即可） */
const WIDTH_KEY = 'sc.term.sidepanel.width'

/** 允许的最小宽度 */
const MIN_WIDTH = 240

/** 允许的最大宽度（再宽会吃掉终端可视区） */
const MAX_WIDTH = 520

/** 当前宽度 */
const width = ref(300)

onMounted(() => {
  try {
    const saved = Number(localStorage.getItem(WIDTH_KEY))
    if (saved >= MIN_WIDTH && saved <= MAX_WIDTH) width.value = saved
  } catch {
    // 隐私模式 / 禁用 storage：忽略，用默认宽度
  }
})

/**
 * 记住宽度。
 */
function persistWidth(): void {
  try {
    localStorage.setItem(WIDTH_KEY, String(Math.round(width.value)))
  } catch {
    // 同上：存不了就算了，不影响本次会话
  }
}

/** 当前拖动会话的清理入口。 */
let stopResize: (() => void) | undefined

/** 拖左边缘调宽，捕获指针以跨过终端 iframe。 */
function startResize(ev: PointerEvent): void {
  ev.preventDefault()
  stopResize?.()
  const grip = ev.currentTarget as HTMLElement
  grip.setPointerCapture(ev.pointerId)
  const startX = ev.clientX
  const startWidth = width.value
  const onMove = (e: PointerEvent): void => {
    // 面板贴在右侧：鼠标往左（x 变小）应变更宽
    const next = startWidth + (startX - e.clientX)
    width.value = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, next))
  }
  const onUp = (): void => {
    stopResize?.()
    persistWidth()
  }
  stopResize = () => {
    grip.removeEventListener('pointermove', onMove)
    grip.removeEventListener('pointerup', onUp)
    grip.removeEventListener('pointercancel', onUp)
    grip.removeEventListener('lostpointercapture', onUp)
    stopResize = undefined
    if (grip.hasPointerCapture(ev.pointerId)) grip.releasePointerCapture(ev.pointerId)
  }
  // 捕获指针后跨过终端 iframe 仍能持续调宽。
  grip.addEventListener('pointermove', onMove)
  grip.addEventListener('pointerup', onUp)
  grip.addEventListener('pointercancel', onUp)
  grip.addEventListener('lostpointercapture', onUp)
}

/**
 * 键盘调宽（把手可聚焦，左右箭头各 20px）。
 *
 * @param e 键盘事件
 */
function onGripKey(e: KeyboardEvent): void {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
  e.preventDefault()
  const delta = e.key === 'ArrowLeft' ? 20 : -20
  width.value = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width.value + delta))
  persistWidth()
}

/** 拖宽只改变几何尺寸，所有视觉属性由系统 koi 令牌提供。 */
const rootStyle = computed(() => ({ width: `${width.value}px` }))

/* ==================== 片段管理 ==================== */

/** 片段搜索关键字 */
const keyword = ref('')
/** 片段列表 */
const snippets = ref<SnippetView[]>([])
const snippetLoading = ref(false)
const snippetError = ref('')

onMounted(loadSnippets)

async function loadSnippets(): Promise<void> {
  snippetLoading.value = true
  snippetError.value = ''
  try {
    snippets.value = toSnippetViews(await getSnippets())
  } catch (e) {
    snippetError.value = String((e as Error)?.message ?? e)
  } finally {
    snippetLoading.value = false
  }
}

/** 搜索结果 */
const search = computed(() => filterSnippets(snippets.value, keyword.value))

/** 索引簿：片段按名称首字分节（组内保持传入顺序，键盘导航顺序跟着组走） */
const snippetGroups = computed<PanelGroup<SnippetView>[]>(() => groupSnippetViews(search.value))

/** 片段页索引条上的字（按组顺序） */
const snippetGroupKeysList = computed<string[]>(() => snippetGroupKeys(snippetGroups.value))

/** 双击片段 → 下发到终端执行 */
function onExecute(v: SnippetView): void {
  if (v.empty) {
    message.warning(`片段「${v.name}」没有正文`)
    return
  }
  const c = props.onCommand
  if (!c) {
    message.warning('双击片段不执行：未注册终端下发通道')
    return
  }
  markRecent(v.id)
  c(v.content)
}

/** 最近下发过的片段（本地记忆，跨会话保留；只影响一个标记，不改变排序） */
const RECENT_KEY = 'sc.term.sidepanel.recent'

/** 最近下发的片段 id，最新的在前 */
const recentIds = ref<number[]>([])

onMounted(() => {
  try {
    const raw = localStorage.getItem(RECENT_KEY)
    const parsed = raw ? JSON.parse(raw) : null
    if (Array.isArray(parsed)) recentIds.value = parsed.filter(x => typeof x === 'number').slice(0, 20)
  } catch {
    // 存不了/读不了都不影响功能
  }
})

/**
 * 记一次下发（最多留 20 条）。
 *
 * @param id 片段 id
 */
function markRecent(id: number): void {
  recentIds.value = [id, ...recentIds.value.filter(x => x !== id)].slice(0, 20)
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(recentIds.value))
  } catch {
    // 同上
  }
}

function countLabel(n: number): string {
  return n === 1 ? '1 行' : `${n} 行`
}

/* ==================== 文件管理（小列版） ==================== */

/** 文件条目：只铺列表需要的维度，比 ScSftpPanel 的 ReTable 更窄 */
interface FileEntry {
  name: string
  /** 后端返回 directory 标记（可选） */
  directory?: boolean
  size?: number
  /** 当前文件的路径（目录跳转时拼接） */
  path?: string
}

const fileDir = ref('/')
const entries = ref<FileEntry[]>([])
const fileLoading = ref(false)
const fileError = ref('')

/** 文件页签是否已经加载过一次（未读取时不显示计数）。 */
const filesLoaded = ref(false)

/** 文件页签的本地过滤：只过滤已加载的当前目录，不发请求（敲一个字就发一次 SFTP 会卡） */
const fileKeyword = ref('')

/**
 * 排序与过滤后的条目。
 *
 * <p>目录优先、再按名称（中文按拼音序）。后端返回的顺序取决于 SFTP 实现，
 * 不同服务端不一致；在客户端统一排一次，同一台机器每次打开看到的顺序才稳定。
 * 索引簿的分组在这一层之上：先排好序，再按类型分节。</p>
 */
const sortedEntries = computed<FileEntry[]>(() => {
  const kw = fileKeyword.value.trim().toLowerCase()
  const rows = kw
    ? entries.value.filter(e => e.name.toLowerCase().includes(kw))
    : [...entries.value]
  return rows.sort((a, b) => {
    const byDir = (b.directory ? 1 : 0) - (a.directory ? 1 : 0)
    if (byDir !== 0) return byDir
    return a.name.localeCompare(b.name, 'zh')
  })
})

/** 索引簿：文件按类型分节（目录 / 脚本 / 配置 / 归档 / 日志 / 其他） */
const fileGroups = computed<PanelGroup<FileEntry>[]>(() =>
  groupFileEntries(sortedEntries.value as PanelFileEntry[]),
)

/**
 * 加载当前目录。
 *
 * @param quiet 静默刷新（终端 pwd 回传时用）：不显示「读取中」占位，
 *              目录内容原地替换，避免敲一个 pwd 就让右侧面板闪一下。
 */
async function loadFiles(quiet = false): Promise<void> {
  fileError.value = ''
  if (!props.fileEnabled) {
    entries.value = []
    return
  }
  if (!props.hostId) {
    entries.value = []
    return
  }
  if (!quiet) fileLoading.value = true
  try {
    const raw = await sftpList(props.hostId, fileDir.value)
    entries.value = (raw ?? []).map(e => ({
      name: String(e.name ?? ''),
      directory: e.directory ?? !!e.directories,
      size: e.size,
      path: e.path ?? e.name,
    }))
    filesLoaded.value = true
  } catch (e) {
    fileError.value = (e as Error)?.message || '暂时无法读取目录，请检查主机连接后重试。'
    message.error(fileError.value)
  } finally {
    if (!quiet) fileLoading.value = false
  }
}

/** 进入目录 */
function enter(entry: FileEntry): void {
  if (!entry.directory) return
  fileDir.value = (fileDir.value.endsWith('/') ? fileDir.value : `${fileDir.value}/`) + entry.name
  loadFiles()
}

/**
 * 回到上级。
 *
 * <p>以前用正则删最后一段：`/[^/]+\/?$/`。遇到 `//`、结尾多斜杠或空段时容易少删/多删一段。
 * 改成按段重建，任何形态的路径都只上升一层。</p>
 */
function up(): void {
  const dir = fileDir.value
  if (dir === '/') return
  const parts = dir.split('/').filter(Boolean)
  parts.pop()
  fileDir.value = parts.length ? `/${parts.join('/')}` : '/'
  selectedKey.value = ''
  loadFiles()
}

/** 刷新当前目录 */
function refresh(): void {
  loadFiles()
}

/** 规范化终端回传目录：去引号、反斜杠转正斜杠、去尾斜杠（根保留） */
function normalizeDir(raw: string): string {
  let dir = raw.trim().replace(/^['"]|['"]$/g, '')
  if (!dir) return ''
  dir = dir.replace(/\\/g, '/')
  if (dir.length > 1) dir = dir.replace(/\/+$/, '')
  return dir || '/'
}

/**
 * 把文件页签定位到终端当前目录（终端执行 pwd 后回传）。
 * @param raw 终端输出的绝对路径
 */
function gotoDir(raw: string): void {
  if (!props.fileEnabled) return
  const dir = normalizeDir(raw)
  if (!dir) return
  tab.value = 'files'
  fileDir.value = dir
  loadFiles(true)
}

/* 首次展开：按已回传的目录初始化；后续 pwd 靠序号触发（同一路径也要重新定位） */
watch(() => props.pathSeq, () => { if (props.path) gotoDir(props.path) })
onMounted(() => { if (props.path) gotoDir(props.path) })

/**
 * 人性化字节数展示。
 *
 * <p>以前只到 MB：一个 4.4GB 的 jar 会显示成「4505.6 MB」，读起来没有量级概念。
 * 这里补齐 GB / TB，并把 MB 以上保留一位小数。</p>
 *
 * @param bytes 字节数
 * @returns 展示文本
 */
function formatSize(bytes?: number): string {
  if (bytes == null) return '-'
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${kb.toFixed(1)} KB`
  const mb = kb / 1024
  if (mb < 1024) return `${mb.toFixed(1)} MB`
  const gb = mb / 1024
  if (gb < 1024) return `${gb.toFixed(1)} GB`
  return `${(gb / 1024).toFixed(2)} TB`
}

/** 切页签 */
function onTab(next: 'files' | 'snippets'): void {
  if (next === 'files' && !props.fileEnabled) return
  tab.value = next
  selectedKey.value = ''
  if (next === 'files') loadFiles()
}

/** 会话协议换到不支持文件通道时，页签从「文件」退回「片段」 */
watch(() => props.fileEnabled, (enabled) => {
  if (!enabled && tab.value === 'files') tab.value = 'snippets'
})

/* ==================== 选中与键盘导航 ==================== */

/** 当前高亮的行键（`s:<id>` / `f:<path>`） */
const selectedKey = ref('')

/** 列表容器（滚动定位只在容器内找，避免多终端并存时滚错面板） */
const bodyEl = ref<HTMLElement | null>(null)

/**
 * 单击选中，并把焦点交给该行。
 *
 * <p>关键修复：行是 div，点了不会自动获得焦点，焦点还留在终端 iframe 上，
 * 于是紧接着按 ↑/↓ 毫无反应。选中时显式 {@code focus()}，键盘链才成立
 * （行是 {@code tabindex="-1"}，可编程聚焦但不进 Tab 序列）。</p>
 *
 * @param e   点击事件
 * @param key 行键
 */
function select(e: MouseEvent, key: string): void {
  selectedKey.value = key
  const el = e.currentTarget as HTMLElement | null
  el?.focus()
}

/** 片段行键 */
function snippetKey(v: SnippetView): string {
  return `s:${v.id}`
}

/** 文件行键 */
function fileKey(e: FileEntry): string {
  return `f:${e.path ?? e.name}`
}

/** 当前列表里可见的行键（键盘移动的依据；按索引簿分组顺序展开） */
const visibleKeys = computed<string[]>(() => {
  const keys: string[] = []
  if (tab.value === 'snippets') {
    for (const g of snippetGroups.value) for (const v of g.items) keys.push(snippetKey(v))
    return keys
  }
  // 「上一级」行参与键盘导航，否则从第一行按 ↑ 会卡住
  if (fileDir.value !== '/') keys.push('f:..')
  for (const g of fileGroups.value) for (const e of g.items) keys.push(fileKey(e))
  return keys
})

/**
 * 上下移动选中行（首尾循环）。
 *
 * @param delta +1 向下 / -1 向上
 */
function moveSelection(delta: number): void {
  const keys = visibleKeys.value
  if (!keys.length) return
  const at = keys.indexOf(selectedKey.value)
  const next = at < 0 ? (delta > 0 ? 0 : keys.length - 1) : (at + delta + keys.length) % keys.length
  selectedKey.value = keys[next] ?? ''
  // 只滚列表容器，不把整页带走；查询限定在 bodyEl 内，多终端并存时不会滚错面板
  requestAnimationFrame(() => {
    const el = bodyEl.value?.querySelector<HTMLElement>(`[data-row="${CSS.escape(selectedKey.value)}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  })
}

/** 执行当前选中行（片段下发 / 目录进入 / 上一级） */
function activateSelected(): void {
  const key = selectedKey.value
  if (!key) return
  if (key.startsWith('s:')) {
    const hit = search.value.find(v => snippetKey(v) === key)
    if (hit) onExecute(hit)
    return
  }
  if (key === 'f:..') {
    up()
    return
  }
  const entry = sortedEntries.value.find(e => fileKey(e) === key)
  if (entry) enter(entry)
}

/**
 * 列表键盘事件（容器聚焦时生效）。
 *
 * @param e 键盘事件
 */
function onListKey(e: KeyboardEvent): void {
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    moveSelection(1)
    return
  }
  if (e.key === 'ArrowUp') {
    e.preventDefault()
    moveSelection(-1)
    return
  }
  if (e.key === 'Enter') {
    e.preventDefault()
    activateSelected()
    return
  }
  if (e.key === 'Escape') {
    e.preventDefault()
    selectedKey.value = ''
  }
}

/* ==================== 路径面包屑 ==================== */

/** 路径分段（根在最前，末段是当前目录） */
const crumbs = computed<Array<{ name: string; path: string }>>(() => {
  const dir = fileDir.value
  const out = [{ name: '/', path: '/' }]
  if (dir === '/') return out
  let acc = ''
  for (const part of dir.split('/').filter(Boolean)) {
    acc += `/${part}`
    out.push({ name: part, path: acc })
  }
  return out
})

/** 是否因过长而折叠（只渲染末 3 段） */
const crumbsTruncated = computed(() => crumbs.value.length > 3)

/** 实际渲染的分段 */
const shownCrumbs = computed(() => (crumbsTruncated.value ? crumbs.value.slice(-3) : crumbs.value))

/**
 * 跳到面包屑上的某一段。
 *
 * @param path 目标目录
 */
function goToCrumb(path: string): void {
  if (path === fileDir.value) return
  fileDir.value = path
  selectedKey.value = ''
  loadFiles()
}

/* ==================== 索引条（Index Book 签名） ==================== */

/** 当前选中行所在分组的键（索引条高亮；未选中 / 上一级行为空） */
const activeGroupKey = computed<string>(() => {
  const k = selectedKey.value
  if (!k) return ''
  if (k.startsWith('s:')) {
    return snippetGroups.value.find(g => g.items.some(v => snippetKey(v) === k))?.key ?? ''
  }
  if (k === 'f:..') return ''
  return fileGroups.value.find(g => g.items.some(e => fileKey(e) === k))?.key ?? ''
})

/**
 * 点索引条上的字：滚到该分组的节首。
 *
 * <p>只滚列表容器内（bodyEl），与键盘移动同一个查询范围，多终端并存时不会滚错。</p>
 *
 * @param key 组键
 */
function scrollToGroup(key: string): void {
  requestAnimationFrame(() => {
    const el = bodyEl.value?.querySelector<HTMLElement>(`[data-group="${CSS.escape(key)}"]`)
    el?.scrollIntoView({ block: 'start' })
  })
}

/* ==================== 卸载清理 ==================== */

/** 收起面板时释放拖宽监听。 */
onBeforeUnmount(() => {
  stopResize?.()
  persistWidth()
})
</script>

<template>
  <aside class="stp" :style="rootStyle" aria-label="文件与片段">
    <!-- 左边缘把手：拖动调宽，键盘左右各 20px -->
    <span
      class="stp-grip"
      role="separator"
      aria-orientation="vertical"
      :aria-valuenow="Math.round(width)"
      :aria-valuemin="MIN_WIDTH"
      :aria-valuemax="MAX_WIDTH"
      tabindex="0"
      title="拖动调整宽度（← → 也可）"
      @pointerdown="startResize"
      @keydown="onGripKey"
    />

    <!-- 紧凑工具区，不再叠加独立标题栏。 -->
    <div class="stp-head">
      <ReButtonGroup :model-value="tab" :options="tabOptions" aria-label="终端工具" density="compact" notify-on-reselect @change="onTab($event as 'files' | 'snippets')" />
      <div class="stp-head__actions">
        <ReButton layout="square" size="mini" icon="RefreshRight" :loading="tab === 'snippets' ? snippetLoading : fileLoading" :tip="tab === 'snippets' ? '刷新片段' : '刷新目录'" @click="tab === 'snippets' ? loadSnippets() : refresh()" />
        <ReButton layout="square" size="mini" icon="Close" tip="收起面板" @click="emit('update:visible', false)" />
      </div>
    </div>

    <!-- 文件：面包屑（可点回上级目录）+ 裸字形按钮 -->
    <div v-if="tab === 'files' && fileEnabled" class="stp-path">
      <ReButton layout="square" size="mini" icon="Top" :disabled="fileDir === '/'" tip="上一级" @click="up" />
      <ReIcon name="FolderOpened" :size="14" class="stp-path__icon" />
      <span class="stp-crumbs" :title="fileDir">
        <button v-if="crumbsTruncated" type="button" class="stp-crumb is-more" title="上一级" @click="up">…</button>
        <template v-for="(c, i) in shownCrumbs" :key="c.path">
          <span v-if="i > 0" class="stp-crumb__sep">/</span>
          <button
            type="button"
            class="stp-crumb"
            :class="{ 'is-now': c.path === fileDir }"
            :disabled="c.path === fileDir"
            :title="c.path"
            @click="goToCrumb(c.path)"
          >{{ c.name }}</button>
        </template>
      </span>
    </div>

    <!-- 文件：本地过滤（只过滤已加载的这一层目录，不发 SFTP 请求） -->
    <div v-if="tab === 'files' && fileEnabled && entries.length" class="stp-find">
      <ReIcon name="Search" :size="15" class="stp-find__sig" aria-hidden="true" />
      <input
        v-model="fileKeyword"
        class="stp-input"
        type="text"
        spellcheck="false"
        placeholder="过滤当前目录"
        aria-label="过滤当前目录的文件"
      />
      <ReButton v-if="fileKeyword" layout="square" size="mini" icon="Close" tip="清空文件筛选" @click="fileKeyword = ''" />
    </div>

    <!-- 搜索只占一层留白，与面板工具区对齐。 -->
    <div v-if="tab === 'snippets'" class="stp-find">
      <ReIcon name="Search" :size="15" class="stp-find__sig" aria-hidden="true" />
      <input
        v-model="keyword"
        class="stp-input"
        type="text"
        spellcheck="false"
        placeholder="搜索片段名 / 正文 / 备注"
        aria-label="搜索片段"
      />
      <ReButton v-if="keyword" layout="square" size="mini" icon="Close" tip="清空片段搜索" @click="keyword = ''" />
    </div>

    <!-- 片段列表（索引簿：按名称首字分节，右缘字母索引条） -->
    <div
      v-if="tab === 'snippets'"
      ref="bodyEl"
      class="stp-body"
      tabindex="0"
      role="listbox"
      aria-label="命令片段列表（↑↓ 选择，Enter 下发）"
      @keydown="onListKey"
    >
      <div v-if="snippetLoading" class="stp-loading">
        <span class="stp-loading__txt">正在读取片段…</span>
        <span class="stp-skel" aria-hidden="true"><i /><i /><i /></span>
      </div>
      <template v-else-if="snippetError">
        <div class="stp-empty"><ReIcon name="Warning" :size="28" /><p class="stp-note is-bad">{{ snippetError }}</p><ReButton icon="RefreshRight" :show-text="true" @click="loadSnippets">重新读取</ReButton></div>
      </template>
      <template v-else-if="!search.length">
        <div class="stp-empty"><ReIcon name="DocumentCopy" :size="28" /><strong>{{ keyword ? '没有匹配的片段' : '暂无命令片段' }}</strong><p class="stp-note">{{ keyword ? '试试片段名称、命令内容或备注。' : '在片段管理中保存常用命令后，可在这里快速下发。' }}</p><ReButton v-if="keyword" icon="Close" :show-text="true" @click="keyword = ''">清除搜索</ReButton></div>
      </template>
      <template v-else>
        <div class="stp-scroll">
          <p class="stp-group-cap"><span>命令片段</span><span>{{ search.length }} 个 · 按名称分组</span></p>
          <template v-for="g in snippetGroups" :key="g.key">
            <div class="stp-group-head" :data-group="g.key">
              <span class="stp-group-head__key">{{ g.key }}</span>
              <span class="stp-group-head__count">{{ g.count }}</span>
            </div>
            <div
              v-for="v in g.items"
              :key="v.id"
              class="stp-row"
              :class="{ 'is-sel': selectedKey === snippetKey(v) }"
              :data-row="snippetKey(v)"
              role="option"
              :aria-selected="selectedKey === snippetKey(v)"
              :title="`${v.name}（双击 / Enter 下发）`"
              tabindex="-1"
              @click="select($event, snippetKey(v))"
              @dblclick="onExecute(v)"
            >
              <span class="stp-row__g" aria-hidden="true"><ReIcon :name="v.lines > 1 ? 'DocumentCopy' : 'Position'" :size="15" /></span>
              <div class="stp-row__main">
                <span class="stp-row__head">
                  <span class="stp-row__name">{{ v.name }}</span>
                  <span v-if="v.empty" class="stp-tag is-bad">空正文</span>
                  <span v-else-if="v.remark" class="stp-tag" :title="v.remark">{{ v.remark }}</span>
                  <span v-if="recentIds.includes(v.id)" class="stp-tag is-recent" title="最近下发过"><ReIcon name="Clock" :size="11" /></span>
                </span>
                <span class="stp-row__sub">{{ v.empty ? '（无正文）' : v.firstLine }}</span>
                <span class="stp-row__meta"><span>{{ v.lines > 1 ? '脚本' : '命令' }}</span>{{ countLabel(v.lines) }} · {{ v.chars }} 字符</span>
              </div>
              <ReButton
                layout="square"
                size="mini"
                icon="Position"
                class="stp-act"
                :disabled="v.empty"
                :tip="v.empty ? '该片段没有正文' : '下发到终端（Enter）'"
                @click.stop="onExecute(v)"
              />
            </div>
          </template>
        </div>
        <nav v-if="snippetGroupKeysList.length" class="stp-index" aria-label="按首字翻页">
          <button
            v-for="k in snippetGroupKeysList"
            :key="k"
            type="button"
            class="stp-index__key"
            :class="{ 'is-on': activeGroupKey === k }"
            :title="`分节 ${k}`"
            @click="scrollToGroup(k)"
          >{{ k }}</button>
        </nav>
      </template>
    </div>

    <!-- 文件列表（索引簿：按类型分节，右缘字母索引条；仅 SSH / Telnet 会话） -->
    <div
      v-else-if="fileEnabled"
      ref="bodyEl"
      class="stp-body"
      tabindex="0"
      role="listbox"
      aria-label="目录列表（↑↓ 选择，Enter 进入）"
      @keydown="onListKey"
    >
      <div v-if="fileLoading" class="stp-loading">
        <span class="stp-loading__txt">正在读取目录…</span>
        <span class="stp-skel" aria-hidden="true"><i /><i /><i /></span>
      </div>
      <template v-else-if="!props.hostId">
        <div class="stp-empty"><ReIcon name="Monitor" :size="28" /><strong>等待主机会话</strong><p class="stp-note">连接主机后可浏览文件。</p></div>
      </template>
      <template v-else-if="fileError">
        <div class="stp-empty"><ReIcon name="Warning" :size="28" /><strong>目录读取失败</strong><p class="stp-note is-bad">{{ fileError }}</p><ReButton icon="RefreshRight" :show-text="true" @click="refresh">重新读取</ReButton></div>
      </template>
      <template v-else-if="!entries.length">
        <div class="stp-empty"><ReIcon name="FolderOpened" :size="28" /><strong>当前目录为空</strong><p class="stp-note">{{ fileDir }}</p><ReButton icon="RefreshRight" :show-text="true" @click="refresh">重新读取</ReButton></div>
      </template>
      <template v-else>
        <div class="stp-scroll">
          <p v-if="!sortedEntries.length && fileKeyword" class="stp-note">没有匹配的文件</p>
          <p v-else class="stp-group-cap"><span>当前目录</span><span>{{ sortedEntries.length }} 项 · 按类型分组</span></p>
          <!-- 上一级：一直可点，比顶部的 ↑ 更符合「在列表里往上走」的直觉 -->
          <div
            v-if="fileDir !== '/'"
            class="stp-row stp-row--file stp-row--up"
            :class="{ 'is-sel': selectedKey === 'f:..' }"
            data-row="f:.."
            role="option"
            :aria-selected="selectedKey === 'f:..'"
            title="回到上一级（双击 / Enter）"
            tabindex="-1"
            @click="select($event, 'f:..')"
            @dblclick="up()"
          >
            <span class="stp-row__type is-dir" aria-hidden="true"><ReIcon name="Top" :size="16" /></span>
            <span class="stp-row__name stp-row__name--file is-dir">上一级</span>
            <span class="stp-row__meta stp-row__meta--right">..</span>
            <ReButton layout="square" size="mini" icon="Top" class="stp-act" tip="回到上一级（Enter）" @click.stop="up()" />
          </div>
          <template v-for="g in fileGroups" :key="g.key">
            <div class="stp-group-head stp-group-head--file" :data-group="g.key">
              <span class="stp-group-head__key">{{ g.label }}</span>
              <span class="stp-group-head__count">{{ g.count }}</span>
            </div>
            <div
              v-for="e in g.items"
              :key="e.path ?? e.name"
              class="stp-row stp-row--file"
              :class="{ 'is-sel': selectedKey === fileKey(e) }"
              :data-row="fileKey(e)"
              role="option"
              :aria-selected="selectedKey === fileKey(e)"
              :title="(e.name ?? '') + ' · ' + (e.directory ? '目录（双击 / Enter 进入）' : formatSize(e.size))"
              tabindex="-1"
              @click="select($event, fileKey(e))"
              @dblclick="enter(e)"
            >
              <span class="stp-file-icon" :class="`is-${g.type ? FILE_TYPE_TONE[g.type] : 'faint'}`" aria-hidden="true"><ReIcon :name="e.directory ? 'FolderOpened' : g.type === 'script' ? 'Position' : 'Document'" :size="16" /></span>
              <span class="stp-row__name stp-row__name--file" :class="{ 'is-dir': e.directory }">{{ e.name }}</span>
              <span class="stp-row__meta stp-row__meta--right">{{ e.directory ? '目录' : formatSize(e.size) }}</span>
              <ReButton
                v-if="e.directory"
                layout="square"
                size="mini"
                icon="ArrowRight"
                class="stp-act"
                tip="进入目录（Enter）"
                @click.stop="enter(e)"
              />
            </div>
          </template>
        </div>
        <nav v-if="fileGroups.length" class="stp-index" aria-label="按类型翻页">
          <button
            v-for="g in fileGroups"
            :key="g.key"
            type="button"
            class="stp-index__key"
            :class="{ 'is-on': activeGroupKey === g.key }"
            :title="`${g.label} · ${g.count}`"
            @click="scrollToGroup(g.key)"
          >{{ g.key }}</button>
        </nav>
      </template>
    </div>
    <div class="stp-foot">
      <span class="stp-host" :title="hostName || '未连接主机'"><ReIcon name="Monitor" :size="13" /><span>{{ hostName || '未连接主机' }}</span></span>
      <span class="stp-foot__hint">{{ tab === 'snippets' ? '双击 / Enter 下发' : '双击 / Enter 进入' }}</span>
    </div>
  </aside>
</template>

<style scoped lang="scss">
.stp {
  position: absolute;
  right: 0;
  top: 0;
  bottom: 0;
  z-index: 25;
  display: flex;
  flex-direction: column;
  min-width: 0;
  max-width: calc(100% - var(--space-6));
  box-sizing: border-box;
  background: var(--bg-container);
  color: var(--text-primary);
  border-left: 1px solid var(--border-default);
  box-shadow: var(--shadow-lg);
  font-family: var(--el-font-family);
  font-size: var(--font-size-small);
  line-height: 1.6;
}

.stp-grip {
  position: absolute;
  left: -3px;
  top: 0;
  bottom: 0;
  width: var(--space-2);
  z-index: 2;
  cursor: col-resize;
  touch-action: none;
  background: transparent;
}
.stp-grip:hover,
.stp-grip:focus-visible {
  outline: none;
  background: var(--brand-100);
}
.stp-grip::after { content: ''; position: absolute; top: 50%; left: 3px; width: 2px; height: var(--space-7); border-radius: var(--el-radius-full); background: var(--border-default); }
.stp-grip:hover::after, .stp-grip:focus-visible::after { background: var(--brand-500); }

.stp-head {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  flex: none;
  min-height: 52px;
  padding-inline: var(--space-2);
  border-bottom: 1px solid var(--border-default);
  background: var(--bg-elevated);
}
.stp-head__actions { display: flex; align-items: center; gap: var(--space-1); margin-left: auto; }
.stp :deep(.rs-btn) { margin: 0; }
.stp-head :deep(.re-button-group) { background: var(--bg-fill); }
.stp-host {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  min-width: 0;
  color: var(--text-secondary);
}
.stp-host > :first-child { flex: none; color: var(--brand-600); }
.stp-host > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.stp-path {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  flex: none;
  min-height: var(--control-height-lg);
  padding-inline: var(--space-3);
  border-bottom: 1px solid var(--border-subtle);
}
.stp-path__icon { flex: none; color: var(--brand-600); }

.stp-crumbs {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: var(--space-1);
  overflow: hidden;
  white-space: nowrap;
  font-family: var(--font-family-mono);
  font-size: var(--font-size-caption);
}
.stp-crumb {
  padding: var(--space-1);
  border: 0;
  border-radius: var(--radius-sm);
  background: none;
  color: var(--text-secondary);
  font: inherit;
  cursor: pointer;
  max-width: 110px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.stp-crumb:hover:not(:disabled) { color: var(--brand-600); background: var(--brand-50); }
.stp-crumb.is-now { color: var(--text-primary); cursor: default; }
.stp-crumb.is-more, .stp-crumb__sep { color: var(--text-tertiary); }

.stp-find {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex: none;
  min-height: var(--control-height-md);
  margin: var(--space-3) var(--space-3) 0;
  padding-inline: var(--space-2);
  background: var(--bg-elevated);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md);
}
.stp-find:focus-within { border-color: var(--brand-300); box-shadow: var(--focus-ring); background: var(--bg-container); }
.stp-find__sig { color: var(--text-tertiary); flex: none; }
.stp-input {
  flex: 1;
  min-width: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text-primary);
  font: inherit;
  outline: none;
}
.stp-input::placeholder { color: var(--text-tertiary); }

.stp-body {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
  outline: none;
}
.stp-body:focus-visible { box-shadow: var(--focus-ring); }
.stp-scroll {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: var(--scroll-thumb) transparent;
  padding: 0 var(--space-2) var(--space-3);
}

.stp-index {
  flex: none;
  width: var(--space-6);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-1);
  padding-block: var(--space-3);
  overflow-y: auto;
  border-left: 1px solid var(--border-subtle);
  background: var(--bg-elevated);
}
.stp-index__key {
  flex: none;
  width: var(--space-5);
  height: var(--space-5);
  display: grid;
  place-items: center;
  border: 0;
  border-radius: var(--radius-sm);
  background: none;
  color: var(--text-tertiary);
  font: inherit;
  font-size: var(--font-size-caption);
  line-height: 1;
  cursor: pointer;
  transition: color var(--duration-fast) var(--ease-out), background var(--duration-fast) var(--ease-out);
}
.stp-index__key:hover { color: var(--text-primary); background: var(--bg-hover); }
.stp-index__key.is-on { color: var(--brand-600); background: var(--brand-100); }
.stp-index__key:focus-visible { outline: none; box-shadow: var(--focus-ring); }

.stp-group-cap {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-2);
  margin: 0;
  padding: var(--space-3) var(--space-1) var(--space-2);
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
}

.stp-loading {
  flex: 1;
  padding: var(--space-4);
}
.stp-loading__txt { color: var(--text-tertiary); font-size: var(--font-size-small); }
.stp-skel {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  margin-top: var(--space-4);
}
.stp-skel i {
  height: 48px;
  border-radius: var(--radius-md);
  background: var(--bg-fill);
  border: 1px solid var(--border-subtle);
}
.stp-skel i:last-child { width: 72%; }

.stp-note {
  margin: 0;
  padding: var(--space-3) var(--space-1);
  font-size: var(--font-size-small);
  color: var(--text-tertiary);
  overflow-wrap: anywhere;
}
.stp-note.is-bad { color: var(--status-error-text); }
.stp-empty { display: flex; flex: 1; flex-direction: column; align-items: center; justify-content: center; gap: var(--space-3); min-width: 0; padding: var(--space-6) var(--space-4); text-align: center; color: var(--text-tertiary); }
.stp-empty > :first-child { color: var(--brand-400); }
.stp-empty strong { color: var(--text-primary); font-size: var(--font-size-body); font-weight: 500; }
.stp-empty .stp-note { padding: 0; line-height: 1.9; }

.stp-group-head {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-1);
  font-size: var(--font-size-caption);
  color: var(--text-secondary);
}
.stp-group-head::after { content: ''; flex: 1; height: 1px; background: var(--border-subtle); }
.stp-group-head__key { font-weight: 600; }
.stp-group-head__count {
  color: var(--text-tertiary);
  font-variant-numeric: tabular-nums;
}

.stp-row {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  margin-bottom: var(--space-1);
  padding: var(--space-3) var(--space-2);
  border: 1px solid transparent;
  border-radius: var(--radius-md);
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-out), border-color var(--duration-fast) var(--ease-out);
}
.stp-row:hover { background: var(--bg-hover); }
.stp-row:focus { outline: none; }
.stp-row.is-sel {
  background: var(--brand-50);
  border-color: var(--brand-300);
  box-shadow: var(--shadow-sm);
}
.stp-row__g {
  display: grid;
  place-items: center;
  flex: none;
  width: var(--control-height-sm);
  height: var(--control-height-sm);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  color: var(--text-secondary);
}
.stp-row.is-sel .stp-row__g { background: var(--bg-container); border-color: var(--brand-100); color: var(--brand-600); }
.stp-row__main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.stp-row__head { display: flex; align-items: center; gap: var(--space-1); min-width: 0; }
.stp-row__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-primary);
  font-size: var(--font-size-small);
  font-weight: 500;
}
.stp-row__sub {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin-top: var(--space-1);
  font-family: var(--font-family-mono);
  font-size: var(--font-size-caption);
  color: var(--text-secondary);
}
.stp-row__meta {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin-top: var(--space-2);
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
  font-variant-numeric: tabular-nums;
}
.stp-row__meta > span { padding-inline: var(--space-1); border-radius: var(--radius-sm); background: var(--bg-fill); color: var(--text-secondary); }

.stp-tag {
  display: inline-flex;
  align-items: center;
  flex: none;
  max-width: 72px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 0 var(--space-1);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-sm);
  font-size: var(--font-size-caption);
  line-height: 1.5;
  color: var(--text-tertiary);
}
.stp-tag.is-bad { color: var(--status-error-text); border-color: var(--status-error-border); background: var(--status-error-bg); }
.stp-tag.is-recent { color: var(--brand-600); border-color: var(--brand-100); }

.stp-row--up .stp-row__name, .stp-row--up .stp-row__type { color: var(--text-secondary); }

.stp-act {
  flex: none;
  align-self: center;
}

.stp-row--file { align-items: center; min-height: var(--control-height-lg); padding-block: var(--space-2); }
.stp-row__type { display: inline-flex; flex: none; width: var(--space-5); color: var(--text-tertiary); }
.stp-row__type.is-dir { color: var(--brand-600); }
.stp-row__name--file { flex: 1; min-width: 0; }
.stp-row__meta--right { margin-top: 0; flex: none; }
.stp-file-icon {
  display: grid;
  place-items: center;
  flex: none;
  width: var(--control-height-sm);
  height: var(--control-height-sm);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  color: var(--text-tertiary);
}
.stp-file-icon.is-accent { color: var(--brand-600); background: var(--brand-50); border-color: var(--brand-100); }
.stp-file-icon.is-green { color: var(--sev-p3-text); background: var(--sev-p3-bg); border-color: var(--sev-p3-border); }
.stp-file-icon.is-slate { color: var(--text-secondary); }
.stp-file-icon.is-amber { color: var(--sev-p2-text); background: var(--sev-p2-bg); border-color: var(--sev-p2-border); }

.stp-foot { display: flex; flex: none; align-items: center; gap: var(--space-2); min-height: var(--control-height-md); padding-inline: var(--space-3); border-top: 1px solid var(--border-default); background: var(--bg-elevated); font-size: var(--font-size-caption); }
.stp-foot__hint { margin-left: auto; flex: none; color: var(--text-tertiary); }

@media (prefers-reduced-motion: reduce) {
  .stp-row, .stp-index__key { transition: none; }
}
</style>
