<script setup lang="ts">
/**
 * ReLayout 工作区实验室（对应 Winc / VS Code 版式）。
 *
 * <p>把「资源管理器 + 可折叠大纲面板 + 页签 + 编辑区 + 状态栏」拼成一块真实工作区，
 * 用于目视核对 ReLayout 的分栏、页签、折叠面板与 ReTree 的 compact 树样式。
 * 数据全部是本地演示数据，不触达任何接口。</p>
 */
import { computed, ref } from 'vue'
import ReLayout from '@repo/ui/re-layout'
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
import ReIcon from '@repo/ui/re-icon'
import ReButton from '@repo/ui/re-button'
import ReSwitch from '@repo/ui/re-switch'
import ReDialog from '@repo/ui/re-dialog'
import type { ReLayoutTab } from '@repo/ui/re-layout'
import type { ReTreeItem } from '@repo/ui/re-tree'

/* ---------- 页签 ---------- */

const tabs = ref<ReLayoutTab[]>([
  { id: 'pom', label: '.flattened-pom.xml', icon: 'Document', closable: true },
  { id: 'java', label: 'DebeziumPolledDirectory.java', icon: 'Document', closable: true },
  { id: 'arch', label: '架构图.md', icon: 'Document' },
  { id: 'readme', label: 'README.md', icon: 'Document', dirty: true, closable: true },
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

function onTabCommand(payload: { command: string; tabId: string }): void {
  // 拆分 / 复制路径等命令在实验室里没有真实落点，只做可观测的演示
  console.log('[ReLayoutTabs]', payload.command, payload.tabId)
}

function closeTab(id: string): void {
  const index = tabs.value.findIndex((tab) => tab.id === id)
  if (index < 0) return
  tabs.value = tabs.value.filter((tab) => tab.id !== id)
  if (activeTab.value === id) activeTab.value = tabs.value[Math.max(0, index - 1)]?.id ?? ''
}

/* ---------- 文件树 ---------- */

const fileTree: ReLayoutTreeNode[] = [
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
]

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
    ],
  },
]

const outlineRef = ref<InstanceType<typeof ReTree> | null>(null)

/* ---------- 文件树选中 → 打开页签 ---------- */

/** 当前选中的文件节点 */
const activeFileId = ref('dir1')

function onFileSelect(node: ReLayoutTreeNode): void {
  if (node.kind === 'folder' || node.kind === 'root') return
  const id = `file:${node.id}`
  if (!tabs.value.some((tab) => tab.id === id)) {
    tabs.value = [...tabs.value, { id, label: node.label, icon: 'Document', closable: true }]
  }
  activeTab.value = id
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

function maskMatches(fileLabel: string, include: string, exclude: string): boolean {
  const toRegExp = (mask: string): RegExp | null => {
    if (!mask.trim()) return null
    const escaped = mask.trim().replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')
    return new RegExp(`^${escaped}$`)
  }
  const inc = toRegExp(include)
  const exc = toRegExp(exclude)
  if (inc && !inc.test(fileLabel)) return false
  if (exc && exc.test(fileLabel)) return false
  return true
}

const searchFiles = computed(() => {
  if (!maskMatches('DebeziumPolledDirectory.java', searchInclude.value, searchExclude.value)) return []
  const pattern = buildSearchPattern(searchQuery.value)
  if (!pattern) return []
  const matches: { line: number; text: string; start: number; length: number }[] = []
  codeLines.value.forEach((text, index) => {
    pattern.lastIndex = 0
    let hit: RegExpExecArray | null
    while ((hit = pattern.exec(text)) !== null) {
      matches.push({ line: index + 1, text, start: hit.index, length: hit[0].length })
      if (hit[0].length === 0) pattern.lastIndex += 1
    }
  })
  const visible = matches.filter((m) => !dismissedMatches.value.has(`${m.line}:${m.start}:${m.text}`))
  return visible.length ? [{ id: 'demo-java', label: 'DebeziumPolledDirectory.java', icon: 'Coin', matches: visible }] : []
})

function replaceInLine(line: number, start: number, length: number, replacement: string): void {
  const text = codeLines.value[line - 1]
  if (text === undefined) return
  const next = [...codeLines.value]
  next[line - 1] = text.slice(0, start) + replacement + text.slice(start + length)
  codeLines.value = next
}

const activeColumn = ref(1)

function onSearchPick(_file: unknown, match: { line: number; start?: number }): void {
  activeLine.value = match.line
  activeColumn.value = (match.start ?? 0) + 1
}

function onSearchDismiss(_file: unknown, match: { line: number; start?: number; text: string }): void {
  const next = new Set(dismissedMatches.value)
  next.add(`${match.line}:${match.start ?? 0}:${match.text}`)
  dismissedMatches.value = next
}

function onSearchReplace(_file: unknown, match: { line: number; start?: number; length?: number }): void {
  replaceInLine(match.line, match.start ?? 0, match.length ?? searchQuery.value.trim().length, searchReplace.value)
}

function onSearchReplaceAll(): void {
  const pattern = buildSearchPattern(searchQuery.value)
  if (!pattern) return
  const replacement = searchReplace.value
  codeLines.value = codeLines.value.map((text) => text.replace(pattern, replacement))
  dismissedMatches.value = new Set()
}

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
const configOpen = ref(false)
const bigFile = ref(false)
const editorFontSize = ref(12)
const editorLineHeight = computed(() => Math.round(editorFontSize.value * 20 / 13))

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
    codeLines.value = [...generated, ...extra]
    activeLine.value = 2500
    activeColumn.value = 1
  } else {
    codeLines.value = [...baseCodeLines]
    activeLine.value = 53
    activeColumn.value = 1
  }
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
const statusLanguage = ref('XML')
const statusTime = ref('15:19')

function onStatusSelect(key: string, event: MouseEvent): void {
  const anchor = event.currentTarget instanceof HTMLElement ? event.currentTarget : null
  if (!anchor) return
  if (key === 'branch' || key === 'workspace') {
    branchPicker.value?.open(anchor)
    return
  }
  if (key === 'eol') {
    statusEol.value = statusEol.value === 'CRLF' ? 'LF' : 'CRLF'
    return
  }
  if (key === 'encoding') {
    statusEncoding.value = statusEncoding.value === 'UTF-8' ? 'GBK' : 'UTF-8'
    return
  }
  if (key === 'indent') {
    statusIndent.value = statusIndent.value === '空格: 4' ? 'Tab' : '空格: 4'
    return
  }
  if (key === 'language') {
    statusLanguage.value = statusLanguage.value === 'XML' ? 'Java' : 'XML'
    return
  }
  if (key === 'time') {
    statusTime.value = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date())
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
  <div class="rl-lab">
    <ReLayout
      v-model="activeTab"
      v-model:panel-collapsed="panelCollapsed"
      class="rl-lab__layout"
      title="utils-support-parent-starter"
      icon="Folder"
      storage-key="lab.re-layout.v1"
      :tabs="tabs"
      :sidebar-width="300"
      :right-min="360"
      panel-title="大纲"
      @close="closeTab"
    >
      <template #toolbar>
        <div class="rl-lab__switcher-row">
          <span class="rl-lab__tb-slot rl-lab__tb-slot--left">
            <ReButton layout="square" size="mini" icon="Menu" tip="侧栏开关" aria-label="侧栏开关" />
            <ReLayoutSwitcher
              v-model="sidebarView"
              :items="[
                { id: 'files', icon: 'Files', title: '文件' },
                { id: 'search', icon: 'Search', title: '搜索' },
                { id: 'git', icon: 'Share', title: '源代码管理', badge: true },
              ]"
            >
              <template #actions>
                <span class="rl-lab__spacer" />
              </template>
            </ReLayoutSwitcher>
          </span>
          <span class="rl-lab__spacer" />
          <span class="rl-lab__tb-slot rl-lab__tb-slot--right" aria-hidden="true" />
        </div>
      </template>

      <template #tabs="{ tabs: layoutTabs }">
        <ReLayoutTabs
          :tabs="layoutTabs"
          :model-value="activeTab"
          @update:model-value="(id: string) => (activeTab = id)"
          @close="closeTab"
          @close-many="closeMany"
          @add="onAddTab"
          @command="onTabCommand"
        />
      </template>
      <template #explorer-actions>
        <ReButton layout="square" size="mini" icon="Setting" tip="配置" aria-label="打开配置" @click="configOpen = true" />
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
          @pick="onSearchPick"
          @dismiss="onSearchDismiss"
          @replace="onSearchReplace"
          @replace-all="onSearchReplaceAll"
        />
        <ReLayoutTree
          v-else
          v-model="activeFileId"
          :nodes="fileTree"
          :keyword="fileKeyword"
          :indent="16"
          current-file-id="dir1"
          @select="onFileSelect"
        />
      </template>

      <template #panel-actions>
        <ReButton layout="square" size="mini" icon="FullScreen" tip="全部展开大纲" aria-label="全部展开大纲" @click="outlineRef?.expandAll?.()" />
      </template>

      <template #panel>
        <ReTree
          ref="outlineRef"
          :data="outlineTree"
          node-key="id"
          :props="{ label: 'label', children: 'children' }"
          density="compact"
          default-expand-all
        >
          <template #label="{ node }">
            <span class="rl-lab__row">
              <ReIcon
                :name="node.kind === 'class' ? 'Connection' : 'Coin'"
                :size="12"
                class="rl-lab__outline-icon"
                :class="{ 'is-kind-method': node.kind !== 'class' }"
              />
              <span class="rl-lab__row-label">{{ node.label }}</span>
            </span>
          </template>
        </ReTree>
      </template>

      <ReLayoutMapCode
        class="rl-lab__editor"
        :lines="codeLines"
        :active-line="activeLine"
        :active-column="activeColumn"
        :font-size="editorFontSize"
        :line-height="editorLineHeight"
        @update:active-line="(line: number) => (activeLine = line)"
        @update:active-column="(column: number) => (activeColumn = column)"
      />

      <template #status-left>
        <span class="rl-lab__status-path" :title="statusPath">{{ statusPath }}</span>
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
            <ReButton layout="square" size="mini" icon="Setting" tip="配置" aria-label="打开配置" @click.stop="configOpen = true" />
          </template>
        </ReLayoutStatusBar>
      </template>
    </ReLayout>

    <ReDialog v-model="configOpen" title="工作区配置" width="520px">
      <template #default>
        <div class="rl-lab__config-body">
          <label class="rl-lab__config-row">
            <span>大文件（5000 行窗口化）</span>
            <ReSwitch :model-value="bigFile" @update:model-value="(value: string | number | boolean) => onBigFileChange(value === true)" />
          </label>
          <label class="rl-lab__config-row">
            <span>编辑区字号 {{ editorFontSize }}px</span>
            <input
              v-model.number="editorFontSize"
              class="rl-lab__font-range"
              type="range"
              min="11"
              max="18"
              step="1"
              aria-label="编辑区字号"
            />
          </label>
        </div>
      </template>
    </ReDialog>

    <!-- 分支选择：状态栏点击经 Popover 锚定打开（定位/翻转/外部关闭由组件处理） -->
    <ReQuickPick
      ref="branchPicker"
      :items="branchItems"
      :groups="branchGroups"
      :actions="branchActions"
      placement="top"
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

/* 顶部一条：左侧开关 + 视图切换，右侧空槽（窗口按钮属宿主壳，不在实验室里另造一排） */
.rl-lab__switcher-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px 0 8px;
}

.rl-lab__tb-slot {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.rl-lab__tb-slot--right {
  min-width: 1px;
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
  gap: 0;
  min-width: 0;
  flex: 1;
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
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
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

/* 配置入口在顶部配置钮，设置项进配置页，不占编辑区上方一行 */
.rl-lab__config-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 8px 4px;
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
</style>
