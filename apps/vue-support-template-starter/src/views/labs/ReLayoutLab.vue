<script setup lang="ts">
/**
 * ReLayout 工作区实验室（对应 Winc / VS Code 版式）。
 *
 * <p>把「资源管理器 + 可折叠大纲面板 + 页签 + 编辑区 + 状态栏」拼成一块真实工作区，
 * 用于目视核对 ReLayout 的分栏、页签、折叠面板与 ReTree 的 compact 树样式。
 * 数据全部是本地演示数据，不触达任何接口。</p>
 */
import { computed, h, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import ReLayout from '@repo/ui/re-layout'
import ReLayoutStrokeIcon from '@repo/ui/re-layout-stroke-icon'
import ReLayoutSwitcher from '@repo/ui/re-layout-switcher'
import ReLayoutTabs from '@repo/ui/re-layout-tabs'
import ReLayoutStatusBar from '@repo/ui/re-layout-status-bar'
import ReLayoutSearch from '@repo/ui/re-layout-search'
import ReLayoutMapCode from '@repo/ui/re-layout-map-code'
import ReQuickPick from '@repo/ui/re-quick-pick'
import ReTree from '@repo/ui/re-tree'
import ReLayoutTree from '@repo/ui/re-layout-tree'
import type { ReLayoutTreeNode } from '@repo/ui/re-layout-tree'
import ReInput from '@repo/ui/re-input'
import ReInputNumber from '@repo/ui/re-input-number'
import ReIcon from '@repo/ui/re-icon'
import ReButton from '@repo/ui/re-button'
import ReSwitch from '@repo/ui/re-switch'
import ReDialog from '@repo/ui/re-dialog'
import ReFileIcon from '@repo/ui/re-file-icon'
import ReContextMenu from '@repo/ui/re-context-menu'
import type { ReContextMenuItem } from '@repo/ui/re-context-menu'
import type { ReLayoutTab } from '@repo/ui/re-layout'
import type { ReTreeItem } from '@repo/ui/re-tree'

import hljs from 'highlight.js/lib/core'
import java from 'highlight.js/lib/languages/java'
import xml from 'highlight.js/lib/languages/xml'
import javascript from 'highlight.js/lib/languages/javascript'
import typescript from 'highlight.js/lib/languages/typescript'
import json from 'highlight.js/lib/languages/json'
import css from 'highlight.js/lib/languages/css'
import bash from 'highlight.js/lib/languages/bash'
import sql from 'highlight.js/lib/languages/sql'
import yaml from 'highlight.js/lib/languages/yaml'

hljs.registerLanguage('java', java)
hljs.registerLanguage('xml', xml)
hljs.registerLanguage('javascript', javascript)
hljs.registerLanguage('typescript', typescript)
hljs.registerLanguage('json', json)
hljs.registerLanguage('css', css)
hljs.registerLanguage('bash', bash)
hljs.registerLanguage('sql', sql)
hljs.registerLanguage('yaml', yaml)

/** 真高亮提供者：highlight.js 逐行分段（按语言分发）；组件只消费结果 */
const labHighlighter = {
  tokenizeLines(texts: string[]) {
    return texts.map((text) => [[text || ' ', 'text'] as [string, 'text']])
  },
  async tokenizeLinesAsync(texts: string[], language?: string) {
    const lang = (language || 'java').toLowerCase()
    const name = lang === 'ts' ? 'typescript' : lang === 'js' ? 'javascript' : lang === 'yml' ? 'yaml' : lang === 'sh' ? 'bash' : lang
    const source = texts.join('\n')
    if (!hljs.getLanguage(name)) return texts.map((text) => [[text || ' ', 'text'] as [string, 'text']])
    const html = hljs.highlight(source, { language: name, ignoreIllegals: true }).value
    const root = document.createElement('div')
    root.innerHTML = html
    const kindOf = (node: Element | null): 'keyword' | 'function' | 'builtin' | 'string' | 'number' | 'comment' | 'decorator' | 'property' | 'text' => {
      let el: Element | null = node
      while (el) {
        const c = el.className
        if (c.includes('hljs-keyword') || c.includes('hljs-meta')) return 'keyword'
        if (c.includes('hljs-comment') || c.includes('hljs-quote')) return 'comment'
        if (c.includes('hljs-string') || c.includes('hljs-regexp')) return 'string'
        if (c.includes('hljs-number')) return 'number'
        if (c.includes('hljs-title') || c.includes('hljs-name')) return 'function'
        if (c.includes('hljs-built_in') || c.includes('hljs-literal')) return 'builtin'
        if (c.includes('hljs-attr') || c.includes('hljs-attribute')) return 'property'
        if (c.includes('hljs-tag')) return 'decorator'
        el = el.parentElement
      }
      return 'text'
    }
    const walk = (node: Node, out: [string, 'keyword' | 'function' | 'builtin' | 'string' | 'number' | 'comment' | 'decorator' | 'property' | 'text'][], current: Element | null) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const t = node.textContent ?? ''
        if (!t) return
        const kind = kindOf(current)
        const last = out[out.length - 1]
        if (last && last[1] === kind) last[0] += t
        else out.push([t, kind])
        return
      }
      if (node instanceof Element) {
        node.childNodes.forEach((child) => walk(child, out, node))
      }
    }
    const flat: [string, 'keyword' | 'function' | 'builtin' | 'string' | 'number' | 'comment' | 'decorator' | 'property' | 'text'][] = []
    root.childNodes.forEach((child) => walk(child, flat, null))
    const joined = flat.map(([t]) => t).join('')
    if (joined !== source) return texts.map((text) => [[text || ' ', 'text'] as [string, 'text']])
    const perLine: [string, 'keyword' | 'function' | 'builtin' | 'string' | 'number' | 'comment' | 'decorator' | 'property' | 'text'][][] = texts.map(() => [])
    let lineIdx = 0
    for (const [text, kind] of flat) {
      const parts = text.split('\n')
      parts.forEach((part, pi) => {
        if (pi > 0) lineIdx += 1
        if (!part) return
        const row = perLine[lineIdx]!
        const last = row[row.length - 1]
        if (last && last[1] === kind) last[0] += part
        else row.push([part, kind])
      })
    }
    return perLine.map((row, i) => (row.length ? row : [[texts[i] || ' ', 'text'] as [string, 'text']]))
  },
}

/* ---------- 页签 ---------- */

const tabs = ref<ReLayoutTab[]>([
  { id: 'pom', label: '.flattened-pom.xml', icon: 'xml', closable: true, path: 'spring-support-parent-starter/spring-support-datapool-starter/.flattened-pom.xml' },
  { id: 'java', label: 'DebeziumPolledDirectory.java', icon: 'java', closable: true, path: 'spring-support-parent-starter/spring-support-datapool-starter/src/main/java/com/chua/debezium/support/directory/DebeziumPolledDirectory.java', preview: true },
  { id: 'arch', label: '架构图.md', icon: 'md', path: 'docs/架构图.md' },
  { id: 'readme', label: 'README.md', icon: 'md', dirty: true, closable: true, path: 'README.md' },
  { id: 'java-copy', label: 'DebeziumPolledDirectory.java', icon: 'java', closable: true, path: 'backup/DebeziumPolledDirectory.java' },
])
const activeTab = ref('pom')

/** 当前侧栏视图（切换胶囊用；本实验室只有资源管理器有内容） */
const sidebarView = ref('files')

function closeMany(ids: string[]): void {
  const closing = new Set(ids)
  const index = tabs.value.findIndex((tab) => tab.id === activeTab.value)
  tabs.value = tabs.value.filter((tab) => !closing.has(tab.id))
  if (closing.has(activeTab.value)) activeTab.value = tabs.value[Math.max(0, index - 1)]?.id ?? tabs.value[0]?.id ?? ''
}

const tabNotice = ref('')
let tabNoticeTimer: ReturnType<typeof setTimeout> | null = null

function showTabNotice(text: string): void {
  tabNotice.value = text
  if (tabNoticeTimer) clearTimeout(tabNoticeTimer)
  tabNoticeTimer = setTimeout(() => { tabNotice.value = '' }, 4000)
}

function onMenuCommandNotice(payload: { command: string; tabId: string }): void {
  const tab = tabs.value.find((item) => item.id === payload.tabId)
  const label = tab?.label ?? payload.tabId
  const names: Record<string, string> = {
    'close-others': '关闭其他标签页',
    'close-left': '关闭左侧标签页',
    'close-right': '关闭右侧标签页',
    'close-saved': '关闭已保存的标签页',
    'close-all': '关闭所有标签页',
    close: '关闭',
  }
  if (names[payload.command]) showTabNotice(`${names[payload.command]}：${label}`)
}

/** 右侧分屏副窗格：拆分命令真实打开，内容跟随页签文档存储 */
const splitTabId = ref('')
const splitTabLabel = ref('')
const splitOrientation = ref<'row' | 'column'>('row')
/** 主窗格占比（拖动分隔条或双击交换时改变） */
const splitRatio = ref(0.5)
const splitDragging = ref(false)

const splitPanesSwapped = ref(false)

function onSplitPointerDown(event: PointerEvent): void {
  event.preventDefault()
  splitDragging.value = true
  const move = (e: PointerEvent) => {
    const host = document.querySelector<HTMLElement>('.rl-lab__editors')
    if (!host) return
    const rect = host.getBoundingClientRect()
    const vertical = splitOrientation.value === 'column'
    const total = vertical ? rect.height : rect.width
    const offset = vertical ? e.clientY - rect.top : e.clientX - rect.left
    if (total <= 0) return
    splitRatio.value = Math.min(0.85, Math.max(0.15, offset / total))
  }
  const up = () => {
    splitDragging.value = false
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}

/** 双击分隔条：交换主副窗格内容 */
function onSplitSwap(): void {
  if (!splitTabId.value) return
  const primary = activeTab.value
  const secondary = splitTabId.value
  activeTab.value = secondary
  splitTabId.value = primary
  splitTabLabel.value = tabs.value.find((tab) => tab.id === primary)?.label ?? ''
  splitPanesSwapped.value = !splitPanesSwapped.value
  showTabNotice(`已交换主副窗格：${secondary} ↔ ${primary}`)
}

const splitLines = computed<string[]>(() => {
  if (!splitTabId.value) return []
  seedDoc(splitTabId.value, splitTabId.value.startsWith('file:') ? splitTabId.value.slice(5) : undefined)
  return docStore.value[splitTabId.value] ?? []
})

/** 副窗格语言按其自身页签推断，不复用主窗格手动覆盖；移到新窗格后页签已摘走，用保存的标题推断 */
const splitLanguage = computed(() => {
  const label = splitTabLabel.value || tabs.value.find((tab) => tab.id === splitTabId.value)?.label || ''
  if (label.endsWith('.xml')) return 'xml'
  if (label.endsWith('.md')) return 'markdown'
  return 'java'
})

function closeSplit(): void {
  splitTabId.value = ''
  splitTabLabel.value = ''
}

function onTabCommand(payload: { command: string; tabId: string }): void {
  const tab = tabs.value.find((item) => item.id === payload.tabId)
  if (!tab) return
  // 只读/非安全上下文（http 非 localhost、无剪贴板权限、无头环境）里 navigator.clipboard 会 reject，
  // 这类情况必须用 execCommand 兜底，否则「复制路径」在演示环境一律提示复制失败。
  const fallbackCopy = (text: string): boolean => {
    try {
      const area = document.createElement('textarea')
      area.value = text
      area.setAttribute('readonly', '')
      area.style.position = 'fixed'
      area.style.top = '-1000px'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(area)
      return ok
    } catch {
      return false
    }
  }
  const copyText = async (text: string) => {
    let ok = false
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text)
        ok = true
      }
    } catch {
      ok = false
    }
    if (!ok) ok = fallbackCopy(text)
    showTabNotice(ok ? `已复制：${text}` : `复制失败：${text}`)
  }
  switch (payload.command) {
    case 'copy-path':
      void copyText(tab.path ?? tab.label)
      break
    case 'copy-relative-path':
      void copyText(tab.path ?? tab.label)
      break
    case 'toggle-readonly':
      showTabNotice(`${tab.label}：只读切换（实验室演示态）`)
      break
    case 'reveal-tree': {
      const base = tab.label
      const path = tab.path ?? base
      const found = (function find(nodes: ReLayoutTreeNode[]): ReLayoutTreeNode | null {
        for (const n of nodes) {
          if (n.label === base) return n
          const r = n.children ? find(n.children) : null
          if (r) return r
        }
        return null
      })(fileTree.value)
      // 定位命令无论找不找得到都要把侧栏切回文件视图——否则用户在搜索/源代码管理视图里点它毫无反馈
      sidebarView.value = 'files'
      if (found) {
        activeFileId.value = found.id
        showTabNotice(`已在文件树定位：${found.label}`)
      } else {
        const tail = path.split('/').filter(Boolean).pop() ?? base
        showTabNotice(`文件树中未找到：${tail}（已切回文件视图）`)
      }
      break
    }
    case 'reveal-explorer':
      showTabNotice(`资源管理器定位（演示）：${tab.path ?? tab.label}`)
      break
    case 'split-right':
    case 'split-down':
    case 'move-right':
    case 'move-down': {
      splitTabId.value = tab.id
      splitTabLabel.value = tab.label
      splitOrientation.value = payload.command.includes('down') ? 'column' : 'row'
      if (payload.command.startsWith('move')) {
        // 移到新窗格：从主窗格摘下该页签，只留在副窗格
        const idx = tabs.value.findIndex((item) => item.id === tab.id)
        tabs.value = tabs.value.filter((item) => item.id !== tab.id)
        if (activeTab.value === tab.id) activeTab.value = tabs.value[idx]?.id ?? tabs.value[idx - 1]?.id ?? ''
      }
      showTabNotice(`已${payload.command.startsWith('move') ? '移到' : '拆分到'}${splitOrientation.value === 'row' ? '右侧' : '下方'}窗格：${tab.label}`)
      break
    }
    default:
      showTabNotice(`[ReLayoutTabs] ${payload.command} ${payload.tabId}`)
  }
}

function closeTab(id: string): void {
  const index = tabs.value.findIndex((tab) => tab.id === id)
  if (index < 0) return
  tabs.value = tabs.value.filter((tab) => tab.id !== id)
  if (activeTab.value === id) activeTab.value = tabs.value[Math.max(0, index - 1)]?.id ?? ''
}

/* ---------- 文件树 ---------- */

const fileTree = ref<ReLayoutTreeNode[]>([
  {
    id: 'root',
    label: 'utils-support-parent-starter',
    kind: 'root',
    children: [
      { id: 'datalake', label: 'utils-support-datalake-parent', kind: 'folder', children: [] },
      {
        id: 'debezium',
        label: 'utils-support-debezium-starter',
        kind: 'folder',
        children: [
          { id: 'settings', label: '.settings', kind: 'folder', children: [] },
          {
            id: 'src',
            label: 'src',
            kind: 'folder',
            children: [
              { id: 'main', label: 'main', kind: 'folder', children: [] },
              {
                id: 'java',
                label: 'java',
                kind: 'folder',
                children: [
                  {
                    id: 'pkg',
                    label: 'com / chua',
                    kind: 'folder',
                    children: [
                      {
                        id: 'cfg',
                        label: 'datasource / support / config / debezium',
                        kind: 'folder',
                        children: [
                          { id: 'cfg1', label: 'DebeziumConnectorConfig.java', kind: 'java', status: 'M' },
                          { id: 'cfg2', label: 'DebeziumEnvironmentSetup.java', kind: 'java', status: 'M' },
                        ],
                      },
                      {
                        id: 'dir',
                        label: 'debezium / support',
                        kind: 'folder',
                        children: [
                          { id: 'dir1', label: 'DebeziumPolledDirectory.java', kind: 'java' },
                          { id: 'dir2', label: 'DebeziumEnvironment.java', kind: 'java' },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          { id: 'pom', label: 'pom.xml', kind: 'xml' },
          { id: 'rd', label: 'README.md', kind: 'md' },
        ],
      },
      { id: 'duck', label: 'utils-support-duckdb-starter', kind: 'folder', children: [] },
      { id: 'es', label: 'utils-support-elasticsearch-starter', kind: 'folder', children: [] },
      { id: 'h2', label: 'utils-support-h2-starter', kind: 'folder', children: [] },
      { id: 'hbase', label: 'utils-support-hbase-starter', kind: 'folder', children: [] },
    ],
  },
])

/* ---------- 大纲（折叠面板内的结构树） ---------- */

const outlineTree: ReTreeItem[] = [
  {
    id: 'class',
    label: 'DebeziumPolledDirectory',
    kind: 'class',
    children: [
      { id: 'm0', label: 'DebeziumPolledDirectory', kind: 'method' },
      { id: 'm1', label: 'addListener', kind: 'method' },
      { id: 'm2', label: 'start', kind: 'method' },
      { id: 'm3', label: 'dispatch', kind: 'method' },
      { id: 'm4', label: 'extractTable', kind: 'method' },
      { id: 'm5', label: 'extractOp', kind: 'method' },
      { id: 'm6', label: 'upgrade', kind: 'method' },
      { id: 'm7', label: 'isDelegatedOperatingSystem', kind: 'method' },
      { id: 'm8', label: 'close', kind: 'method' },
      { id: 'h1', label: '## 使用说明', kind: 'heading' },
    ],
  },
]

const outlineRef = ref<InstanceType<typeof ReTree> | null>(null)

/* ---------- 正式演示：每个文件节点对应一份右侧内容（写死在页内） ---------- */

const docContents: Record<string, string[]> = {
  cfg1: [
    '<project xmlns="http://maven.apache.org/POM/4.0.0">',
    '  <modelVersion>4.0.0</modelVersion>',
    '  <groupId>com.chua</groupId>',
    '  <artifactId>utils-support-debezium-starter</artifactId>',
    '  <version>4.0.0.51</version>',
    '',
    '  <properties>',
    '    <debezium.version>2.7.0.Final</debezium.version>',
    '    <jdk.version>21</jdk.version>',
    '  </properties>',
    '',
    '  <dependencies>',
    '    <dependency>',
    '      <groupId>io.debezium</groupId>',
    '      <artifactId>debezium-api</artifactId>',
    '    </dependency>',
    '  </dependencies>',
    '</project>',
  ],
  cfg2: [
    'package com.chua.datasource.support.config.debezium;',
    '',
    'import java.util.Properties;',
    '',
    '/**',
    ' * Debezium 环境装配：把连接串、表清单与轮询间隔收成一份配置。',
    ' */',
    'public final class DebeziumEnvironmentSetup {',
    '',
    '    private DebeziumEnvironmentSetup() {',
    '    }',
    '',
    '    public static Properties create(String jdbcUrl, String tables) {',
    '        Properties props = new Properties();',
    '        props.setProperty("connector.class", "io.debezium.embedded.EmbeddedEngine");',
    '        props.setProperty("database.hostname", jdbcUrl);',
    '        props.setProperty("poll.interval.ms", "1000");',
    '        return props;',
    '    }',
    '}',
  ],
  dir2: [
    'package com.chua.debezium.support.directory;',
    '',
    'import com.chua.common.support.lang.directory.environment.DirectoryPollerEnvironment;',
    '',
    '/**',
    ' * 目录轮询环境：封装轮询线程池与监听路径解析。',
    ' */',
    'public class DebeziumEnvironment implements DirectoryPollerEnvironment {',
    '',
    '    private final String listenPath;',
    '',
    '    public DebeziumEnvironment(String listenPath) {',
    '        this.listenPath = listenPath;',
    '    }',
    '',
    '    @Override',
    '    public String listenPath() {',
    '        return listenPath;',
    '    }',
    '}',
  ],
  pom: [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<project xmlns="http://maven.apache.org/POM/4.0.0">',
    '  <modelVersion>4.0.0</modelVersion>',
    '  <groupId>com.chua</groupId>',
    '  <artifactId>utils-support-parent-starter</artifactId>',
    '  <packaging>pom</packaging>',
    '  <modules>',
    '    <module>utils-support-debezium-starter</module>',
    '    <module>utils-support-datalake-parent</module>',
    '  </modules>',
    '</project>',
  ],
  rd: [
    '# utils-support-parent-starter',
    '',
    '共享基础能力父工程。',
    '',
    '## 模块',
    '',
    '- `utils-support-common-starter`：通用契约与 SPI',
    '- `utils-support-datasource-starter`：数据源引擎',
    '- `utils-support-debezium-starter`：CDC 目录轮询',
    '',
    '## 约定',
    '',
    '每个 starter 是一套完整业务，宿主引入即获得全部能力。',
  ],
  arch: [
    '# 架构图',
    '',
    '## 菜单分组',
    '',
    '| 分组 | 说明 |',
    '|---|---|',
    '| 数据中心 | 数据源、备份中心 |',
    '| 系统 | 账号、菜单、参数 |',
    '',
    '## 数据流',
    '',
    '前端经 Vite 代理直连后端，真实接口优先环路。',
  ],
  dir1: [
    'package com.chua.debezium.support.directory;',
    '',
    'import com.chua.common.support.lang.directory.PolledDirectory;',
    '',
    '/**',
    ' * Debezium CDC 目录轮询实现，基于 Debezium Engine。',
    ' */',
    'public class DebeziumPolledDirectory implements PolledDirectory {',
    '',
    '    private final String listenPath;',
    '',
    '    @Override',
    '    public void start() {',
    '        // 轮询中（演示内容）',
    '    }',
    '}',
  ],
}

/** 文档存储：key = 页签 id，值 = 该页签行数组；切换页签时先存当前再载目标 */
const docStore = ref<Record<string, string[]>>({})

/** 初始页签 id → 文件内容 key（写死演示数据与页签一一对应） */
const TAB_FILE_MAP: Record<string, string> = {
  pom: 'pom',
  java: 'dir1',
  arch: 'arch',
  readme: 'rd',
  'java-copy': 'dir1',
}

/** 当前编辑区行：直接读写 docStore[activeTab]，搜索替换仍走同一份数据 */
const editorLines = computed<string[]>({
  get: () => docStore.value[activeTab.value] ?? [],
  set: (next: string[]) => {
    docStore.value = { ...docStore.value, [activeTab.value]: next }
  },
})

/** 编辑区语言：默认随当前页签切换（xml/md/java），状态栏手动选语言后以手动为准直至切页签 */
const manualLanguage = ref('')
const editorLanguage = computed(() => {
  if (manualLanguage.value) return manualLanguage.value
  const label = tabs.value.find((tab) => tab.id === activeTab.value)?.label ?? ''
  if (label.endsWith('.xml')) return 'xml'
  if (label.endsWith('.md')) return 'markdown'
  return 'java'
})

watch(activeTab, () => {
  manualLanguage.value = ''
})

function seedDoc(tabId: string, fileNodeId?: string): void {
  if (docStore.value[tabId]?.length) return
  const key = fileNodeId ?? TAB_FILE_MAP[tabId]
  const lines = key ? docContents[key] : undefined
  docStore.value = { ...docStore.value, [tabId]: lines ? [...lines] : [...codeLines.value] }
}

/** 切页签时光标回到文件首行附近，避免长文件行号残留在短文件上 */
watch(activeTab, () => {
  activeLine.value = 1
  activeColumn.value = 1
})

/* ---------- 文件树选中 → 打开页签 ---------- */

/** 当前选中的文件节点 */
const activeFileId = ref('dir1')

function onFileSelect(node: ReLayoutTreeNode): void {
  if (node.kind === 'folder' || node.kind === 'root') return
  const id = `file:${node.id}`
  if (!tabs.value.some((tab) => tab.id === id)) {
    tabs.value = [...tabs.value, { id, label: node.label, icon: node.label.endsWith('.java') ? 'java' : node.label.endsWith('.xml') ? 'xml' : 'md', closable: true, path: node.label }]
  }
  seedDoc(id, node.id)
  activeTab.value = id
  activeFileId.value = node.id
}

/* ---------- 会话内搜索过滤 ---------- */

const fileKeyword = ref('')

/* ---------- 全局搜索（演示结果，本地按 codeLines 命中计算） ---------- */

const searchQuery = ref('Debezium')
const searchReplace = ref('')
const searchCase = ref(false)
const searchWholeWord = ref(false)
const searchRegex = ref(false)
const searchInclude = ref('')
const searchExclude = ref('')
const searchShowFilters = ref(false)
const searchApplyMask = ref(true)
const searchOpenOnly = ref(false)
const searchIncludeIgnored = ref(false)
const searchHistory = ref<string[]>([])
const SEARCH_HISTORY_KEY = 'lab.re-layout.search-history.v1'
try {
  const rawHistory = localStorage.getItem(SEARCH_HISTORY_KEY)
  if (rawHistory) {
    const parsed = JSON.parse(rawHistory) as unknown
    if (Array.isArray(parsed)) searchHistory.value = parsed.filter((item): item is string => typeof item === 'string').slice(0, 8)
  }
} catch {
  /* 隐私模式：只影响本次会话 */
}

function saveSearchHistory(): void {
  try {
    localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(searchHistory.value))
  } catch {
    /* 隐私模式：只影响本次会话 */
  }
}

watch(searchHistory, saveSearchHistory, { deep: true })
const searchViewMode = ref<'tree' | 'list'>('tree')
const dismissedMatches = ref<Set<string>>(new Set())
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function buildSearchPattern(query: string): RegExp | null {
  const q = query.trim()
  if (!q) return null
  const source = searchRegex.value ? q : escapeRegExp(q)
  const word = searchWholeWord.value && !searchRegex.value ? `\\b(?:${source})\\b` : source
  try {
    return new RegExp(word, searchCase.value ? 'g' : 'gi')
  } catch {
    return null
  }
}

function maskMatches(fileLabel: string, filePath: string, include: string, exclude: string): boolean {
  // 掩码按 VS Code 习惯写（**/*.java、**/target/**）：`**/` 视为「任意层级（可为零层）」，
  // 单个 `*` 不跨目录段；同时对「裸文件名」与「相对路径」两种候选匹配，
  // 这样 **/*.java 既能命中 DebeziumPolledDirectory.java，也能命中 dir/x/java。
  const toRegExp = (mask: string): RegExp | null => {
    const raw = mask.trim()
    if (!raw) return null
    // 必须单遍扫描：先替换 `**/` 再全局替换 `*` / `?` 会把插入的 `(?:.*/)?` 再改坏
    // （真实事故：**/*.java 被二次替换成 `([^/]:.[^/]*/)[^/][^/]*\.java`，恒不命中）
    let out = ''
    for (let i = 0; i < raw.length; i += 1) {
      const ch = raw[i]!
      if (ch === '*') {
        if (raw[i + 1] === '*') {
          if (raw[i + 2] === '/') {
            out += '(?:.*/)?'
            i += 2
          } else {
            out += '.*'
            i += 1
          }
        } else {
          out += '[^/]*'
        }
      } else if (ch === '?') {
        out += '[^/]'
      } else if ('.+^${}()|[]\\'.includes(ch)) {
        out += `\\${ch}`
      } else {
        out += ch
      }
    }
    return new RegExp(`^${out}$`)
  }
  const inc = toRegExp(include)
  const exc = toRegExp(exclude)
  const hit = (pattern: RegExp): boolean => pattern.test(fileLabel) || pattern.test(filePath)
  if (inc && !hit(inc)) return false
  if (exc && hit(exc)) return false
  return true
}

const searchFiles = computed(() => {
  const pattern = buildSearchPattern(searchQuery.value)
  if (!pattern) return []
  const out: { id: string; label: string; icon: string; matches: { line: number; text: string; start: number; length: number }[] }[] = []
  for (const tab of tabs.value) {
    if (searchApplyMask.value && !maskMatches(tab.label, tab.path ?? tab.label, searchInclude.value, searchExclude.value)) continue
    if (searchOpenOnly.value && tab.id !== activeTab.value) continue
    const lines = docStore.value[tab.id] ?? []
    const matches: { line: number; text: string; start: number; length: number }[] = []
    lines.forEach((text, index) => {
      pattern.lastIndex = 0
      let hit: RegExpExecArray | null
      while ((hit = pattern.exec(text)) !== null) {
        matches.push({ line: index + 1, text, start: hit.index, length: hit[0].length })
        if (hit[0].length === 0) pattern.lastIndex += 1
      }
    })
    const visible = matches.filter((m) => !dismissedMatches.value.has(`${tab.id}:${m.line}:${m.start}:${m.text}`))
    if (visible.length) out.push({ id: tab.id, label: tab.label, icon: tab.icon ?? 'file', matches: visible })
  }
  out.sort((a, b) => (a.id === activeTab.value ? -1 : b.id === activeTab.value ? 1 : 0))
  return out
})

function markDirty(tabIds: string[]): void {
  if (!tabIds.length) return
  const set = new Set(tabIds)
  tabs.value = tabs.value.map((tab) => (set.has(tab.id) ? { ...tab, dirty: true } : tab))
}

/* ---------- 源代码管理视图：更改 = 本会话里被改脏的页签（真实状态，不是另造一份数据） ---------- */
const scmMessage = ref('')

const scmChanges = computed(() =>
  tabs.value
    .filter((tab) => tab.dirty)
    .map((tab) => ({ id: tab.id, label: tab.label, path: tab.path ?? tab.label })),
)

function openScmChange(id: string): void {
  if (!tabs.value.some((tab) => tab.id === id)) return
  activeTab.value = id
}

function commitScm(): void {
  if (!scmChanges.value.length) {
    showTabNotice('没有需要提交的更改')
    return
  }
  const message = scmMessage.value.trim()
  if (!message) {
    showTabNotice('请先填写提交信息')
    return
  }
  const count = scmChanges.value.length
  tabs.value = tabs.value.map((tab) => (tab.dirty ? { ...tab, dirty: false } : tab))
  scmMessage.value = ''
  showTabNotice(`已提交 ${count} 个文件：${message}`)
}

/* ============================================================================
 * 右键菜单（编辑器 / 文件树行 / 已打开文件列表）
 * 参考 Winc / VS Code：这三处都能右键，且每项动作必须在实验室里真实生效。
 * ========================================================================== */

const editorMenu = ref<InstanceType<typeof ReContextMenu> | null>(null)
const treeMenu = ref<InstanceType<typeof ReContextMenu> | null>(null)
const openedMenu = ref<InstanceType<typeof ReContextMenu> | null>(null)

const editorTarget = ref({ line: 1, column: 1 })
const treeTarget = ref<ReLayoutTreeNode | null>(null)
const openedTarget = ref('')
const openedCollapsed = ref(false)
const showLineNumbers = ref(true)
const editableDoc = ref(true)
const labMaximized = ref(false)
/** 内部剪贴板兜底（读系统剪贴板失败时粘贴用它，保证实验室可演示） */
const lastCopiedText = ref('')

async function writeClipboard(text: string): Promise<boolean> {
  let ok = false
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      ok = true
    }
  } catch {
    ok = false
  }
  if (!ok) {
    try {
      const area = document.createElement('textarea')
      area.value = text
      area.setAttribute('readonly', '')
      area.style.position = 'fixed'
      area.style.top = '-1000px'
      document.body.appendChild(area)
      area.select()
      ok = document.execCommand('copy')
      document.body.removeChild(area)
    } catch {
      ok = false
    }
  }
  if (ok) lastCopiedText.value = text
  return ok
}

async function readClipboard(): Promise<string> {
  try {
    const text = (await navigator.clipboard?.readText?.()) ?? ''
    if (text) return text
  } catch {
    /* 无权限时回落内部暂存 */
  }
  return lastCopiedText.value
}

const activeTabPath = computed(() => tabs.value.find((tab) => tab.id === activeTab.value)?.path ?? '')
const activeTabLabel = computed(() => tabs.value.find((tab) => tab.id === activeTab.value)?.label ?? '')

const editorMenuItems = computed<ReContextMenuItem[]>(() => {
  const hasBookmark = bookmarks.value.length > 0
  return [
    { label: '转到定义', command: 'goto-definition', shortcut: 'Ctrl+B' },
    { label: '查找引用', command: 'find-references', shortcut: 'Alt+F7' },
    { separator: true },
    { label: '添加书签', command: 'bookmark-add', shortcut: 'F11' },
    { label: '移除书签', command: 'bookmark-remove', shortcut: 'F11', disabled: !hasBookmark },
    { label: '列出书签', command: 'bookmark-list', shortcut: 'Shift+F11', disabled: !hasBookmark },
    { separator: true },
    { label: '格式化文档', command: 'format-document', shortcut: 'Ctrl+Alt+L' },
    { label: '修复问题', command: 'quick-fix' },
    { separator: true },
    { label: '剪切', command: 'cut-line', shortcut: 'Ctrl+X' },
    { label: '复制', command: 'copy-line', shortcut: 'Ctrl+C' },
    { label: '粘贴', command: 'paste', shortcut: 'Ctrl+V' },
    { label: '复制代码引用', command: 'copy-reference', shortcut: 'Ctrl+Shift+Alt+C' },
    { separator: true },
    { label: '显示所选代码的历史', command: 'show-history' },
    { label: '逐行追溯', command: 'trace-line' },
  ]
})

const treeMenuItems = computed<ReContextMenuItem[]>(() => {
  const node = treeTarget.value
  const isDir = Boolean(node?.children?.length)
  return [
    { label: '打开', command: 'open', disabled: !node || isDir, icon: 'FolderOpened' },
    { separator: true },
    { label: '复制路径', command: 'copy-path', icon: 'Link' },
    { label: '复制文件名', command: 'copy-name', icon: 'DocumentCopy' },
    { separator: true },
    { label: '在此新建文件', command: 'new-file', disabled: !isDir, icon: 'Plus' },
    { label: '重命名', command: 'rename', disabled: !node, icon: 'Edit' },
    { label: '删除', command: 'delete', disabled: !node, danger: true, icon: 'Delete' },
  ]
})

const openedMenuItems = computed<ReContextMenuItem[]>(() => [
  { label: '激活', command: 'activate', icon: 'View' },
  { separator: true },
  { label: '关闭', command: 'close', icon: 'Close' },
  { label: '关闭其他', command: 'close-others', icon: 'CircleClose' },
  { separator: true },
  { label: '复制路径', command: 'copy-path', icon: 'Link' },
])

function onEditorContextmenu(payload: { line: number; column: number; x: number; y: number }): void {
  editorTarget.value = { line: payload.line, column: payload.column }
  activeLine.value = payload.line
  activeColumn.value = payload.column
  editorMenu.value?.open(payload.x, payload.y)
}

async function onEditorMenuCommand(command: string): Promise<void> {
  const lines = [...(docStore.value[activeTab.value] ?? [])]
  const lineNo = Math.max(1, Math.min(editorTarget.value.line, Math.max(1, lines.length)))
  const lineText = lines[lineNo - 1] ?? ""
  const word = wordAt(lineText, editorTarget.value.column)
  const path = activeTabPath.value || activeTabLabel.value

  if (command === "copy-line") {
    const ok = await writeClipboard(lineText)
    showTabNotice(ok ? `已复制第 ${lineNo} 行` : "复制失败：浏览器拒绝写剪贴板")
    return
  }
  if (command === "cut-line") {
    if (!lines.length) return
    const ok = await writeClipboard(lineText)
    lines.splice(lineNo - 1, 1)
    docStore.value = { ...docStore.value, [activeTab.value]: lines }
    markDirty([activeTab.value])
    activeLine.value = Math.max(1, Math.min(lineNo, lines.length))
    activeColumn.value = 1
    showTabNotice(ok ? `已剪切第 ${lineNo} 行` : "剪切完成（剪贴板写入被拒）")
    return
  }
  if (command === "paste") {
    const text = await readClipboard()
    if (!text) {
      showTabNotice("剪贴板为空")
      return
    }
    const index = lineNo - 1
    const line = lines[index] ?? ""
    const col = Math.min(Math.max(1, editorTarget.value.column), line.length + 1)
    const parts = text.split("\n")
    const merged = [line.slice(0, col - 1) + parts[0], ...parts.slice(1)]
    merged[merged.length - 1] = merged[merged.length - 1] + line.slice(col - 1)
    lines.splice(index, 1, ...merged)
    docStore.value = { ...docStore.value, [activeTab.value]: lines }
    markDirty([activeTab.value])
    activeLine.value = index + merged.length
    activeColumn.value = parts.length > 1 ? parts[parts.length - 1].length + 1 : col + parts[0].length
    showTabNotice(`已粘贴 ${text.length} 个字符`)
    return
  }
  if (command === "find") {
    showTabNotice("已打开查找（Ctrl+F）")
    editorFindHandle.value?.openFind?.()
    return
  }
  if (command === "goto-definition") {
    if (!word) {
      showTabNotice("光标处没有可跳转的标识符")
      return
    }
    const pattern = new RegExp(
      `(class|interface|enum|record)\\s+${word}\\b|\\b${word}\\s*\\(|\\b(String|int|long|boolean|double|var)\\b[^;]*\\b${word}\\b`,
    )
    let hit = lines.findIndex((text) => pattern.test(text))
    let label = "定义"
    if (hit < 0) {
      // 本文件没有声明时退到首次出现（Winc 里会去索引里找，实验室只有单文件）
      hit = lines.findIndex((text) => new RegExp(`\\b${word}\\b`).test(text))
      label = "首次出现"
    }
    if (hit < 0) {
      showTabNotice(`未在当前文件找到「${word}」`)
      return
    }
    activeLine.value = hit + 1
    activeColumn.value = 1
    showTabNotice(`已跳到${label}：${word}（第 ${hit + 1} 行）`)
    return
  }
  if (command === "find-references") {
    if (!word) {
      showTabNotice("光标处没有可检索的标识符")
      return
    }
    sidebarView.value = "search"
    searchQuery.value = word
    await nextTick()
    showTabNotice(`已在搜索结果中查找「${word}」的引用`)
    return
  }
  if (command === "bookmark-add") {
    if (!bookmarks.value.includes(lineNo)) bookmarks.value = [...bookmarks.value, lineNo].sort((a, b) => a - b)
    showTabNotice(`已添加书签：第 ${lineNo} 行（共 ${bookmarks.value.length} 个）`)
    return
  }
  if (command === "bookmark-remove") {
    bookmarks.value = bookmarks.value.filter((line) => line !== lineNo)
    showTabNotice(`已移除第 ${lineNo} 行书签（剩 ${bookmarks.value.length} 个）`)
    return
  }
  if (command === "bookmark-list") {
    if (!bookmarks.value.length) {
      showTabNotice("当前文件没有书签")
      return
    }
    bookmarkItems.value = bookmarks.value.map((line) => ({ id: `bm-${line}`, label: `第 ${line} 行`, description: (lines[line - 1] ?? "").trim().slice(0, 40) }))
    bookmarkPicker.value?.open()
    return
  }
  if (command === "format-document") {
    let changed = 0
    const formatted = lines.map((text) => {
      const next = text.replace(/[ \t]+$/, "").replace(/\t/g, "  ")
      if (next !== text) changed += 1
      return next
    })
    docStore.value = { ...docStore.value, [activeTab.value]: formatted }
    if (changed) markDirty([activeTab.value])
    showTabNotice(`已格式化文档：${changed} 行被修正`)
    return
  }
  if (command === "quick-fix") {
    let changed = 0
    const fixed = lines.map((text) => {
      const next = text.replace(/\s+$/, (m) => (m.includes("\t") ? "" : m))
      if (next !== text) changed += 1
      return next
    })
    docStore.value = { ...docStore.value, [activeTab.value]: fixed }
    if (changed) markDirty([activeTab.value])
    showTabNotice(`已修复 ${changed} 处行尾空白`)
    return
  }
  if (command === "copy-reference") {
    if (!word) {
      showTabNotice("光标处没有可复制的引用")
      return
    }
    const ref = `${path}:${lineNo}:${editorTarget.value.column} (${word})`
    const ok = await writeClipboard(ref)
    showTabNotice(ok ? `已复制代码引用：${ref}` : `复制失败：${ref}`)
    return
  }
  if (command === "show-history" || command === "trace-line") {
    showTabNotice(command === "show-history" ? `显示第 ${lineNo} 行所在代码块的历史（演示态）` : `逐行追溯第 ${lineNo} 行（演示态）`)
    return
  }
  if (command === "copy-path") {
    const ok = await writeClipboard(path)
    showTabNotice(ok ? `已复制：${path}` : `复制失败：${path}`)
  }
}

/** 光标处标识符（标识符字符集与高亮同口径；关键字不算可跳转标识符） */
const IDENTIFIER_KEYWORDS = new Set([
  "public", "private", "protected", "class", "interface", "enum", "record", "import", "package",
  "return", "void", "static", "final", "new", "this", "super", "extends", "implements", "throws",
  "String", "int", "long", "boolean", "double", "float", "char", "byte", "short",
])

function wordAt(text: string, column: number): string {
  const col0 = Math.max(0, column - 1)
  const isWord = (ch: string) => /[A-Za-z0-9_$]/.test(ch)
  if (!isWord(text[col0] ?? "")) {
    // 光标停在词尾部时向前回退一个字符再取
    if (!isWord(text[col0 - 1] ?? "")) return ""
    column -= 1
  }
  let start = Math.min(column - 1, Math.max(0, text.length - 1))
  let end = start
  while (start > 0 && isWord(text[start - 1] ?? "")) start -= 1
  while (end < text.length && isWord(text[end] ?? "")) end += 1
  const value = text.slice(start, end)
  if (value.length < 2 || IDENTIFIER_KEYWORDS.has(value)) return ""
  return value
}

/* 书签（当前页签内的行号）与「列出书签」浮层 */
const bookmarks = ref<number[]>([])
const bookmarkItems = ref<{ id: string; label: string; description?: string }[]>([])
const bookmarkPicker = ref<InstanceType<typeof ReQuickPick> | null>(null)

function onBookmarkPick(item: { label: string }): void {
  const line = Number(String(item.label).replace(/[^\d]/g, "")) || 1
  activeLine.value = line
  activeColumn.value = 1
  showTabNotice(`已跳到书签：${item.label}`)
}

function onTreeContextmenu(event: MouseEvent, node: ReLayoutTreeNode): void {
  treeTarget.value = node
  treeMenu.value?.open(event.clientX, event.clientY)
}

function findTreeNode(list: ReLayoutTreeNode[], id: string): ReLayoutTreeNode | null {
  for (const node of list) {
    if (node.id === id) return node
    const hit = node.children ? findTreeNode(node.children, id) : null
    if (hit) return hit
  }
  return null
}

async function onTreeMenuCommand(command: string): Promise<void> {
  const node = treeTarget.value
  if (command === 'rename' || command === 'new-file') {
    renaming.value = command === 'rename'
    renameTarget.value = node?.id ?? ''
    renameValue.value = command === 'rename' ? (node?.label ?? '') : 'new-file.java'
    renameOpen.value = true
    return
  }
  if (!node) return
  if (command === 'open') {
    onFileSelect(node)
    return
  }
  if (command === 'copy-path' || command === 'copy-name') {
    const text = command === 'copy-name' ? node.label : (node.path ?? node.label)
    const ok = await writeClipboard(text)
    showTabNotice(ok ? `已复制：${text}` : `复制失败：${text}`)
    return
  }
  if (command === 'delete') {
    removeTreeNode(fileTree.value, node.id)
    showTabNotice(`已删除：${node.label}（实验室演示态，刷新可恢复）`)
    return
  }
}

function removeTreeNode(list: ReLayoutTreeNode[], id: string): boolean {
  const index = list.findIndex((node) => node.id === id)
  if (index >= 0) {
    list.splice(index, 1)
    fileTree.value = [...fileTree.value]
    return true
  }
  for (const node of list) {
    if (node.children && removeTreeNode(node.children, id)) {
      fileTree.value = [...fileTree.value]
      return true
    }
  }
  return false
}

/* ---------- 重命名 / 新建文件对话框 ---------- */
const renameOpen = ref(false)
const renaming = ref(false)
const renameTarget = ref('')
const renameValue = ref('')

function confirmRename(): void {
  const name = renameValue.value.trim()
  if (!name) {
    showTabNotice('名称不能为空')
    return
  }
  if (renaming.value) {
    const node = findTreeNode(fileTree.value, renameTarget.value)
    if (!node) return
    const old = node.label
    node.label = name
    fileTree.value = [...fileTree.value]
    tabs.value = tabs.value.map((tab) => (tab.label === old ? { ...tab, label: name } : tab))
    showTabNotice(`已重命名：${old} → ${name}`)
  } else {
    const node = findTreeNode(fileTree.value, renameTarget.value)
    const id = `file-${Date.now()}`
    const created: ReLayoutTreeNode = { id, label: name, kind: 'file', path: name }
    if (node?.children) node.children = [...node.children, created]
    else fileTree.value = [...fileTree.value, created]
    fileTree.value = [...fileTree.value]
    showTabNotice(`已新建文件：${name}`)
  }
  renameOpen.value = false
}

/* ---------- 已打开文件列表（sidebar 顶部，VS Code 的 OPEN EDITORS） ---------- */
const openedTabs = computed(() => tabs.value)

function onOpenedContextmenu(event: MouseEvent, tabId: string): void {
  openedTarget.value = tabId
  openedMenu.value?.open(event.clientX, event.clientY)
}

async function onOpenedMenuCommand(command: string): Promise<void> {
  const id = openedTarget.value
  const tab = tabs.value.find((item) => item.id === id)
  if (!tab) return
  if (command === 'activate') {
    activeTab.value = id
    return
  }
  if (command === 'close') {
    closeTab(id)
    return
  }
  if (command === 'close-others') {
    tabs.value = [tab]
    activeTab.value = id
    showTabNotice(`已关闭其他页签（剩 1 个）`)
    return
  }
  if (command === 'copy-path') {
    const path = tab.path ?? tab.label
    const ok = await writeClipboard(path)
    showTabNotice(ok ? `已复制：${path}` : `复制失败：${path}`)
  }
}

/* ---------- 窗口按钮与状态栏图标 ---------- */
function onWindowAction(action: 'minimize' | 'maximize' | 'close'): void {
  if (action === 'maximize') {
    labMaximized.value = !labMaximized.value
    showTabNotice(labMaximized.value ? '窗口已最大化（演示）' : '已还原窗口（演示）')
    return
  }
  showTabNotice(action === 'minimize' ? '最小化窗口（演示态）' : '关闭窗口（演示态）')
}

function toggleReadonly(): void {
  editableDoc.value = !editableDoc.value
  showTabNotice(editableDoc.value ? '已解除只读' : '已切换为只读')
}

/* ---------- 设置对话框（ReDialog layout="settings"，参考 Winc 的设置面板） ---------- */
const settingsOpen = ref(false)
const settingsActive = ref('general')

interface LabSettingRow {
  id: string
  label: string
  description?: string
  tip?: string
  control?: 'switch' | 'select' | 'number' | 'text'
  value?: boolean | string | number
  options?: { value: string | number; label: string }[]
  min?: number
  max?: number
  step?: number
  original?: boolean | string | number
  resettable?: boolean
}

interface LabSettingGroup {
  title: string
  description?: string
  rows: LabSettingRow[]
}

interface LabSettingSection {
  id: string
  label: string
  icon: string
  groups: LabSettingGroup[]
}

const settingsSections = computed<LabSettingSection[]>(() => [
  {
    id: 'general',
    label: '通用',
    icon: 'Setting',
    groups: [
      {
        title: '启动',
        description: '打开工作区时恢复上次的页签与配置',
        rows: [
          { id: 'restore-config', label: '恢复上次的配置', description: '字号、页签宽度、缩略图开关等随上次会话恢复', control: 'switch' as const, value: true, resettable: true },
          { id: 'remember-window', label: '记住窗口位置', description: '新窗口沿用上次关闭时的大小与最大化状态', control: 'switch' as const, value: labMaximized.value, resettable: true },
        ],
      },
    ],
  },
  {
    id: 'editor',
    label: '编辑器',
    icon: 'Edit',
    groups: [
      {
        title: '显示',
        rows: [
          { id: 'font-size', label: '字号', description: '编辑区字体的像素大小', control: 'number' as const, value: editorFontSize.value, min: 11, max: 18, step: 1, original: 12, resettable: true },
          { id: 'line-height', label: '行高', description: '0 表示按字号自动计算', control: 'number' as const, value: lineHeightManual.value, min: 0, max: 32, step: 1, original: 0, resettable: true },
          { id: 'line-numbers', label: '显示行号', control: 'switch' as const, value: showLineNumbers.value, original: true, resettable: true },
          { id: 'minimap', label: '缩略图', description: '右侧代码缩略图（按内容比例缩放）', control: 'switch' as const, value: showMinimap.value, original: true, resettable: true },
        ],
      },
      {
        title: '文件',
        rows: [
          { id: 'big-file', label: '大文件窗口化', description: '超过 5000 行只渲染视口附近的行', control: 'switch' as const, value: bigFile.value, original: false, resettable: true },
          { id: 'read-only', label: '只读模式', description: '禁止编辑与粘贴，光标与查找仍可用', control: 'switch' as const, value: !editableDoc.value, original: false, resettable: true },
        ],
      },
    ],
  },
  {
    id: 'layout',
    label: '布局',
    icon: 'Grid',
    groups: [
      {
        title: '面板',
        description: '按需显示工作区面板（Winc 的自定义布局）',
        rows: [
          { id: 'panel-sidebar', label: '资源管理器', description: '左侧文件树 / 搜索 / 源代码管理面板', control: 'switch' as const, value: layoutPrefs.value.sidebar, original: true, resettable: true },
          { id: 'panel-opened', label: '已打开文件列表', description: '资源管理器顶部的 OPEN EDITORS', control: 'switch' as const, value: layoutPrefs.value.opened, original: true, resettable: true },
          { id: 'panel-outline', label: '大纲面板', description: '侧栏底部的大纲 / 折叠面板', control: 'switch' as const, value: layoutPrefs.value.outline, original: true, resettable: true },
          { id: 'panel-tabs', label: '页签条', control: 'switch' as const, value: layoutPrefs.value.tabs, original: true, resettable: true },
          { id: 'panel-statusbar', label: '状态栏', control: 'switch' as const, value: layoutPrefs.value.statusbar, original: true, resettable: true },
          { id: 'panel-terminal', label: '底部终端', description: '页签条右侧的终端按钮与底部面板', control: 'switch' as const, value: layoutPrefs.value.terminal, original: false, resettable: true },
        ],
      },
      {
        title: '页签',
        rows: [
          { id: 'tab-subtitle', label: '两行页签', description: '文件名下显示所在模块（如 utils-support-datasource-starter）', control: 'switch' as const, value: layoutPrefs.value.subtitle, original: true, resettable: true },
        ],
      },
    ],
  },
  {
    id: 'appearance',
    label: '外观',
    icon: 'Brush',
    groups: [
      {
        title: '页签',
        rows: [
          { id: 'tab-max', label: '页签最大宽度', description: '页签内容超长时在 120–360px 之间截断', control: 'number' as const, value: tabMaxWidth.value, min: 120, max: 360, step: 10, original: 180, resettable: true },
          { id: 'tab-min', label: '页签最小宽度', control: 'number' as const, value: tabMinWidth.value, min: 60, max: 120, step: 5, original: 80, resettable: true },
          {
            id: 'tab-close',
            label: '页签关闭方式',
            control: 'select' as const,
            value: 'middle',
            options: [
              { value: 'middle', label: '中键关闭' },
              { value: 'button', label: '显示关闭按钮' },
            ],
            original: 'middle',
            resettable: true,
          },
        ],
      },
    ],
  },
])

function openSettings(): void {
  settingsOpen.value = true
}

/** 当前设置分类（左侧导航选中项），模板用它渲染右侧分组 */
const activeSettingsSection = computed(
  () => settingsSections.value.find((section) => section.id === settingsActive.value) ?? settingsSections.value[0],
)

/** 设置行回写：每项都落到真实状态（字号/行高/缩略图/大文件/只读/页签宽） */
function onSettingsRow(payload: { sectionId: string; rowId: string; value: boolean | string | number }): void {
  switch (payload.rowId) {
    case 'font-size':
      editorFontSize.value = Number(payload.value) || 12
      break
    case 'line-height':
      lineHeightManual.value = Number(payload.value) || 0
      break
    case 'line-numbers':
      showLineNumbers.value = payload.value === true
      break
    case 'minimap':
      showMinimap.value = payload.value === true
      break
    case 'big-file':
      onBigFileChange(payload.value === true)
      break
    case 'read-only':
      editableDoc.value = payload.value !== true
      showTabNotice(editableDoc.value ? '已解除只读' : '已切换为只读')
      break
    case 'tab-max':
      tabMaxWidth.value = Number(payload.value) || 180
      break
    case 'tab-min':
      tabMinWidth.value = Number(payload.value) || 80
      break
    case 'remember-window':
      labMaximized.value = payload.value === true
      break
    case 'restore-config':
      showTabNotice(payload.value === true ? '将在下次打开时恢复配置' : '不再自动恢复配置')
      break
    case 'panel-sidebar':
      layoutPrefs.value.sidebar = payload.value === true
      showSidebar.value = payload.value === true
      break
    case 'panel-opened':
      layoutPrefs.value.opened = payload.value === true
      break
    case 'panel-outline':
      layoutPrefs.value.outline = payload.value === true
      break
    case 'panel-tabs':
      layoutPrefs.value.tabs = payload.value === true
      break
    case 'panel-statusbar':
      layoutPrefs.value.statusbar = payload.value === true
      break
    case 'panel-terminal':
      layoutPrefs.value.terminal = payload.value === true
      break
    case 'tab-subtitle':
      layoutPrefs.value.subtitle = payload.value === true
      break
    default:
      showTabNotice(`设置已更新：${payload.rowId}`)
  }
}

function onSettingsReset(payload: { sectionId: string; rowId: string }): void {
  const section = settingsSections.value.find((item) => item.id === payload.sectionId)
  const row = section?.groups.flatMap((group) => group.rows).find((item) => item.id === payload.rowId)
  if (row && row.original !== undefined) {
    onSettingsRow({ sectionId: payload.sectionId, rowId: payload.rowId, value: row.original })
  }
}

/* ============================================================================
 * 面板自定义（Winc 的「自定义布局」）：面板显隐全部可配、落盘、跨刷新保持
 * ========================================================================== */
interface LabLayoutPrefs {
  sidebar: boolean
  tabs: boolean
  statusbar: boolean
  outline: boolean
  opened: boolean
  terminal: boolean
  /** 页签第二行（模块副标题） */
  subtitle: boolean
}

const LAYOUT_KEY = 'lab.re-layout.layout.v1'
const DEFAULT_LAYOUT: LabLayoutPrefs = { sidebar: true, tabs: true, statusbar: true, outline: true, opened: true, terminal: false, subtitle: true }

function readLayoutPrefs(): LabLayoutPrefs {
  try {
    const raw = localStorage.getItem(LAYOUT_KEY)
    if (!raw) return { ...DEFAULT_LAYOUT }
    const parsed = JSON.parse(raw) as Partial<LabLayoutPrefs>
    return { ...DEFAULT_LAYOUT, ...parsed }
  } catch {
    return { ...DEFAULT_LAYOUT }
  }
}

const layoutPrefs = ref<LabLayoutPrefs>(readLayoutPrefs())
/** 底部终端面板（v-model:show-bottom-panel） */
const showTerminal = ref(layoutPrefs.value.terminal)
const terminalTabs = [{ id: 'terminal', label: '终端', icon: 'Terminal' }]

watch(
  layoutPrefs,
  (value) => {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(value))
    showTerminal.value = value.terminal
  },
  { deep: true },
)

watch(showTerminal, (value) => {
  layoutPrefs.value.terminal = value
})

/** 页签副标题：文件所在模块（路径里文件名前一段），没有路径则为空 */
function moduleOf(tab: ReLayoutTab): string {
  if (!tab.path) return ''
  const parts = tab.path.replace(/\\/g, '/').split('/').filter(Boolean)
  if (parts.length <= 1) return ''
  return parts[parts.length - 2] ?? ''
}

/** 传给 ReLayout 的页签数据：额外带上模块副标题（Winc 两行页签，可在设置里关掉） */
const tabViews = computed(() =>
  tabs.value.map((tab) => ({ ...tab, subtitle: layoutPrefs.value.subtitle ? moduleOf(tab) : '' })),
)




function replaceInFile(tabId: string, line: number, start: number, length: number, replacement: string): void {
  const lines = docStore.value[tabId] ?? []
  const text = lines[line - 1]
  if (text === undefined) return
  const next = [...lines]
  next[line - 1] = text.slice(0, start) + replacement + text.slice(start + length)
  docStore.value = { ...docStore.value, [tabId]: next }
  markDirty([tabId])
  if (tabId === activeTab.value) {
    activeLine.value = line
    activeColumn.value = start + replacement.length + 1
  }
}

const activeColumn = ref(1)

function onSearchHistoryPick(term: string): void {
  searchQuery.value = term
}

function onSearchSubmit(query: string): void {
  const term = query.trim()
  if (!term) return
  searchHistory.value = [term, ...searchHistory.value.filter((item) => item !== term)].slice(0, 8)
}

/** 工具行「重新搜索」：清掉被逐行移除的命中，按当前查询重算 */
function refreshSearch(): void {
  dismissedMatches.value = new Set()
  onSearchSubmit(searchQuery.value)
  showTabNotice(`已重新搜索：${searchQuery.value}`)
}

/** 工具行「清除搜索结果」：清空查询（结果随之归零，历史保留） */
function clearSearchResults(): void {
  searchQuery.value = ''
  dismissedMatches.value = new Set()
  showTabNotice('已清除搜索结果')
}

function onSearchPick(file: unknown, match: { line: number; start?: number }): void {
  const tabId = (file as { id?: string } | null)?.id
  if (tabId && tabs.value.some((tab) => tab.id === tabId)) activeTab.value = tabId
  activeLine.value = match.line
  activeColumn.value = (match.start ?? 0) + 1
}

function onSearchDismiss(file: unknown, match: { line: number; start?: number; text: string }): void {
  const tabId = (file as { id?: string } | null)?.id ?? activeTab.value
  const next = new Set(dismissedMatches.value)
  next.add(`${tabId}:${match.line}:${match.start ?? 0}:${match.text}`)
  dismissedMatches.value = next
}

function onSearchReplace(file: unknown, match: { line: number; start?: number; length?: number }): void {
  const tabId = (file as { id?: string } | null)?.id ?? activeTab.value
  replaceInFile(tabId, match.line, match.start ?? 0, match.length ?? searchQuery.value.trim().length, searchReplace.value)
}

function onSearchReplaceAll(): void {
  const pattern = buildSearchPattern(searchQuery.value)
  if (!pattern) return
  const replacement = searchReplace.value
  let changed = 0
  const changedIds: string[] = []
  const nextStore = { ...docStore.value }
  for (const tab of tabs.value) {
    if (searchApplyMask.value && !maskMatches(tab.label, tab.path ?? tab.label, searchInclude.value, searchExclude.value)) continue
    if (searchOpenOnly.value && tab.id !== activeTab.value) continue
    const lines = docStore.value[tab.id] ?? []
    pattern.lastIndex = 0
    const replaced = lines.map((text) => text.replace(pattern, replacement))
    if (replaced.some((text, index) => text !== lines[index])) {
      nextStore[tab.id] = replaced
      changedIds.push(tab.id)
      changed += 1
    }
  }
  if (changed) {
    docStore.value = nextStore
    markDirty(changedIds)
  }
  dismissedMatches.value = new Set()
  showTabNotice(changed ? `已在 ${changed} 个文件全部替换` : '没有可替换的结果')
}

/** 侧栏显隐（快捷键 Ctrl+B 与顶栏开关共用；初始值来自「自定义布局」落盘） */
const showSidebar = ref(layoutPrefs.value.sidebar)
/** 侧栏宽度（顶部视图胶囊按它对齐到资源管理器右缘） */
const sidebarWidth = ref(300)

/** 顶栏折叠按钮的图标：Winc 式「侧栏面板」描边图标（不是汉堡三横线），经 ReButton 的组件图标入口传入 */
const SidebarToggleIcon = { name: 'LabSidebarToggle', render: () => h(ReLayoutStrokeIcon, { name: 'sidebar', size: 16 }) }

/** 大纲点符号跳行：按符号名在编辑区中找首个命中行 */
function jumpToSymbol(label: string): void {
  const name = label.replace(/^#+\s*/, '').trim()
  if (!name) return
  const lines = editorLines.value
  let hit = -1
  for (let i = 0; i < lines.length; i += 1) {
    const text = lines[i] ?? ''
    if (!text.includes(name)) continue
    // 方法优先匹配带调用括号的行（`start(`），避免命中字段声明
    if (text.includes(`${name}(`) || hit < 0) hit = i
    if (text.includes(`${name}(`)) break
  }
  if (hit < 0) {
    showTabNotice(`当前文件中没有：${name}`)
    return
  }
  activeTab.value = activeTab.value || tabs.value[0]?.id || ''
  activeLine.value = hit + 1
  const col = (lines[hit] ?? '').indexOf(name)
  activeColumn.value = col >= 0 ? col + 1 : 1
}

/* ---------- 快速打开（Ctrl+P） ---------- */

const quickOpen = ref<InstanceType<typeof ReQuickPick> | null>(null)
/** 主编辑器实例：右键菜单「查找」要程序化打开 MapCode 的查找条 */
const editorFindHandle = ref<InstanceType<typeof ReLayoutMapCode> | null>(null)

function flattenFiles(nodes: ReLayoutTreeNode[], into: ReLayoutTreeNode[] = []): ReLayoutTreeNode[] {
  for (const node of nodes) {
    if (node.children?.length) flattenFiles(node.children, into)
    else if (node.kind !== 'root' && node.kind !== 'folder') into.push(node)
  }
  return into
}

const quickItems = computed(() => {
  const opened = tabs.value.map((tab) => ({
    id: `tab:${tab.id}`,
    label: tab.label,
    icon: tab.icon,
    description: '已打开',
    active: tab.id === activeTab.value,
  }))
  const files = flattenFiles(fileTree.value)
    .filter((node) => !tabs.value.some((tab) => tab.label === node.label))
    .map((node) => ({ id: `file:${node.id}`, label: node.label, icon: 'file', description: '打开' }))
  return [...opened, ...files]
})

function onQuickPick(item: { id?: string }): void {
  const id = item.id ?? ''
  if (id.startsWith('tab:')) {
    activeTab.value = id.slice(4)
    return
  }
  if (id.startsWith('file:')) {
    const node = flattenFiles(fileTree.value).find((n) => n.id === id.slice(5))
    if (node) onFileSelect(node)
  }
}

function openQuickOpen(): void {
  quickOpen.value?.open()
}

function onTabReorder(payload: { from: number; to: number }): void {
  const next = [...tabs.value]
  const [moved] = next.splice(payload.from, 1)
  if (!moved) return
  next.splice(payload.to, 0, moved)
  tabs.value = next
  showTabNotice(`已调整页签顺序：${moved.label} → 第 ${payload.to + 1} 位`)
}

/** 编辑区输入：回写文档并把当前页签标记为未保存 */
function onEditorInput(next: string[]): void {
  editorLines.value = next
  if (!tabs.value.some((tab) => tab.id === activeTab.value && tab.dirty)) {
    tabs.value = tabs.value.map((tab) => (tab.id === activeTab.value ? { ...tab, dirty: true } : tab))
  }
}

/** Ctrl+S：把当前页签标记为已保存（本页内存文档，无磁盘） */
function saveActiveTab(): void {
  const tab = tabs.value.find((item) => item.id === activeTab.value)
  if (!tab) return
  if (!tab.dirty) {
    showTabNotice('没有需要保存的改动')
    return
  }
  tabs.value = tabs.value.map((item) => (item.id === tab.id ? { ...item, dirty: false } : item))
  showTabNotice(`已保存：${tab.label}`)
}

/* ---------- 全局快捷键（Ctrl+B / Ctrl+Shift+F / Ctrl+W / Ctrl+P） ---------- */

function onLabKeydown(event: KeyboardEvent): void {
  const mod = event.ctrlKey || event.metaKey
  if (!mod) return
  const key = event.key.toLowerCase()
  const target = event.target as HTMLElement | null
  const typing = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
  if (key === 'b' && !event.shiftKey) {
    event.preventDefault()
    showSidebar.value = !showSidebar.value
    return
  }
  if (key === 'f' && event.shiftKey) {
    event.preventDefault()
    sidebarView.value = 'search'
    nextTick(() => document.querySelector<HTMLInputElement>('.re-layout-search__input input')?.focus())
    return
  }
  if (key === 'w' && !event.shiftKey) {
    event.preventDefault()
    if (activeTab.value) closeTab(activeTab.value)
    return
  }
  if (key === 's' && !event.shiftKey) {
    event.preventDefault()
    saveActiveTab()
    return
  }
  if (key === 'p' && !event.shiftKey && !typing) {
    event.preventDefault()
    openQuickOpen()
  }
}

onMounted(() => window.addEventListener('keydown', onLabKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onLabKeydown))

/* ---------- 折叠面板 ---------- */

const panelCollapsed = ref(false)

/* ---------- 编辑区演示内容（响应式，搜索替换可真实回写） ---------- */

const codeLines = ref<string[]>([
  'package com.chua.debezium.support.directory;',
  '',
  'import com.chua.common.support.lang.directory.EventObserver;',
  'import com.chua.common.support.lang.directory.PolledDirectory;',
  'import com.chua.common.support.lang.directory.PolledListener;',
  'import com.chua.common.support.lang.directory.WatcherEvent;',
  'import com.chua.common.support.lang.directory.environment.DirectoryPollerEnvironment;',
  'import com.chua.common.support.lang.directory.executor.DirectoryPollerExecutor;',
  'import com.chua.common.support.spi.ServiceProvider;',
  'import com.chua.datasource.support.config.debezium.DebeziumConnectorConfig;',
  'import com.chua.datasource.support.config.debezium.DebeziumEnvironmentSetup;',
  'import io.debezium.engine.ChangeEvent;',
  'import io.debezium.engine.DebeziumEngine;',
  'import io.debezium.engine.format.Json;',
  'import lombok.extern.slf4j.Slf4j;',
  '',
  'import com.google.common.util.concurrent.ThreadFactoryBuilder;',
  '',
  'import java.io.IOException;',
  'import java.util.List;',
  'import java.util.Properties;',
  'import java.util.concurrent.CopyOnWriteArrayList;',
  'import java.util.concurrent.ExecutorService;',
  'import java.util.concurrent.LinkedBlockingQueue;',
  'import java.util.concurrent.ThreadPoolExecutor;',
  'import java.util.concurrent.TimeUnit;',
  '',
  '/**',
  ' * Debezium CDC 目录轮询实现，基于 Debezium Engine。',
  ' *',
  ' * @author CH',
  ' * @since 4.0.0.42',
  ' */',
  '@Slf4j',
  'public class DebeziumPolledDirectory implements PolledDirectory {',
  '',
  '    /**',
  '     * 逻辑监听路径（数据库名或表名）',
  '     */',
  '    private final String listenPath;',
  '',
  '    /**',
  '     * 目录轮询环境',
  '     */',
  '    private final DirectoryPollerEnvironment environment;',
  '',
  '    /**',
  '     * 已注册的监听器列表',
  '     */',
  '    private final List<PolledListener> listeners = new CopyOnWriteArrayList<>();',
  '',
  '    /**',
  '     * Debezium Engine 实例',
  '     */',
  '    private final DebeziumEngine<ChangeEvent<String, String>> engine;',
  '',
  '    public DebeziumPolledDirectory(String listenPath, DirectoryPollerEnvironment environment) {',
  '        this.listenPath = listenPath;',
  '        this.environment = environment;',
  '        this.engine = buildEngine();',
  '    }',
  '',
  '    @Override',
  '    public void start() {',
  '        engine.run();',
  '    }',
])

const activeLine = ref(53)

/* ---------- 大文件与字号（窗口化/缩放验收用） ---------- */

const baseCodeLines = [...codeLines.value]
for (const tab of tabs.value) seedDoc(tab.id)
watch(activeTab, (next) => {
  if (next) seedDoc(next, next.startsWith('file:') ? next.slice(5) : undefined)
})

const bigFile = ref(false)
const editorFontSize = ref(12)
const showMinimap = ref(true)
/** 手动行高（0 = 随字号自动，Winc 为 字号 × 20/13） */
const lineHeightManual = ref(0)
const editorLineHeight = computed(() => Math.round(editorFontSize.value * 20 / 13))
const lineHeightEffective = computed(() => (lineHeightManual.value > 0 ? lineHeightManual.value : editorLineHeight.value))

/* ---------- 配置落盘（字号/大文件，重启恢复） ---------- */

const LAB_CONFIG_KEY = 'lab.re-layout.config.v1'

interface LabConfig { fontSize: number; bigFile: boolean; tabMaxWidth: number; minimap: boolean; lineHeight: number }

function readLabConfig(): LabConfig {
  try {
    const raw = localStorage.getItem(LAB_CONFIG_KEY)
    if (!raw) return { fontSize: 12, bigFile: false, tabMaxWidth: 180, minimap: true, lineHeight: 0 }
    const parsed = JSON.parse(raw) as Partial<LabConfig>
    return {
      fontSize: typeof parsed.fontSize === 'number' && parsed.fontSize >= 11 && parsed.fontSize <= 18 ? parsed.fontSize : 12,
      bigFile: parsed.bigFile === true,
      tabMaxWidth: typeof parsed.tabMaxWidth === 'number' && parsed.tabMaxWidth >= 120 && parsed.tabMaxWidth <= 360 ? parsed.tabMaxWidth : 180,
      minimap: parsed.minimap !== false,
      lineHeight: typeof parsed.lineHeight === 'number' && parsed.lineHeight >= 0 && parsed.lineHeight <= 40 ? parsed.lineHeight : 0,
    }
  } catch {
    return { fontSize: 12, bigFile: false, tabMaxWidth: 180, minimap: true, lineHeight: 0 }
  }
}

function saveLabConfig(): void {
  try {
    localStorage.setItem(LAB_CONFIG_KEY, JSON.stringify({ fontSize: editorFontSize.value, bigFile: bigFile.value, tabMaxWidth: tabMaxWidth.value, minimap: showMinimap.value, lineHeight: lineHeightManual.value }))
  } catch {
    /* 隐私模式：只影响本次会话 */
  }
}

const restoredConfig = readLabConfig()
editorFontSize.value = restoredConfig.fontSize
const tabMaxWidth = ref(restoredConfig.tabMaxWidth)
/** 页签最小宽度（Winc TAB_WIDTH_MIN 口径） */
const tabMinWidth = ref(80)
showMinimap.value = restoredConfig.minimap
lineHeightManual.value = restoredConfig.lineHeight

watch([editorFontSize, bigFile, tabMaxWidth, showMinimap, lineHeightManual], saveLabConfig)

function onBigFileChange(enabled: boolean): void {
  bigFile.value = enabled
  if (enabled) {
    const generated = baseCodeLines.map((text, index) => {
      if (index === 0) return text
      if (index === 1) return ''
      return text
    })
    const extra: string[] = []
    for (let line = 67; line <= 5000; line += 1) {
      extra.push(`    // generated line ${line}: DebeziumPolledDirectory viewport probe`)
    }
    editorLines.value = [...generated, ...extra]
    activeLine.value = 2500
    activeColumn.value = 1
  } else {
    const key = TAB_FILE_MAP[activeTab.value]
    const restored = (key ? docContents[key] : undefined) ?? baseCodeLines
    editorLines.value = [...restored]
    activeLine.value = 53
    activeColumn.value = 1
  }
}

/** 早期实现是把配置做成锚定浮层；现在统一走 Winc 风格设置面板（ReDialog layout="settings"） */
const openConfigPop = (): void => {
  openSettings()
}

if (restoredConfig.bigFile) {
  bigFile.value = true
  onBigFileChange(true)
}

/** 状态栏路径：Windows 反斜杠在模板表达式里容易被二次转义，放脚本里 */
const statusPath = 'D:\\ch\\project\\spring-support-parent-starter\\spring-support-datapool-starter\\.flattened-pom.xml'

let tabSeed = 1
function onAddTab(): void {
  const id = `untitled-${tabSeed++}`
  tabs.value = [...tabs.value, { id, label: 'untitled', icon: 'Document', closable: true }]
  activeTab.value = id
}

/* ---------- 状态栏分支选择（ReQuickPick） ---------- */

const branchPicker = ref<InstanceType<typeof ReQuickPick> | null>(null)
const currentBranch = ref('master')

const branchGroups = [
  { id: 'local', label: '本地', count: 2, collapsible: true },
  { id: 'remote', label: '远程', count: 1, collapsible: true },
  { id: 'tags', label: '标签', count: 18, collapsible: true },
]
const branchItems = [
  { id: 'master', group: 'local', label: 'master', active: true, detail: '↑17', moreable: true, icon: 'Share' },
  { id: 'trial', group: 'local', label: 'trial', icon: 'Share' },
  { id: 'origin-main', group: 'remote', label: 'origin/main', icon: 'Connection' },
  { id: 'v1', group: 'tags', label: 'v1.0.0', icon: 'CollectionTag' },
  { id: 'v2', group: 'tags', label: 'v1.1.0', icon: 'CollectionTag' },
]
const branchActions = [
  { id: 'pull', label: '拉取', icon: 'Download' },
  { id: 'push', label: '推送', icon: 'Upload', description: '↑17' },
  { id: 'fetch', label: '获取', icon: 'Refresh' },
  { id: 'new-branch', label: '新建分支', icon: 'Plus' },
  { id: 'new-worktree', label: '新建工作树', icon: 'Share' },
]

const statusEol = ref('CRLF')
const statusEncoding = ref('UTF-8')
const statusIndent = ref('空格: 4')
const statusLanguage = ref('Java')
const statusTime = ref('15:19')
const statusPicker = ref<InstanceType<typeof ReQuickPick> | null>(null)
const statusMenuKey = ref('')

/** 状态栏语言与当前页签语言同源（editorLanguage 计算）；手动选语言时以其为准 */
const LANGUAGE_LABELS: Record<string, string> = {
  xml: 'XML',
  markdown: 'Markdown',
  typescript: 'TypeScript',
  javascript: 'JavaScript',
  json: 'JSON',
  java: 'Java',
}

watch(editorLanguage, (lang) => {
  statusLanguage.value = LANGUAGE_LABELS[lang] ?? 'Java'
}, { immediate: true })

const statusMenuItems = computed(() => {
  const pick = (options: string[], current: string) =>
    options.map((label) => ({ id: label, label, active: label === current }))
  if (statusMenuKey.value === 'eol') return pick(['LF', 'CRLF'], statusEol.value)
  if (statusMenuKey.value === 'encoding') return pick(['UTF-8', 'GBK', 'UTF-16LE'], statusEncoding.value)
  if (statusMenuKey.value === 'indent') return pick(['空格: 2', '空格: 4', 'Tab'], statusIndent.value)
  if (statusMenuKey.value === 'language') return pick(['Java', 'XML', 'TypeScript', 'Markdown'], statusLanguage.value)
  return []
})

const statusCursorText = computed(() => `行 ${activeLine.value}，列 ${activeColumn.value}`)

function onStatusSelect(key: string, event: MouseEvent): void {
  const anchor = event.currentTarget instanceof HTMLElement ? event.currentTarget : null
  if (!anchor) return
  if (key === 'branch' || key === 'workspace') {
    branchPicker.value?.open(anchor)
    return
  }
  if (key === 'eol' || key === 'encoding' || key === 'indent' || key === 'language') {
    statusMenuKey.value = key
    statusPicker.value?.open(anchor)
    return
  }
  if (key === 'time') {
    statusTime.value = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date())
  }
}

function onStatusMenuPick(item: { label: string }): void {
  if (statusMenuKey.value === 'eol') statusEol.value = item.label
  else if (statusMenuKey.value === 'encoding') statusEncoding.value = item.label
  else if (statusMenuKey.value === 'indent') statusIndent.value = item.label
  else if (statusMenuKey.value === 'language') {
    statusLanguage.value = item.label
    manualLanguage.value = item.label === 'XML' ? 'xml' : item.label === 'Markdown' ? 'markdown' : item.label.toLowerCase()
  }
}

function onBranchSelect(item: { label: string }): void {
  currentBranch.value = item.label
}

function onBranchAction(action: { id: string }): void {
  branchPicker.value?.close()
  if (action.id === 'new-branch') currentBranch.value = 'master'
}
</script>

<template>
  <div class="rl-lab" :class="{ 'is-maximized': labMaximized }">
    <ReLayout
      v-model="activeTab"
      v-model:panel-collapsed="panelCollapsed"
      v-model:show-sidebar="showSidebar"
      v-model:sidebar-width="sidebarWidth"
      v-model:show-bottom-panel="showTerminal"
      class="rl-lab__layout"
      title="utils-support-parent-starter"
      icon="Folder"
      storage-key="lab.re-layout.v1"
      :tabs="tabViews"
      :tab-max-width="tabMaxWidth"
      :tab-min-width="tabMinWidth"
       :right-min="360"
      :show-tabs="layoutPrefs.tabs"
      :show-statusbar="layoutPrefs.statusbar"
      :bottom-tabs="terminalTabs"
      panel-title="大纲"
      @close="closeTab"
    >
      <template #sidebar-head>
        <!-- 参考 Winc：折叠按钮与视图胶囊同一行、都在资源管理器这张卡片里（左按钮 + 右侧胶囊） -->
        <div class="rl-lab__switcher-row">
          <ReButton
            class="rl-lab__icon rl-lab__sidebar-toggle"
            flat
            layout="square"
            size="mini"
            :icon="SidebarToggleIcon"
            tip="侧栏开关"
            aria-label="侧栏开关"
            @click="showSidebar = !showSidebar"
          />
          <ReLayoutSwitcher
            v-model="sidebarView"
            class="rl-lab__switcher"
            :items="[
              { id: 'files', icon: 'files', title: '文件' },
              { id: 'search', icon: 'search', title: '搜索' },
              { id: 'git', icon: 'branch', title: '源代码管理', badge: true },
            ]"
          />
        </div>
      </template>

      <template #tabs="{ tabs: layoutTabs }">
        <!-- 侧栏收起后没有卡片可放按钮，恢复入口移到页签条左端（与页签同一行，不新增一行） -->
        <ReButton
          v-if="!showSidebar"
          class="rl-lab__icon rl-lab__tab-toggle"
          flat
          layout="square"
          size="mini"
          :icon="SidebarToggleIcon"
          tip="展开侧栏"
          aria-label="展开侧栏"
          @click="showSidebar = true"
        />
        <ReLayoutTabs
          :tabs="layoutTabs"
          :model-value="activeTab"
          :max-width="tabMaxWidth"
          @update:model-value="(id: string) => (activeTab = id)"
          @close="closeTab"
          @close-many="closeMany"
          @add="onAddTab"
          @reorder="onTabReorder"
          @command="onTabCommand"
          @menu-command="onMenuCommandNotice"
        />
      </template>
      <!-- 页签条右侧窗口按钮（参考 Winc：最小化 / 最大化 / 关闭） -->
      <template #tab-actions>
        <ReButton class="rl-lab__icon" flat layout="square" size="mini" icon="Minus" tip="最小化" aria-label="最小化窗口" @click="onWindowAction('minimize')" />
        <ReButton
          class="rl-lab__icon"
          flat
          layout="square"
          size="mini"
          :icon="labMaximized ? 'CopyDocument' : 'FullScreen'"
          :tip="labMaximized ? '还原' : '最大化'"
          :aria-label="labMaximized ? '还原窗口' : '最大化窗口'"
          :aria-pressed="labMaximized"
          @click="onWindowAction('maximize')"
        />
        <ReButton class="rl-lab__icon" flat layout="square" size="mini" icon="Close" tip="关闭" aria-label="关闭窗口" @click="onWindowAction('close')" />
      </template>
      <template #explorer-actions>
        <ReButton class="rl-lab__icon" flat layout="square" size="mini" icon="Setting" tip="配置" aria-label="打开配置" @click="openConfigPop" />
      </template>

      <template #search>
        <ReInput
          v-if="sidebarView === 'files'"
          v-model="fileKeyword"
          size="small"
          placeholder="搜索文件"
          prefix-icon="Search"
          clearable
          aria-label="搜索文件"
        />
      </template>

      <template #sidebar>
        <!-- 已打开文件（VS Code 的 OPEN EDITORS）：列表本身可点击，行上右键出文件菜单 -->
        <div v-if="layoutPrefs.opened" class="rl-lab__opened">
          <button
            type="button"
            class="rl-lab__opened-head"
            :aria-expanded="!openedCollapsed"
            :title="openedCollapsed ? '展开已打开文件' : '收起已打开文件'"
            @click="openedCollapsed = !openedCollapsed"
          >
            <ReIcon :name="openedCollapsed ? 'ArrowRight' : 'ArrowDown'" :size="10" />
            <span>已打开</span>
            <span class="rl-lab__opened-count">{{ openedTabs.length }}</span>
          </button>
          <div v-show="!openedCollapsed" class="rl-lab__opened-list">
            <button
              v-for="tab in openedTabs"
              :key="tab.id"
              type="button"
              class="rl-lab__opened-row"
              :class="{ 'is-active': tab.id === activeTab, 'is-dirty': tab.dirty }"
              :title="tab.path ?? tab.label"
              :aria-label="`已打开：${tab.label}`"
              @click="activeTab = tab.id"
              @contextmenu.prevent="onOpenedContextmenu($event, tab.id)"
            >
              <ReFileIcon :name="tab.label" :size="14" class="rl-lab__opened-icon" />
              <span class="rl-lab__opened-label">{{ tab.label }}</span>
              <span v-if="tab.dirty" class="rl-lab__opened-dirty" aria-hidden="true">●</span>
            </button>
            <p v-if="!openedTabs.length" class="rl-lab__opened-empty">没有已打开的文件</p>
          </div>
        </div>
        <ReLayoutSearch
          v-if="sidebarView === 'search'"
          v-model:query="searchQuery"
          v-model:replace="searchReplace"
          v-model:case-sensitive="searchCase"
          v-model:whole-word="searchWholeWord"
          v-model:use-regex="searchRegex"
          v-model:include="searchInclude"
          v-model:exclude="searchExclude"
          v-model:show-filters="searchShowFilters"
          v-model:apply-mask="searchApplyMask"
          v-model:open-files-only="searchOpenOnly"
          v-model:include-ignored="searchIncludeIgnored"
          :files="searchFiles"
          :history="searchHistory"
          v-model:view-mode="searchViewMode"
          @search="onSearchSubmit"
          @refresh="refreshSearch"
          @clear="clearSearchResults"
          @history-pick="onSearchHistoryPick"
          @pick="onSearchPick"
          @dismiss="onSearchDismiss"
          @replace="onSearchReplace"
          @replace-all="onSearchReplaceAll"
        />
        <div v-else-if="sidebarView === 'git'" class="rl-lab__scm">
          <div class="rl-lab__scm-head">
            <span>更改</span>
            <span class="rl-lab__scm-count">{{ scmChanges.length }}</span>
          </div>
          <div v-if="!scmChanges.length" class="rl-lab__scm-empty">没有更改</div>
          <button
            v-for="item in scmChanges"
            :key="item.id"
            type="button"
            class="rl-lab__scm-row"
            :title="item.path ?? item.label"
            :aria-label="`打开更改：${item.label}`"
            @click="openScmChange(item.id)"
          >
            <span class="rl-lab__scm-badge">M</span>
            <span class="rl-lab__scm-label">{{ item.label }}</span>
          </button>
          <div class="rl-lab__scm-commit">
            <ReInput
              v-model="scmMessage"
              size="small"
              placeholder="提交信息（Ctrl+Enter 提交）"
              aria-label="提交信息"
              @keydown.ctrl.enter.prevent="commitScm"
            />
            <ReButton
              type="primary"
              layout="square"
              size="mini"
              icon="Check"
              tip="提交"
              aria-label="提交更改"
              :disabled="!scmChanges.length || !scmMessage.trim()"
              @click="commitScm"
            />
          </div>
        </div>
        <ReLayoutTree
          v-else
          v-model="activeFileId"
          :nodes="fileTree"
          :keyword="fileKeyword"
          :indent="16"
          current-file-id="dir1"
          @select="onFileSelect"
          @contextmenu="onTreeContextmenu"
        />
      </template>

      <template v-if="layoutPrefs.outline" #panel-actions>
        <ReButton class="rl-lab__icon" flat layout="square" size="mini" icon="FullScreen" tip="全部展开大纲" aria-label="全部展开大纲" @click="outlineRef?.expandAll?.()" />
      </template>

      <template v-if="layoutPrefs.outline" #panel>
        <ReTree
          ref="outlineRef"
          :data="outlineTree"
          node-key="id"
          :props="{ label: 'label', children: 'children' }"
          density="compact"
          default-expand-all
          @node-click="(node) => jumpToSymbol(node?.label ?? '')"
        >
          <template #label="{ node }">
            <span class="rl-lab__row">
              <ReLayoutStrokeIcon
                :name="node.kind === 'class' ? 'class' : node.kind === 'heading' ? 'heading' : 'method'"
                :width="12"
                :height="15"
                class="rl-lab__outline-icon"
                :class="{ 'is-kind-method': node.kind !== 'class' }"
              />
              <span class="rl-lab__row-label">{{ node.label }}</span>
            </span>
          </template>
        </ReTree>
      </template>

      <div class="rl-lab__editors" :class="`is-split-${splitOrientation}`">
        <div class="rl-lab__pane-main" :style="splitTabId ? { flex: `0 0 ${Math.round(splitRatio * 100)}%` } : undefined">
          <ReLayoutMapCode
            ref="editorFindHandle"
            class="rl-lab__editor"
            :lines="editorLines"
            :active-line="activeLine"
            :active-column="activeColumn"
            :font-size="editorFontSize"
            :line-height="lineHeightEffective"
            :minimap="showMinimap"
            :show-line-numbers="showLineNumbers"
            :editable="editableDoc"
            :highlighter="labHighlighter"
            :language="editorLanguage"
            @input="onEditorInput"
            @update:active-line="(line: number) => (activeLine = line)"
            @update:active-column="(column: number) => (activeColumn = column)"
            @contextmenu="onEditorContextmenu"
          />
        </div>
        <div
          v-if="splitTabId"
          class="rl-lab__split-resizer"
          :class="{ 'is-dragging': splitDragging }"
          role="separator"
          :aria-orientation="splitOrientation === 'column' ? 'horizontal' : 'vertical'"
          aria-label="拖动调整分屏比例（双击交换主副）"
          title="拖动调整比例（双击交换主副）"
          @pointerdown="onSplitPointerDown"
          @dblclick="onSplitSwap"
        />
        <div v-if="splitTabId" class="rl-lab__split-pane">
          <div class="rl-lab__split-head">
            <span class="rl-lab__split-title">{{ splitTabLabel || tabs.find((tab) => tab.id === splitTabId)?.label || splitTabId }}</span>
            <ReButton class="rl-lab__icon" flat layout="square" size="mini" icon="Close" tip="关闭副窗格" aria-label="关闭副窗格" @click="closeSplit" />
          </div>
          <ReLayoutMapCode
            class="rl-lab__editor rl-lab__editor--split"
            :lines="splitLines"
            :active-line="1"
            :active-column="1"
            :font-size="editorFontSize"
            :line-height="lineHeightEffective"
            :minimap="showMinimap"
            :show-line-numbers="showLineNumbers"
            :editable="editableDoc"
            :highlighter="labHighlighter"
            :language="splitLanguage"
            @contextmenu="onEditorContextmenu"
            @input="(next: string[]) => { docStore.value = { ...docStore.value, [splitTabId]: next } }"
          />
        </div>
      </div>

      <!-- 底部终端（页签条上的终端按钮控制显隐；内容为实验室演示输出） -->
      <template #bottom-panel>
        <div class="rl-lab__terminal">
          <p class="rl-lab__terminal-line">$ pnpm dev --filter vue-support-template-starter</p>
          <p class="rl-lab__terminal-line">VITE v8.3.8 ready in 412 ms · Local http://127.0.0.1:15889/</p>
          <p class="rl-lab__terminal-line">$ mvn -o -q compile -DskipTests</p>
          <p class="rl-lab__terminal-line is-dim">BUILD SUCCESS（演示输出，不连接真实 shell）</p>
        </div>
      </template>

      <template #status-left>
        <span class="rl-lab__status-path" :title="statusPath">{{ statusPath }}</span>
        <span class="rl-lab__status-cursor">{{ statusCursorText }}</span>
      </template>
      <template #status-right>
        <ReLayoutStatusBar
          class="rl-lab__status"
          workspace="主工作树"
          :branch="currentBranch"
          :ahead="17"
          :time="statusTime"
          :eol="statusEol"
          :encoding="statusEncoding"
          :indent="statusIndent"
          :language="statusLanguage"
          @select="onStatusSelect"
        >
          <template #actions>
            <ReButton
              class="rl-lab__icon"
              flat
              layout="square"
              size="mini"
              :icon="editableDoc ? 'Unlock' : 'Lock'"
              :tip="editableDoc ? '切换只读' : '解除只读'"
              :aria-label="editableDoc ? '切换只读' : '解除只读'"
              :aria-pressed="!editableDoc"
              @click.stop="toggleReadonly"
            />
            <ReButton class="rl-lab__icon" flat layout="square" size="mini" icon="Terminal" tip="终端" aria-label="打开终端" @click.stop="showTabNotice('终端集成（演示态）')" />
            <ReButton class="rl-lab__icon" flat layout="square" size="mini" icon="Setting" tip="配置" aria-label="打开配置" @click.stop="openConfigPop" />
          </template>
        </ReLayoutStatusBar>
      </template>
    </ReLayout>

    <div v-if="tabNotice" class="rl-lab__tab-toast" role="status" aria-live="polite">{{ tabNotice }}</div>

    <!-- 设置：Winc 的设置面板（左分类 + 右侧分组行）。koi 主题的 ReDialog 不带 settings 布局，
         所以面板结构在这里自绘，行控件仍走 ReSwitch / ReInputNumber。 -->
    <ReDialog v-model="settingsOpen" title="设置" width="820px">
      <div class="rl-lab__settings">
        <aside class="rl-lab__settings-nav">
          <button
            v-for="section in settingsSections"
            :key="section.id"
            type="button"
            class="rl-lab__settings-nav-item"
            :class="{ 'is-active': section.id === settingsActive }"
            :aria-pressed="section.id === settingsActive"
            @click="settingsActive = section.id"
          >
            <ReIcon :name="section.icon" :size="15" />
            <span>{{ section.label }}</span>
          </button>
        </aside>
        <section class="rl-lab__settings-main">
          <h3 class="rl-lab__settings-title">设置 <span aria-hidden="true">›</span> {{ activeSettingsSection?.label }}</h3>
          <div v-for="group in activeSettingsSection?.groups ?? []" :key="group.title" class="rl-lab__settings-group">
            <p class="rl-lab__settings-group-title">{{ group.title }}</p>
            <div v-for="row in group.rows" :key="row.id" class="rl-lab__settings-row">
              <div class="rl-lab__settings-row-main">
                <span class="rl-lab__settings-row-label">{{ row.label }}</span>
                <span v-if="row.description" class="rl-lab__settings-row-desc">{{ row.description }}</span>
              </div>
              <div class="rl-lab__settings-row-side">
                <button
                  v-if="row.resettable"
                  type="button"
                  class="rl-lab__settings-reset"
                  :aria-label="`恢复默认：${row.label}`"
                  @click="onSettingsReset({ sectionId: settingsActive, rowId: row.id })"
                >
                  恢复默认
                </button>
                <ReSwitch
                  v-if="row.control === 'switch'"
                  :model-value="row.value === true"
                  @update:model-value="(value: string | number | boolean) => onSettingsRow({ sectionId: settingsActive, rowId: row.id, value: value === true })"
                />
                <ReInputNumber
                  v-else-if="row.control === 'number'"
                  :model-value="Number(row.value)"
                  :min="row.min"
                  :max="row.max"
                  :step="row.step"
                  size="small"
                  :aria-label="row.label"
                   @update:model-value="(value: number | null | undefined) => onSettingsRow({ sectionId: settingsActive, rowId: row.id, value: Number(value ?? 0) })"
                />
              </div>
            </div>
          </div>
        </section>
      </div>
    </ReDialog>

    <!-- 右键菜单：编辑器 / 文件树行 / 已打开文件列表（统一用 ReContextMenu 的 text 变体，样式对齐参考图） -->
    <ReContextMenu ref="editorMenu" :items="editorMenuItems" variant="text" :min-width="228" @select="onEditorMenuCommand" />
    <ReContextMenu ref="treeMenu" :items="treeMenuItems" variant="text" :min-width="212" @select="onTreeMenuCommand" />
    <ReContextMenu ref="openedMenu" :items="openedMenuItems" variant="text" :min-width="180" @select="onOpenedMenuCommand" />

    <!-- 重命名 / 新建文件 -->
    <ReDialog v-model="renameOpen" :title="renaming ? '重命名' : '新建文件'" width="360px">
      <ReInput v-model="renameValue" size="small" :placeholder="renaming ? '新名称' : '文件名（如 demo.java）'" aria-label="名称" @keydown.enter.prevent="confirmRename" />
      <template #footer>
        <ReButton @click="renameOpen = false">取消</ReButton>
        <ReButton type="primary" @click="confirmRename">确定</ReButton>
      </template>
    </ReDialog>

    <!-- 书签列表（编辑器右键「列出书签」） -->
    <ReQuickPick ref="bookmarkPicker" :items="bookmarkItems" :width="320" :searchable="false" placeholder="书签" @select="onBookmarkPick" />

    <!-- 快速打开（Ctrl+P）：已打开页签 + 文件树里未打开的叶子 -->
    <ReQuickPick
      ref="quickOpen"
      :items="quickItems"
      :width="420"
      placeholder="按名称打开页签或文件"
      @select="onQuickPick"
    />

    <!-- 状态栏菜单（行尾/编码/缩进/语言）：锚定打开，选中即回写 -->
    <ReQuickPick
      ref="statusPicker"
      :items="statusMenuItems"
      :width="220"
      :searchable="false"
      placeholder="选择"
      @select="onStatusMenuPick"
    />

    <!-- 分支选择：状态栏点击经 Popover 锚定打开（定位/翻转/外部关闭由组件处理） -->
    <ReQuickPick
      ref="branchPicker"
      :items="branchItems"
      :groups="branchGroups"
      :actions="branchActions"
      placement="top"
      actions-placement="top"
      placeholder="搜索或新建分支"
      :width="320"
      @select="onBranchSelect"
      @action="onBranchAction"
    >
      <template #footer>
        <span class="rl-lab__branch-foot">主工作树 · 分支 ↑17</span>
      </template>
    </ReQuickPick>
  </div>
</template>

<style scoped>
.rl-lab {
  display: flex;
  flex-direction: column;
  height: calc(100dvh - 96px);
  min-height: 520px;
  padding: 0;
  background: var(--ws-frame, var(--bg-fill));
}

/* ReLayout 自身 height:100%，在列里弹性填充；岛式外壳（灰窗框 + 双白卡）由组件本体提供，这里不再压平 */
.rl-lab > :deep(.re-layout) {
  flex: 1 1 auto;
  height: auto;
  min-height: 0;
  overflow: hidden;
  background: var(--ws-frame, var(--bg-fill));
  border-radius: 0;
}

.rl-lab__dirty {
  color: var(--text-tertiary);
  font-size: 11.5px;
  white-space: nowrap;
}

.rl-lab__status {
  background: transparent;
  border-top: 0;
}

.rl-lab__status-path {
  overflow: hidden;
  color: var(--ws-text-muted, var(--text-secondary));
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rl-lab__status-cursor {
  flex: none;
  margin-left: 16px;
  color: var(--ws-text-dim, var(--text-tertiary));
  font-size: 12px;
  white-space: nowrap;
}

.rl-lab__status-ico {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  margin-left: 16px;
  color: var(--ws-text-muted, var(--text-secondary));
}

.rl-lab__branch-foot {
  padding-right: 2px;
  color: var(--text-tertiary);
  font-size: 11.5px;
  white-space: nowrap;
}

/* 侧栏顶行内容：左侧折叠按钮 + 右侧视图胶囊，两者同一行（容器在 ReLayout 的 #sidebar-head） */
.rl-lab__switcher-row {
  display: flex;
  align-items: center;
  flex: 1;
  gap: 6px;
  min-width: 0;
}

.rl-lab__switcher {
  margin-left: auto;
}

/* 侧栏收起时页签条左端的「展开侧栏」按钮（不占额外一行） */
.rl-lab__tab-toggle {
  flex: none;
  margin-right: 2px;
}

/* 参考图：折叠按钮是浅底圆角方块（不是裸图标），与右侧胶囊同一视觉重量 */
.rl-lab__switcher-row :deep(.rs-btn.rl-lab__sidebar-toggle) {
  width: 28px;
  min-width: 28px;
  height: 28px;
  color: var(--ws-text, var(--text-primary));
  background: var(--ws-segment-track, var(--ws-group-bg, var(--bg-fill)));
  border-radius: 8px;
}

.rl-lab__switcher-row :deep(.rs-btn.rl-lab__sidebar-toggle:hover) {
  background: var(--ws-hover, var(--bg-hover));
}

.rl-lab__tb-slot {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.rl-lab__tb-slot--left {
  flex: none;
}

.rl-lab__tab-notice {
  overflow: hidden;
  flex: 0 1 auto;
  min-width: 0;
  color: var(--ws-text-muted, var(--text-tertiary));
  font-size: 11.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rl-lab__tab-toast {
  position: fixed;
  right: 16px;
  bottom: 40px;
  z-index: 3000;
  max-width: 420px;
  padding: 8px 12px;
  overflow: hidden;
  color: var(--ws-text, var(--text-primary));
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
  background: var(--ws-popup, var(--bg-container));
  border: 1px solid var(--ws-separator, var(--border-default));
  border-radius: 8px;
  box-shadow: var(--shadow-lg, 0 10px 28px rgba(0, 0, 0, 0.2));
}

.rl-lab__title-hint {
  color: var(--text-tertiary);
  font-size: 11.5px;
}

.rl-lab__spacer {
  flex: 1;
  min-width: 0;
}

/* 资源管理器行：图标 + 文本 + 修改标记 */
.rl-lab__row {
  display: flex;
  align-items: center;
  height: 20px;
  gap: 6px;
  min-width: 0;
  flex: 1;
  flex-wrap: nowrap;
  white-space: nowrap;
}

.rl-lab__row-icon {
  flex: none;
  color: var(--text-tertiary);
}

.rl-lab__row-icon.is-folder,
.rl-lab__row-icon.is-root {
  color: var(--brand-500);
}

.rl-lab__row-label {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  line-height: 20px;
}

.rl-lab__row-mark {
  flex: none;
  margin-left: auto;
  padding-right: 6px;
  color: var(--status-warning, var(--el-color-warning));
  font-size: 11px;
}

.rl-lab__outline-icon {
  flex: none;
  color: var(--ws-syntax-function, var(--brand-600, var(--brand-500)));
}

.rl-lab__outline-icon.is-kind-method {
  color: var(--ws-syntax-property, var(--brand-500));
}

/* 配置浮层：锚定状态栏按钮上方弹出，不居中 */
.rl-lab__config-pop {
  position: fixed;
  z-index: 2900;
  padding: 10px 12px 12px;
  background: var(--ws-popup, var(--bg-container));
  border: 1px solid var(--ws-separator, var(--border-default));
  border-radius: 10px;
  box-shadow: var(--shadow-lg, 0 12px 32px rgba(0, 0, 0, 0.22));
}

.rl-lab__config-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
  color: var(--ws-text, var(--text-primary));
  font-size: 13px;
  font-weight: 600;
}

.rl-lab__config-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 2px 0 0;
}

.rl-lab__config-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  color: var(--ws-text, var(--text-primary));
  font-size: 13px;
}

.rl-lab__font-range {
  width: 160px;
  accent-color: var(--ws-accent, var(--brand-500));
}

/* 编辑区由 ReLayoutMapCode 提供（行号 + 代码 + 右侧缩略图），这里只占满高度 */
.rl-lab__editor {
  height: 100%;
  min-height: 0;
}

/* ---------- 已打开文件列表（sidebar 顶部，VS Code 的 OPEN EDITORS） ---------- */
/* ---------- 顶部胶囊（参考 Winc：侧栏图标 + 三枚视图图标） ---------- */
.rl-lab__switcher-row :deep(.re-layout-switcher) {
  padding: 2px;
  border-radius: 9px;
  background: var(--ws-segment-track, var(--ws-group-bg, var(--bg-fill)));
}

/* ---------- 两行页签：页签条高度随之加高 ---------- */
.rl-lab__layout :deep(.re-layout__tabs) {
  height: 46px;
}

/* ---------- 底部终端 ---------- */
.rl-lab__terminal {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 12px;
  font-family: var(--font-family-mono, ui-monospace, Consolas, monospace);
  font-size: 12px;
  color: var(--text-secondary);
}

.rl-lab__terminal-line {
  margin: 0;
  white-space: pre;
}

.rl-lab__terminal-line.is-dim {
  color: var(--text-tertiary);
}

/* ---------- 设置面板（左分类 + 右侧分组行） ---------- */
.rl-lab__settings {
  display: flex;
  gap: 12px;
  min-height: 460px;
  max-height: 62vh;
}

.rl-lab__settings-nav {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 168px;
  padding-right: 10px;
  border-right: 1px solid var(--border-subtle);
  overflow: auto;
}

.rl-lab__settings-nav-item {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 32px;
  padding: 0 10px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}

.rl-lab__settings-nav-item:hover {
  background: var(--ws-hover, var(--bg-hover));
}

.rl-lab__settings-nav-item.is-active {
  background: var(--ws-selected, var(--bg-elevated));
  color: var(--text-primary);
  font-weight: 600;
}

.rl-lab__settings-main {
  flex: 1 1 auto;
  min-width: 0;
  overflow: auto;
  padding-right: 4px;
}

.rl-lab__settings-title {
  margin: 2px 0 12px;
  color: var(--text-tertiary);
  font-size: 12px;
  font-weight: 500;
}

.rl-lab__settings-group + .rl-lab__settings-group {
  margin-top: 18px;
}

.rl-lab__settings-group-title {
  margin: 0 0 8px;
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 600;
}

.rl-lab__settings-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--bg-elevated, var(--bg-container));
}

.rl-lab__settings-row + .rl-lab__settings-row {
  margin-top: 6px;
}

.rl-lab__settings-row-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1 1 auto;
}

.rl-lab__settings-row-label {
  color: var(--text-primary);
  font-size: 13px;
}

.rl-lab__settings-row-desc {
  color: var(--text-tertiary);
  font-size: 11.5px;
}

.rl-lab__settings-row-side {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: none;
}

.rl-lab__settings-reset {
  border: 0;
  background: transparent;
  color: var(--brand-500);
  font-size: 12px;
  cursor: pointer;
}

.rl-lab__settings-reset:hover {
  text-decoration: underline;
}

.rl-lab__opened {
  flex: none;
  padding: 4px 6px 6px;
  border-bottom: 1px solid var(--border-subtle);
}

.rl-lab__opened-head {
  display: flex;
  align-items: center;
  gap: 4px;
  width: 100%;
  height: 22px;
  padding: 0 6px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 11px;
  letter-spacing: 0.04em;
  cursor: pointer;
}

.rl-lab__opened-head:hover {
  background: var(--ws-hover, var(--bg-hover));
}

.rl-lab__opened-count {
  margin-left: auto;
  color: var(--text-tertiary);
  font-variant-numeric: tabular-nums;
}

.rl-lab__opened-list {
  display: flex;
  flex-direction: column;
  gap: 1px;
  max-height: 168px;
  overflow: auto;
}

.rl-lab__opened-row {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  height: 24px;
  padding: 0 6px 0 22px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--text-primary);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

.rl-lab__opened-row:hover {
  background: var(--ws-hover, var(--bg-hover));
}

.rl-lab__opened-row.is-active {
  background: var(--ws-selected, var(--bg-elevated));
}

.rl-lab__opened-icon {
  flex: none;
}

.rl-lab__opened-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rl-lab__opened-dirty {
  margin-left: auto;
  color: var(--status-warning);
  font-size: 10px;
}

.rl-lab__opened-empty {
  margin: 6px 6px 2px;
  color: var(--text-tertiary);
  font-size: 11px;
}

/* 最大化（窗口按钮演示态）：盖住宿主页面，保留自己的工作区外壳 */
.rl-lab.is-maximized {
  position: fixed;
  inset: 12px;
  z-index: 60;
  border-radius: 10px;
  box-shadow: var(--shadow-lg, 0 12px 32px rgba(0, 0, 0, 0.18));
  background: var(--bg-container);
}

/* ---------- 源代码管理视图（更改 = 本会话被改脏的页签） ---------- */
.rl-lab__scm {
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding: 8px 8px 10px;
  gap: 6px;
  overflow: auto;
}

.rl-lab__scm-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px 6px 6px;
  color: var(--text-secondary);
  font-size: 11px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  border-bottom: 1px solid var(--border-subtle);
}

.rl-lab__scm-count {
  color: var(--text-tertiary);
}

.rl-lab__scm-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 24px;
  padding: 0 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-primary);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

.rl-lab__scm-row:hover {
  background: var(--ws-hover, var(--bg-hover));
}

.rl-lab__scm-badge {
  flex: none;
  width: 14px;
  color: var(--status-warning);
  font-size: 11px;
  font-weight: 600;
}

.rl-lab__scm-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rl-lab__scm-empty {
  padding: 10px 6px;
  color: var(--text-tertiary);
  font-size: 12px;
}

.rl-lab__scm-commit {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: auto;
  padding-top: 8px;
  border-top: 1px solid var(--border-subtle);
}

.rl-lab__scm-commit .re-input,
.rl-lab__scm-commit :deep(.rm-input-wrap),
.rl-lab__scm-commit :deep(.el-input) {
  flex: 1 1 auto;
  min-width: 0;
}

.rl-lab__editors {
  display: flex;
  height: 100%;
  min-height: 0;
}

.rl-lab__editors.is-split-row {
  flex-direction: row;
}

.rl-lab__editors.is-split-column {
  flex-direction: column;
}

.rl-lab__editors .rl-lab__editor {
  flex: 1 1 0;
  min-width: 0;
}

/* 主窗格包裹层：ReLayoutMapCode 不吃 attrs（inheritAttrs:false），比例只能挂在外层 */
.rl-lab__pane-main {
  display: flex;
  flex: 1 1 0;
  min-width: 0;
  min-height: 0;
}

/* ReLayoutMapCode 的根是 flex 子项，默认 flex:0 1 auto 会被内容宽度卡住（短文件时编辑区只占一半宽度、
   缩略图浮在代码右缘）。显式让它撑满窗格，缩略图才会贴编辑区右缘。 */
.rl-lab__pane-main > :deep(.re-layout-map),
.rl-lab__split-pane > :deep(.re-layout-map) {
  flex: 1 1 auto;
  min-width: 0;
}

.rl-lab__split-pane {
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  border-left: 1px solid var(--ws-separator, var(--border-default));
}

/* 分屏分隔条：横向时是 4px 竖条，纵向时是 4px 横条；悬停/拖动显品牌色 */
.rl-lab__split-resizer {
  position: relative;
  flex: none;
  width: 4px;
  cursor: col-resize;
  background: transparent;
  touch-action: none;
}

.rl-lab__split-resizer::after {
  content: "";
  position: absolute;
  inset: 0 1px;
  background: transparent;
  transition: background var(--duration-fast, 0.12s) ease;
}

.rl-lab__split-resizer:hover::after,
.rl-lab__split-resizer.is-dragging::after {
  background: var(--ws-accent, var(--brand-500));
}

.rl-lab__editors.is-split-column .rl-lab__split-resizer {
  width: auto;
  height: 4px;
  cursor: row-resize;
}

.rl-lab__editors.is-split-column .rl-lab__split-resizer::after {
  inset: 1px 0;
}

.rl-lab__editors.is-split-column .rl-lab__split-pane {
  border-top: 1px solid var(--ws-separator, var(--border-default));
  border-left: 0;
}

.rl-lab__split-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex: none;
  height: 28px;
  padding: 0 4px 0 12px;
  color: var(--ws-text-muted, var(--text-secondary));
  font-size: 12px;
  background: var(--ws-card, var(--bg-fill));
  border-bottom: 1px solid var(--ws-separator, var(--border-default));
}

.rl-lab__split-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rl-lab__editor--split {
  flex: 1 1 0;
}
</style>
