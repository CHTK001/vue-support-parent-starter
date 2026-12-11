<script setup lang="ts">
/**
 * ReLayout 工作区实验室（对应 Winc / VS Code 版式）。
 *
 * <p>把「资源管理器 + 可折叠大纲面板 + 页签 + 编辑区 + 状态栏」拼成一块真实工作区，
 * 用于目视核对 ReLayout 的分栏、页签、折叠面板与 ReTree 的 compact 树样式。
 * 数据全部是本地演示数据，不触达任何接口。</p>
 */
import { ref } from 'vue'
import ReLayout from '@repo/ui/re-layout'
import ReLayoutSwitcher from '@repo/ui/re-layout-switcher'
import ReLayoutTabs from '@repo/ui/re-layout-tabs'
import ReLayoutStatusBar from '@repo/ui/re-layout-status-bar'
import ReTree from '@repo/ui/re-tree'
import ReInput from '@repo/ui/re-input'
import ReIcon from '@repo/ui/re-icon'
import ReButton from '@repo/ui/re-button'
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

const fileTree: ReTreeItem[] = [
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
                          { id: 'cfg1', label: 'DebeziumConnectorConfig.java', kind: 'java' },
                          { id: 'cfg2', label: 'DebeziumEnvironmentSetup.java', kind: 'java' },
                        ],
                      },
                      {
                        id: 'dir',
                        label: 'debezium / support',
                        kind: 'folder',
                        children: [
                          { id: 'dir1', label: 'DebeziumPolledDirectory.java', kind: 'java', active: true },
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

const fileTreeRef = ref<InstanceType<typeof ReTree> | null>(null)
const outlineRef = ref<InstanceType<typeof ReTree> | null>(null)

/* ---------- 会话内搜索过滤 ---------- */

const fileKeyword = ref('')

function onSearch(keyword: string): void {
  fileTreeRef.value?.filter(keyword)
}

/* ---------- 折叠面板 ---------- */

const panelCollapsed = ref(false)

function collapseOutline(): void {
  outlineRef.value?.collapseAll()
}

/* ---------- 编辑区演示内容 ---------- */

const codeLines = [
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
]

const activeLine = ref(53)

/** 状态栏路径：Windows 反斜杠在模板表达式里容易被二次转义，放脚本里 */
const statusPath = 'D:\\ch\\project\\spring-support-parent-starter\\spring-support-datapool-starter\\.flattened-pom.xml'

let tabSeed = 1
function onAddTab(): void {
  const id = `untitled-${tabSeed++}`
  tabs.value = [...tabs.value, { id, label: 'untitled', icon: 'Document', closable: true }]
  activeTab.value = id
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
      :right-min="360"
      :show-statusbar="false"
      panel-title="大纲"
      @close="closeTab"
    >
      <template #toolbar>
        <div class="rl-lab__switcher-row">
          <ReLayoutSwitcher
            v-model="sidebarView"
            :items="[
              { id: 'files', icon: 'Files', title: '资源管理器' },
              { id: 'search', icon: 'Search', title: '搜索' },
              { id: 'git', icon: 'Share', title: '源代码管理', badge: true },
            ]"
          >
            <template #actions>
              <span class="rl-lab__spacer" />
            </template>
          </ReLayoutSwitcher>
          <span class="rl-lab__title-hint">未保存</span>
          <span class="rl-lab__spacer" />
          <ReButton layout="square" size="small" icon="Minus" tip="最小化" aria-label="最小化" />
          <ReButton layout="square" size="small" icon="FullScreen" tip="最大化" aria-label="最大化" />
          <ReButton layout="square" size="small" icon="Close" tip="关闭" aria-label="关闭" />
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
        <ReButton layout="square" size="small" icon="Plus" tip="新建文件" aria-label="新建文件" />
        <ReButton layout="square" size="small" icon="FolderAdd" tip="新建文件夹" aria-label="新建文件夹" />
        <ReButton layout="square" size="small" icon="Refresh" tip="刷新" aria-label="刷新" />
        <ReButton layout="square" size="small" icon="Fold" tip="收起全部" aria-label="收起全部" @click="fileTreeRef?.collapseAll()" />
      </template>

      <template #search>
        <ReInput
          v-model="fileKeyword"
          size="small"
          placeholder="搜索文件"
          prefix-icon="Search"
          clearable
          aria-label="搜索文件"
          @update:model-value="onSearch"
        />
      </template>

      <template #sidebar>
        <ReTree
          ref="fileTreeRef"
          :data="fileTree"
          node-key="id"
          :props="{ label: 'label', children: 'children' }"
          density="compact"
          default-expand-all
          highlight-current
        >
          <template #label="{ node }">
            <span class="rl-lab__row">
              <ReIcon
                :name="node.kind === 'folder' || node.kind === 'root' ? 'Folder' : 'Document'"
                :size="14"
                class="rl-lab__row-icon"
                :class="`is-${node.kind}`"
              />
              <span class="rl-lab__row-label">{{ node.label }}</span>
              <span v-if="node.kind === 'java'" class="rl-lab__row-mark">M</span>
            </span>
          </template>
        </ReTree>
      </template>

      <template #panel-actions>
        <ReButton layout="square" size="small" icon="Fold" tip="收起大纲" aria-label="收起大纲" @click="collapseOutline" />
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
                :size="13"
                class="rl-lab__outline-icon"
              />
              <span class="rl-lab__row-label">{{ node.label }}</span>
            </span>
          </template>
        </ReTree>
      </template>

      <div class="rl-lab__editor">
        <div class="rl-lab__code" role="textbox" aria-readonly="true" aria-label="代码演示区">
          <div
            v-for="(line, index) in codeLines"
            :key="index"
            class="rl-lab__code-line"
            :class="{ 'is-active': activeLine === index + 1 }"
            @click="activeLine = index + 1"
          >
            <span class="rl-lab__code-no" aria-hidden="true">{{ index + 1 }}</span>
            <code class="rl-lab__code-text">{{ line || ' ' }}</code>
          </div>
        </div>
      </div>

    </ReLayout>

    <ReLayoutStatusBar
      class="rl-lab__status"
      :path="statusPath"
      workspace="主工作树"
      branch="master"
      :ahead="7"
      time="15:19"
      eol="CRLF"
      encoding="UTF-8"
      indent="空格: 4"
      language="XML"
      :items="[
        { id: 'lock', icon: 'Lock', title: '只读' },
        { id: 'remote', icon: 'Connection', title: '远程' },
        { id: 'terminal', icon: 'Monitor', title: '终端' },
        { id: 'settings', icon: 'Setting', title: '设置' },
      ]"
    />
  </div>
</template>

<style scoped>
.rl-lab {
  display: flex;
  flex-direction: column;
  height: calc(100dvh - 52px);
  min-height: 520px;
  padding: 0 12px 12px;
  background: var(--bg-fill);
}

/* ReLayout 自身 height:100%，在「布局 + 状态栏」的列里改成弹性填充 */
.rl-lab > :deep(.re-layout) {
  flex: 1 1 auto;
  height: auto;
  min-height: 0;
}

.rl-lab__status {
  border-radius: 0 0 8px 8px;
}

/* 侧栏顶部：视图切换胶囊 + 窗口按钮 */
.rl-lab__switcher-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px 2px;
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
  gap: 5px;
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
  color: var(--brand-600, var(--brand-500));
}

/* 编辑区：等宽代码 + 行号，当前行浅底 */
.rl-lab__editor {
  height: 100%;
  min-height: 0;
  overflow: auto;
  background: var(--bg-container);
}

.rl-lab__code {
  padding: 10px 0;
  font-family: var(--font-family-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 12.5px;
  line-height: 20px;
}

.rl-lab__code-line {
  display: flex;
  align-items: baseline;
  gap: 14px;
  padding: 0 16px 0 0;
  cursor: text;
}

.rl-lab__code-line:hover {
  background: var(--bg-hover);
}

.rl-lab__code-line.is-active {
  background: var(--bg-hover);
  box-shadow: inset 2px 0 0 var(--brand-500);
}

.rl-lab__code-no {
  flex: none;
  width: 52px;
  padding-right: 10px;
  color: var(--text-tertiary);
  text-align: right;
  user-select: none;
  font-variant-numeric: tabular-nums;
}

.rl-lab__code-text {
  white-space: pre;
  color: var(--text-primary);
}
</style>
