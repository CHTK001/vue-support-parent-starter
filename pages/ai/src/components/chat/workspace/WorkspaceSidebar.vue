<template>
    <div class="workspace-sidebar h-full flex flex-col relative">
        <!-- 顶部工具栏：资源管理器按钮 + 浏览器标签 + 窗口控制 -->
        <div
            class="flex items-center h-11 drag-region shrink-0 border-b border-gray-100 dark:border-[var(--el-border-color-lighter)]">
            <!-- 工作区 / 预览区 / Git / 终端 切换按钮 -->
            <div class="ml-1 shrink-0 no-drag flex items-center gap-0.5 mr-1">
                <LTooltip :content="t('chat.workspace.workspaceArea')" placement="bottom">
                  <button ref="workspaceBtnRef" class="seg-btn"
                      :class="{ active: !isPreviewMode && sidePanel === 'files' }" @click="showFileTree"
                      @mouseenter="showTreePanel" @mouseleave="hideTreePanel">
                      <el-icon :size="20">
                          <Folder16Regular />
                      </el-icon>
                  </button>
                </LTooltip>
                <LTooltip :content="t('chat.workspace.previewArea')" placement="bottom">
                  <button class="seg-btn" :class="{ active: isPreviewMode }" :disabled="!props.sessionId"
                      @click="enterPreviewMode">
                      <el-icon :size="20">
                          <Window16Regular />
                      </el-icon>
                  </button>
                </LTooltip>
                <LTooltip :content="t('chat.workspace.gitArea')" placement="bottom">
                  <button class="seg-btn" :class="{ active: sidePanel === 'git' }" :disabled="!props.sessionId"
                      @click="showGitPanel">
                      <el-icon :size="20">
                          <Share />
                      </el-icon>
                  </button>
                </LTooltip>
                <LTooltip :content="t('chat.workspace.terminalArea')" placement="bottom">
                  <button class="seg-btn" :class="{ active: sidePanel === 'terminal' }" :disabled="!props.sessionId"
                      @click="showTerminalPanel">
                      <el-icon :size="20">
                          <Monitor />
                      </el-icon>
                  </button>
                </LTooltip>
                <LTooltip :content="t('chat.workspace.capability.title')" placement="bottom">
                  <button class="seg-btn" :class="{ active: sidePanel === 'capability' }" :disabled="!props.sessionId"
                      @click="showCapabilityPanel">
                      <el-icon :size="20">
                          <Cpu />
                      </el-icon>
                  </button>
                </LTooltip>
            </div>

            <!-- 标签 + 新建按钮容器（预览模式且有标签时显示） -->
            <div ref="tabBarRef" v-if="isPreviewMode && tabs.length > 0"
                class="flex items-center gap-0.5 min-w-0 overflow-x-auto no-drag browser-tabs-scroll"
                @wheel="onTabBarWheel">
                <!-- 统一标签（文件 + 浏览器，按创建顺序，可拖拽排序） -->
                <div v-for="(tab, index) in tabs" :key="tab.key" class="browser-tab"
                    :class="{ active: activeTabKey === tab.key }"
                    :title="tab.type === 'file' ? tab.name : (tab.title || t('chat.workspace.unnamedWindow'))" draggable="true"
                    @click="onTabClick(tab)" @dblclick="onTabDblClick(tab)"
                    @dragstart="onTabDragStart(index, $event)"
                    @dragover.prevent="onTabDragOver(index)" @drop.prevent="onTabDrop(index)" @dragend="onTabDragEnd">
                    <!-- 文件图标 -->
                    <img v-if="tab.type === 'file'" :src="getFileIcon(tab.name!)" class="tab-favicon" alt="" />
                    <!-- 浏览器图标 -->
                    <template v-else>
                        <img v-if="tab.favicon" :src="tab.favicon" class="tab-favicon" alt=""
                            @error="onFaviconImageError($event, tab)" />
                        <span v-else class="tab-globe">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                                stroke-width="2">
                                <circle cx="12" cy="12" r="10" />
                                <path
                                    d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
                            </svg>
                        </span>
                    </template>
                    <span class="tab-title" :class="{ 'is-preview': tab.isPreview }">{{
                        truncateTabTitle(tab.type === 'file' ? tab.name! : (tab.title || t('chat.workspace.newWindow')))
                        }}</span>
                    <span class="tab-close"
                        @click.stop="closeTab(tab)">
                        <el-icon size="10">
                            <Close />
                        </el-icon>
                    </span>
                </div>

                <!-- 新建标签按钮：进入预览模式并取消当前选中（显示空状态页） -->
                <LTooltip :content="t('chat.workspace.newTab')" placement="bottom">
                    <button class="sidebar-tool-btn no-drag" :disabled="!props.sessionId" @click="deselectAllTabs">
                        <el-icon size="14">
                            <Plus />
                        </el-icon>
                    </button>
                </LTooltip>
            </div>

            <!-- 弹性占位（拖拽区域） -->
            <div class="flex-1"></div>

            <!-- 全屏按钮 -->
            <LTooltip :content="layoutStore.workspaceFullscreen ? t('chat.workspace.exitFullscreen') : t('chat.workspace.fullscreen')" placement="bottom">
                <button class="sidebar-tool-btn no-drag" @click="layoutStore.toggleWorkspaceFullscreen()">
                    <el-icon :size="16">
                        <FullScreenMaximize16Regular v-if="!layoutStore.workspaceFullscreen" />
                        <ArrowMinimize16Regular v-else />
                    </el-icon>
                </button>
            </LTooltip>

            <!-- 窗口控制按钮（仅 Electron） -->
            <WindowControls v-if="isElectron" class="no-drag" />
        </div>
        <!-- 目录树（预览时隐藏，v-show 保留 DOM） -->
        <div :class="treeContainerClass" :style="isPreviewMode && !treePhase1Hide ? treePanelStyle : {}"
            v-show="(isPreviewMode || sidePanel === 'files') && !searchActive" @mouseenter="showTreePanel" @mouseleave="hideTreePanel">
            <!-- 浏览器窗口列表（仅 Electron 环境，资源管理器模式下显示） -->
            <SessionBrowserWindowList v-if="isElectron && browserStore.sessionWebviews.length > 0"
                v-show="!isPreviewMode" :session-id="props.sessionId"
                @activate="handleBrowserWindowActivate" @close="handleBrowserWindowClose"
                @create="createNewBrowserWindow" />
            <div v-if="isElectron && browserStore.sessionWebviews.length > 0" v-show="!isPreviewMode"
                class="border-b border-gray-100 dark:border-[var(--el-border-color-lighter)] mx-4 mt-3"></div>
            <!-- 待办事项列表 -->
            <SessionTodoList v-show="!isPreviewMode" :session-id="props.sessionId" />
            <!-- 头部 -->
            <div class="shrink-0 flex items-center justify-between px-2  py-3 ">
                <h3 class="text-sm font-normal text-gray-500 dark:text-[var(--el-text-color-secondary)] whitespace-nowrap mx-2">
                    {{ t('chat.workspace.workingDir') }}</h3>
                <div class="flex items-center gap-0 shrink-0">
                    <!-- 打开文件夹按钮（仅 Electron 环境） -->
                    <LTooltip v-if="isElectron" :content="t('chat.workspace.openInFileManager')" placement="bottom">
                        <ReButton class="workspace-tool-btn" text @click="openInFileManager">
                            <el-icon size="15">
                                <WindowsExplorer />
                            </el-icon>
                        </ReButton>
                    </LTooltip>
                    <!-- 以 VSCode 打开工作目录（仅 Electron 环境） -->
                    <LTooltip v-if="isElectron" :content="t('chat.workspace.openInVSCode')" placement="bottom">
                        <ReButton class="workspace-tool-btn" text @click="openWorkspaceInVSCode">
                            <el-icon size="15">
                                <VsCode />
                            </el-icon>
                        </ReButton>
                    </LTooltip>
                    <!-- 新建：文件/目录合并成一个「+」入口，头部不再一长串图标 -->
                    <ReDropdown v-if="!isPreviewMode" trigger="click" placement="bottom-end" :disabled="!sessionId"
                        @command="handleCreateCommand">
                        <ReButton class="workspace-tool-btn" text :disabled="!sessionId"
                            :title="t('chat.workspace.newEntry')" :aria-label="t('chat.workspace.newEntry')">
                            <el-icon size="15">
                                <Plus />
                            </el-icon>
                        </ReButton>
                        <template #dropdown>
                            <ReDropdownMenu>
                                <ReDropdownItem command="file">{{ t('chat.workspace.newFile') }}</ReDropdownItem>
                                <ReDropdownItem command="folder">{{ t('chat.workspace.newFolder') }}</ReDropdownItem>
                            </ReDropdownMenu>
                        </template>
                    </ReDropdown>
                    <!-- 显示/隐藏隐藏文件（.git、node_modules 等默认不上树） -->
                    <LTooltip :content="showHidden ? t('chat.workspace.hideHidden') : t('chat.workspace.showHidden')" placement="bottom">
                        <ReButton class="workspace-tool-btn" text
                            :aria-label="showHidden ? t('chat.workspace.hideHidden') : t('chat.workspace.showHidden')"
                            :aria-pressed="showHidden" @click="showHidden = !showHidden">
                            <el-icon size="15">
                                <Hide v-if="showHidden" />
                                <View v-else />
                            </el-icon>
                        </ReButton>
                    </LTooltip>
                    <!-- 刷新按钮 -->
                    <LTooltip :content="t('chat.workspace.refresh')" placement="bottom">
                        <ReButton class="workspace-tool-btn" text :aria-label="t('chat.workspace.refresh')"
                            @click="refreshTree" :loading="isLoading">
                            <el-icon size="15">
                                <Refresh />
                            </el-icon>
                        </ReButton>
                    </LTooltip>
                </div>
            </div>

            <!-- 文件名搜索：树是懒加载的，前端只能过滤已展开的部分，所以走后端有界递归 -->
            <div v-if="!isPreviewMode" class="shrink-0 px-3 pb-2">
                <el-input v-model="searchKeyword" size="small" clearable class="workspace-search"
                    :placeholder="t('chat.workspace.searchPlaceholder')" @input="onSearchInput" @clear="clearSearch">
                    <template #prefix>
                        <el-icon :size="13">
                            <Search />
                        </el-icon>
                    </template>
                </el-input>
            </div>

            <!-- 目录树内容 -->
            <div class="flex-1 overflow-auto min-w-0">
                <div v-if="!treeData.length" class="text-center py-12 text-gray-400 dark:text-[var(--el-text-color-secondary)] text-xs p-2">
                    {{ t('chat.workspace.noFiles') }}
                </div>

                <WorkspaceTree v-else :nodes="treeData" :show-hidden="showHidden" :selected-path="selectedNodePath" :loading-paths="loadingPaths"
                    :on-load="(node: WorkspaceNode) => handleTreeNodeToggle(node, true)" @select="handleTreeNodeSelect"
                    @toggle="handleTreeNodeExpandToggle" @contextmenu="handleContextMenu" />
            </div>
        </div>

        <!-- 搜索结果（按文件名递归搜索，点一条直接开预览） -->
        <div v-if="!isPreviewMode && searchActive" class="flex-1 overflow-auto min-w-0 px-2 pb-2">
            <div v-if="searchLoading" class="py-6 text-center text-xs text-gray-400 dark:text-[var(--el-text-color-secondary)]">
                {{ t('chat.workspace.searching') }}
            </div>
            <div v-else-if="!searchResults.length"
                class="py-6 text-center text-xs text-gray-400 dark:text-[var(--el-text-color-secondary)]">
                {{ t('chat.workspace.searchEmpty') }}
            </div>
            <ul v-else class="search-result-list">
                <li v-for="item in searchResults" :key="item.path" class="search-result" :title="item.path"
                    role="button" tabindex="0" @click="openSearchResult(item)"
                    @keydown.enter.prevent="openSearchResult(item)">
                    <img :src="getFileIcon(item.name)" class="search-result__icon" alt="" />
                    <span class="search-result__name">{{ item.name }}</span>
                    <span class="search-result__dir">{{ item.relativePath }}</span>
                </li>
            </ul>
        </div>

        <!-- Git 变更面板（资源管理器模式下，替代目录树占位） -->
        <GitPanel v-if="props.sessionId && !isPreviewMode && sidePanel === 'git'" class="flex-1 min-h-0"
            :session-id="props.sessionId" />

        <!-- 工作区终端面板（资源管理器模式下，替代目录树占位） -->
        <TerminalPanel v-if="props.sessionId && !isPreviewMode && sidePanel === 'terminal'" class="flex-1 min-h-0"
            :session-id="props.sessionId" />

        <!-- 会话能力面板：服务器信息 / 权限自测 / 角色子代理调用 -->
        <SessionCapabilityPanel v-if="props.sessionId && !isPreviewMode && sidePanel === 'capability'"
            class="flex-1 min-h-0" :session-id="props.sessionId" />

        <!-- 浏览器窗口预览占位（webview / web iframe 实际在 MainLayout 层，此处仅空壳坐标） -->
        <BrowserPreviewPlaceholder v-if="!!browserStore.activeWindowId" v-show="isPreviewMode && !!browserStore.activeWindowId" />

        <!-- 文件预览面板（visibility:hidden 持久化，DOM 不销毁且保留滚动位置，含跨域 iframe） -->
        <template v-if="sessionId">
            <FilePreviewPanel v-for="tab in fileTabs" :key="tab.key"
                :class="{ 'panel-hidden': !(isPreviewMode && activeTabKey === tab.key && !browserStore.activeWindowId) }"
                :session-id="sessionId" :tab="tab"
                :is-active="isPreviewMode && activeTabKey === tab.key && !browserStore.activeWindowId"
                :content-version="fileChangeVersions[tab.path!] || 0"
                :workspace-path="currentWorkspacePath"
                @close="closeTab(tab)"
                @insert-to-input="emit('insert-to-input', $event)"
                @insert-snip="emit('insert-snip', $event)" />
        </template>

        <!-- 空状态页（预览模式但无激活标签时显示） -->
        <div v-if="isPreviewMode && !activeTabKey"
            class="flex flex-col items-center justify-center h-full w-full flex-1">
            <div class="text-center">
                <svg class="w-12 h-12 mx-auto mb-3 text-gray-200 dark:text-[var(--el-text-color-placeholder)]" viewBox="0 0 24 24" fill="none"
                    stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="3" y="3" width="18" height="18" rx="2" />
                    <path d="M3 9h18" />
                    <path d="M9 21V9" />
                </svg>
                <p class="text-gray-400 dark:text-[var(--el-text-color-secondary)] text-sm mb-4">{{ t('chat.workspace.noPreviewFile') }}</p>
                <div class="flex items-center gap-2 justify-center">
                    <button v-if="isElectron" class="empty-state-btn" :disabled="!props.sessionId"
                        @click="createNewBrowserWindow">
                        <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
                            stroke-linecap="round" stroke-linejoin="round">
                            <circle cx="12" cy="12" r="10" />
                            <path
                                d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
                        </svg>
                        <span>{{ t('chat.workspace.newBrowser') }}</span>
                    </button>
                    <button class="empty-state-btn" @click="showFileTree">
                        <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
                            stroke-linecap="round" stroke-linejoin="round">
                            <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                        </svg>
                        <span>{{ t('chat.workspace.selectFile') }}</span>
                    </button>
                </div>
            </div>
        </div>
    </div>

    <ContextMenu :visible="contextMenu.visible" :x="contextMenu.x" :y="contextMenu.y" :items="contextMenuItems"
        @close="closeContextMenu" />
</template>

<script setup lang="ts">
import { message } from "@repo/core";
import { ref, computed, watch, onUnmounted, nextTick, defineAsyncComponent } from 'vue';
import { ElMessageBox } from 'element-plus';
import { useI18n } from 'vue-i18n';
import { apiService, type FileChangeEvent } from '@/services/ApiService';
import { Refresh, CopyDocument, Edit, Delete, Plus, Close, Share, Monitor, DocumentAdd, FolderAdd, Search, View, Hide, Cpu } from '@element-plus/icons-vue';
import { Folder16Regular, Window16Regular, ArrowMinimize16Regular, FullScreenMaximize16Regular } from '@vicons/fluent';
import { VsCode, WindowsExplorer } from '@/components/icons';
import { getFileIcon } from '@/composables/useFileIcon';
import ContextMenu, { type ContextMenuItem } from '@/components/ui/ContextMenu.vue';
import LTooltip from '@/components/ui/LTooltip.vue';
import FilePreviewPanel from './FilePreviewPanel.vue';
import SessionBrowserWindowList from './SessionBrowserWindowList.vue';
import SessionTodoList from './SessionTodoList.vue';
import WorkspaceTree from './WorkspaceTree.vue';
import GitPanel from './GitPanel.vue';
import TerminalPanel from './TerminalPanel.vue';
// 能力面板按需加载：侧栏首屏不为它支付同步解析成本
const SessionCapabilityPanel = defineAsyncComponent(() => import('./SessionCapabilityPanel.vue'));
import BrowserPreviewPlaceholder from './BrowserPreviewPlaceholder.vue';
import { useBrowserWebviewStore } from '@/stores/browserWebview';
import { useLayoutStore } from '@/stores/layout';
import { useTabStore } from '@/stores/tab';
import { useWorkspaceStore } from '@/stores/workspace';
import { usePreviewTabCache, type UnifiedTab } from '@/composables/usePreviewTabCache';
import type { WorkspaceNode } from './WorkspaceTree.vue';
import WindowControls from '@/components/WindowControls.vue';
import { ReDropdown, ReDropdownMenu, ReDropdownItem } from '@repo/ui/re-kit';
import ReButton from '@repo/ui/re-button';

const props = defineProps<{
    sessionId: string | null;
}>();

const { t } = useI18n();

const emit = defineEmits<{
    'insert-to-input': [path: string];
    'insert-snip': [data: import('@/components/chat/workspace/FilePreviewPanel.vue').SnipData];
}>();

const treeData = ref<WorkspaceNode[]>([]);
const isLoading = ref(false);
const currentWorkspacePath = ref<string | null>(null);
// 树节点高亮路径：从 activeTabKey 派生，与预览标签选中自动对齐
const selectedNodePath = computed(() => {
    const key = tabStore.activeTabKey;
    if (key?.startsWith('file:')) return key.slice(5);
    return '';
});

// 文件变更版本号（SSE 事件递增，驱动 FilePreviewPanel 重载）
const fileChangeVersions = ref<Record<string, number>>({});

// 文件标签列表（用于 v-for 渲染 FilePreviewPanel）
const fileTabs = computed(() => tabStore.tabs.filter(t => t.type === 'file'));

// 正在加载子节点的目录路径集合
const loadingPaths = ref<Set<string>>(new Set());

// ── 隐藏文件与搜索 ──

/** 是否显示 .git / node_modules 这类默认不上树的节点 */
const showHidden = ref(false);

/** 搜索关键字 */
const searchKeyword = ref('');
/** 搜索中 */
const searchLoading = ref(false);
/** 搜索结果（后端有界递归，只返回文件名匹配的文件） */
const searchResults = ref<Array<{ name: string; path: string; relativePath: string; size: number }>>([]);
/** 关键字非空即进入搜索结果态，目录树暂时让位 */
const searchActive = computed(() => searchKeyword.value.trim().length > 0);
let searchTimer: ReturnType<typeof setTimeout> | null = null;
/** 请求序号：先发后到的旧结果直接丢弃 */
let searchSeq = 0;

/** 输入防抖：连续敲字时只在停手 300ms 后发一次请求 */
function onSearchInput(): void {
    if (searchTimer) {
        clearTimeout(searchTimer);
    }
    searchTimer = setTimeout(() => {
        searchTimer = null;
        void runSearch(searchKeyword.value);
    }, 300);
}

/** 执行搜索（keyword 为空时清空结果） */
async function runSearch(keyword: string): Promise<void> {
    const needle = (keyword || '').trim();
    if (!needle) {
        clearSearch();
        return;
    }
    if (!props.sessionId) return;
    const seq = ++searchSeq;
    searchLoading.value = true;
    try {
        const response = await apiService.searchWorkspaceFiles(props.sessionId, needle, 50);
        if (seq !== searchSeq) return;
        searchResults.value = response.items || [];
    } catch (error: any) {
        if (seq !== searchSeq) return;
        console.error('[WorkspaceSidebar] 搜索失败:', error);
        searchResults.value = [];
        message.error(t('chat.workspace.searchFailed'));
    } finally {
        if (seq === searchSeq) {
            searchLoading.value = false;
        }
    }
}

/** 清空搜索（清空按钮 / 切换会话时调用） */
function clearSearch(): void {
    searchSeq++;
    searchKeyword.value = '';
    searchResults.value = [];
    searchLoading.value = false;
}

/** 点搜索结果：按普通文件打开预览 */
function openSearchResult(item: { name: string; path: string; size: number }): void {
    void handleFileSelect({ name: item.name, path: item.path, isDirectory: false, size: item.size }, false);
}

/** 头部「+」下拉的命令分发 */
function handleCreateCommand(command: string | number | object): void {
    void handleCreateEntry(command === 'folder');
}

// 右键菜单状态
const contextMenu = ref({
    visible: false,
    x: 0,
    y: 0,
    node: null as WorkspaceNode | null,
});

// 右键菜单项
const contextMenuItems = computed<ContextMenuItem[]>(() => {
    const items: ContextMenuItem[] = [
        {
            label: t('chat.workspace.copyFileName'),
            icon: CopyDocument,
            onClick: handleCopyFileName,
        },
        {
            label: t('chat.workspace.copyPath'),
            icon: CopyDocument,
            onClick: handleCopyFilePath,
        },
        {
            label: t('chat.workspace.addToSession'),
            icon: Plus,
            divider: true,
            onClick: handleInsertToInput,
        },
    ];
    if (isElectron) {
        items.push({
            label: t('chat.workspace.openInExplorerShort'),
            icon: WindowsExplorer,
            onClick: handleOpenInExplorer,
        });
        // 文件/目录支持以 VSCode 打开
        items.push({
            label: t('chat.workspace.openInVSCodeShort'),
            icon: VsCode,
            onClick: handleOpenInVSCode,
        });
    }
    // 目录节点额外提供「新建文件 / 新建目录」（落到该目录内）
    if (contextMenu.value.node?.isDirectory) {
        items.push({
            label: t('chat.workspace.newFile'),
            icon: DocumentAdd,
            onClick: () => handleCreateFromMenu(false),
        });
        items.push({
            label: t('chat.workspace.newFolder'),
            icon: FolderAdd,
            onClick: () => handleCreateFromMenu(true),
        });
    }
    items.push({
        label: t('chat.workspace.rename'),
        icon: Edit,
        divider: true,
        onClick: handleRename,
    });
    items.push({
        label: t('chat.workspace.delete'),
        icon: Delete,
        onClick: handleDelete,
    });
    return items;
});

// 检测是否为 Electron 环境
const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined;

// 浏览器 webview store（用于预览占位与文件预览互斥）
const browserStore = useBrowserWebviewStore();
const layoutStore = useLayoutStore();
const tabStore = useTabStore();
const workspaceStore = useWorkspaceStore();
const previewTabCache = usePreviewTabCache();

// ── 原生 HTML5 拖拽排序 ──
let dragSourceIndex = -1;
let suppressClick = false;

function onTabDragStart(index: number, e: DragEvent): void {
    dragSourceIndex = index;
    if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(index));
    }
}

function onTabDragOver(_index: number): void {
    // 只需要 preventDefault 允许 drop（已在模板 .prevent 中处理）
}

function onTabDrop(targetIndex: number): void {
    if (dragSourceIndex < 0 || dragSourceIndex === targetIndex) return;
    tabStore.reorderTab(dragSourceIndex, targetIndex)
    dragSourceIndex = -1;
}

function onTabDragEnd(): void {
    dragSourceIndex = -1;
    // 拖拽结束后短暂抑制 click，防止浏览器误触发
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 50);
}

function onTabClick(tab: UnifiedTab): void {
    if (suppressClick) return;
    tabStore.enterPreviewMode()
    tabStore.selectTab(tab.key)
}

/** 双击标签栏：临时标签提升为持久 */
function onTabDblClick(tab: UnifiedTab): void {
    if (tab.type === 'file' && tab.isPreview) {
        tabStore.promoteTab(tab.key)
    }
}

// ── 悬浮目录树面板 ──
const isPreviewMode = computed(() => tabStore.isPreviewMode);
const tabs = computed(() => tabStore.tabs);
const activeTabKey = computed(() => tabStore.activeTabKey);
/**
 * 侧栏当前面板：files=目录树，git=Git 变更，terminal=工作区终端，capability=会话能力。
 * 选择持久化到 localStorage，重挂载（切换会话/侧栏重开）后回到上次的页签。
 */
type SidePanelName = 'files' | 'git' | 'terminal' | 'capability';
const SIDE_PANEL_STORAGE_KEY = 'wsSidePanel';
const SIDE_PANEL_VALUES: SidePanelName[] = ['files', 'git', 'terminal', 'capability'];

function readStoredSidePanel(): SidePanelName {
    try {
        const stored = localStorage.getItem(SIDE_PANEL_STORAGE_KEY) as SidePanelName | null;
        if (stored && SIDE_PANEL_VALUES.includes(stored)) {
            return stored;
        }
    } catch {
        // localStorage 不可用时退回默认
    }
    return 'files';
}

const sidePanel = ref<SidePanelName>(readStoredSidePanel());

watch(sidePanel, (panel) => {
    try {
        localStorage.setItem(SIDE_PANEL_STORAGE_KEY, panel);
    } catch {
        // 忽略写入失败（隐私模式等）
    }
});
const isTreePanelVisible = ref(false);
const treeTransitionReady = ref(false);
const workspaceBtnRef = ref<HTMLElement | null>(null);
const tabBarRef = ref<HTMLElement | null>(null);
const treePanelStyle = ref<Record<string, string>>({});
let treeHideTimer: ReturnType<typeof setTimeout> | null = null;
let treeShowTimer: ReturnType<typeof setTimeout> | null = null;

const TREE_PANEL_WIDTH = 320;
const TREE_PANEL_HEIGHT = 420;
const TREE_PANEL_GAP = 4;

function updateTreePanelPosition() {
    if (!workspaceBtnRef.value) return;
    const rect = workspaceBtnRef.value.getBoundingClientRect();
    let left = rect.left - TREE_PANEL_WIDTH - TREE_PANEL_GAP;
    if (left < TREE_PANEL_GAP) left = TREE_PANEL_GAP;
    const top = rect.bottom + TREE_PANEL_GAP;
    treePanelStyle.value = {
        position: 'fixed',
        left: `${left}px`,
        top: `${top}px`,
        width: `${TREE_PANEL_WIDTH}px`,
        height: `${TREE_PANEL_HEIGHT}px`,
    };
}

// Phase 1 hide: visibility:hidden without transform/opacity to avoid compositing layer flash
const treePhase1Hide = ref(false);

const treeContainerClass = computed(() => {
    if (!isPreviewMode.value) {
        return 'h-full flex flex-col flex-1 min-h-0';
    }
    if (treePhase1Hide.value) {
        return 'tree-hidden-preview';
    }
    return [
        'tree-floating-panel',
        {
            'tree-floating-visible': isTreePanelVisible.value,
            'tree-transition-ready': treeTransitionReady.value,
        },
    ];
});

function showTreePanel() {
    if (!isPreviewMode.value) return;
    if (treeHideTimer) {
        clearTimeout(treeHideTimer);
        treeHideTimer = null;
    }
    if (isTreePanelVisible.value) return;
    if (treeShowTimer) clearTimeout(treeShowTimer);
    treeShowTimer = setTimeout(() => {
        updateTreePanelPosition();
        isTreePanelVisible.value = true;
    }, 300);
}

function hideTreePanel() {
    if (!isPreviewMode.value) return;
    if (treeShowTimer) {
        clearTimeout(treeShowTimer);
        treeShowTimer = null;
    }
    if (treeHideTimer) clearTimeout(treeHideTimer);
    treeHideTimer = setTimeout(() => {
        isTreePanelVisible.value = false;
    }, 1000);
}

watch(isPreviewMode, (preview) => {
    if (!preview) {
        isTreePanelVisible.value = false;
        treeTransitionReady.value = false;
        treePhase1Hide.value = false;
        if (treeHideTimer) {
            clearTimeout(treeHideTimer);
            treeHideTimer = null;
        }
        if (treeShowTimer) {
            clearTimeout(treeShowTimer);
            treeShowTimer = null;
        }
    } else {
        // Phase 1: 用 visibility:hidden + position:absolute 立即隐藏（无 transform/opacity，不创建合成层）
        treePhase1Hide.value = true;
        // Phase 2: 下一帧切换到 floating-panel class（此时已是 visibility:hidden，position 变化不可见）
        requestAnimationFrame(() => {
            treeTransitionReady.value = false;
            treePhase1Hide.value = false;
            // Phase 3: 再下一帧启用过渡（此时 floating-panel 已渲染，opacity:0 不会闪）
            requestAnimationFrame(() => {
                treeTransitionReady.value = true;
            });
        });
    }
});

// ── 浏览器标签操作 ──

function truncateTabTitle(title: string, maxLen = 12): string {
    return title.length <= maxLen ? title : title.substring(0, maxLen) + '...';
}

function onFaviconImageError(event: Event, tab: UnifiedTab): void {
    console.warn('[Favicon] sidebar image failed', {
        windowId: tab.windowId,
        chars: tab.favicon?.length || 0,
    })
    if (tab.windowId) {
        browserStore.updateWebview(tab.windowId, { favicon: undefined })
    }
    ;(event.target as HTMLImageElement).style.display = 'none'
}

/** 标签栏鼠标滚轮横向滚动 */
function onTabBarWheel(e: WheelEvent): void {
    if (!tabBarRef.value) return;
    const el = tabBarRef.value;
    // 仅当内容溢出时才拦截
    if (el.scrollWidth <= el.clientWidth) return;
    e.preventDefault();
    el.scrollLeft += e.deltaY;
}

/** 点击工作区按钮：退出预览模式并回到目录树 */
function showFileTree(): void {
    sidePanel.value = 'files'
    tabStore.exitPreviewMode()
}

/** 点击预览区按钮：进入预览模式 */
function enterPreviewMode(): void {
    sidePanel.value = 'files'
    tabStore.enterPreviewMode()
}

/** 点击 Git 按钮：退出预览模式并打开 Git 面板 */
function showGitPanel(): void {
    sidePanel.value = 'git'
    tabStore.exitPreviewMode()
}

/** 点击终端按钮：退出预览模式并打开终端面板 */
function showTerminalPanel(): void {
    sidePanel.value = 'terminal'
    tabStore.exitPreviewMode()
}

/** 点击能力按钮：退出预览模式并打开会话能力面板（服务器信息 / 权限自测 / 子代理） */
function showCapabilityPanel(): void {
    sidePanel.value = 'capability'
    tabStore.exitPreviewMode()
}

/** 取消所有标签选中，显示空状态页 */
function deselectAllTabs(): void {
    tabStore.enterPreviewMode()
    tabStore.selectTab(null)
}

// ── 浏览器 store 同步：由 tabStore 统一管理 ──
// 外部激活浏览器窗口时同步 activeTabKey
watch(() => browserStore.activeWindowId, () => {
    tabStore.syncActiveWindowId()
})

// 浏览器标签增删 + 元数据同步
// 使用字符串 fingerprint（基元类型，按值比较）避免 setActive 修改 isVisible 时
// map() 产生新对象引用导致 { deep: true } watch 误触发和 re-entrancy
watch(() => browserStore.sessionWebviews.map(w =>
    `${w.windowId}\0${w.title}\0${w.favicon || ''}\0${w.url}`
).join('\n'), () => {
    tabStore.syncBrowserTabs(browserStore.sessionWebviews.map(w => ({
        windowId: w.windowId, title: w.title, favicon: w.favicon, url: w.url,
    })))
})

// ── 预览标签缓存：保存当前会话状态到 localStorage ──

function savePreviewCache(): void {
    if (!props.sessionId) return;
    previewTabCache.saveSession(props.sessionId, {
        isPreviewMode: isPreviewMode.value,
        activeTabKey: tabStore.activeTabKey,
        tabs: tabStore.tabs.map(t => ({ ...t })),
    });
}

// 自动保存：当预览状态、标签列表、激活标签变化时
let isRestoring = false;
watch([isPreviewMode, () => tabStore.activeTabKey, () => tabStore.tabs], () => {
    if (!isRestoring) savePreviewCache();
}, { deep: true });

// ── 预览标签缓存：从 localStorage 恢复会话状态 ──
async function restorePreviewCache(sessionId: string): Promise<void> {
    const cached = previewTabCache.getSession(sessionId);
    if (!cached) return;

    isRestoring = true;

    try {
        // 恢复完整标签列表（保留顺序）
        tabStore.tabs = cached.tabs.map(t => ({ ...t }));

        // 过滤掉 webview 已不存在的浏览器标签（页面刷新场景）
        tabStore.tabs = tabStore.tabs.filter(tab => {
            if (tab.type === 'browser') {
                return browserStore.allWebviews.some(w => w.windowId === tab.windowId);
            }
            return true;
        });

        // 补充 store 中存在但缓存中没有的浏览器标签
        for (const wv of browserStore.sessionWebviews) {
            const key = `browser:${wv.windowId}`;
            if (!tabStore.tabs.some(t => t.key === key)) {
                tabStore.tabs.push({ type: 'browser', key, windowId: wv.windowId, title: wv.title, favicon: wv.favicon, url: wv.url });
            }
        }

        // 恢复预览模式 + 激活标签
        if (cached.isPreviewMode) {
            tabStore.enterPreviewMode()
            if (cached.activeTabKey && tabStore.tabs.some(t => t.key === cached.activeTabKey)) {
                await nextTick()
                tabStore.selectTab(cached.activeTabKey)
                // 内容加载由 FilePreviewPanel 自动处理
            } else if (tabStore.tabs.length > 0) {
                await nextTick()
                tabStore.selectTab(tabStore.tabs[0].key)
            }
        } else {
            // 非预览模式：恢复 activeTabKey 但不进入预览（通过 selectTab 确保 browserStore 同步）
            if (cached.activeTabKey && tabStore.tabs.some(t => t.key === cached.activeTabKey)) {
                tabStore.selectTab(cached.activeTabKey)
            }
        }
    } finally {
        isRestoring = false
        savePreviewCache()
    }
}

// ── 统一标签操作 ──

/** 关闭标签（统一入口） */
async function closeTab(tab: UnifiedTab): Promise<void> {
    if (tab.type === 'browser' && tab.windowId) {
        if (window.electronAPI) {
            try {
                await window.electronAPI.closeBrowserWindow(tab.windowId)
            } catch (e) {
                console.error('Failed to close browser window:', e)
            }
        }
        await nextTick()
    }
    tabStore.removeTab(tab.key)
}

/** 新建浏览器窗口：加载简约新建标签页 */
async function createNewBrowserWindow(): Promise<void> {
    if (!window.electronAPI || !props.sessionId) return;
    try {
        const result = await window.electronAPI.createBrowserWindow('about:blank', {
            sessionId: props.sessionId,
            createdBy: props.sessionId,
        });
        if (!result.success) {
            message.warning(result.error || t('chat.workspace.createWindowFailed'));
        } else if (result.window?.windowId) {
            tabStore.enterPreviewMode()
            tabStore.selectTab(`browser:${result.window.windowId}`)
        }
    } catch (e) {
        console.error('Failed to create browser window:', e);
    }
}

/** SessionBrowserWindowList 激活窗口 */
function handleBrowserWindowActivate(windowId: string): void {
    tabStore.enterPreviewMode()
    tabStore.selectTab(`browser:${windowId}`)
}

/** SessionBrowserWindowList 关闭窗口 */
function handleBrowserWindowClose(windowId: string): void {
    const key = `browser:${windowId}`;
    const tab = tabStore.tabs.find(t => t.key === key);
    if (tab) {
        void closeTab(tab);
    } else if (window.electronAPI) {
        void window.electronAPI.closeBrowserWindow(windowId);
    }
}

/**
 * 异步加载目录的子节点
 */
async function loadChildren(node: WorkspaceNode): Promise<WorkspaceNode[]> {
    if (!props.sessionId) return [];
    try {
        const response = await apiService.getWorkspaceChildren(props.sessionId, node.path);
        // 兼容后端不同返回形态；取不到时回退 tree 数据（可能只是空目录，也可能是子层接口未实现）
        const kids: any[] = (response as any)?.children || (response as any)?.data?.children || [];
        return kids.length ? kids : (findNodeByPath(treeData.value, node.path)?.children || []);
    } catch (error: any) {
        // 后端当前**没有** /workspace/children 端点（只有 /workspace/tree）→ 404 时若直接吞掉，
        // 目录展开会永远是空的（用户报障 2.1）。这里回退到已加载 tree 里同路径节点的 children。
        console.warn('[WorkspaceSidebar] children 接口不可用，回退 tree 数据:', error);
        return findNodeByPath(treeData.value, node.path)?.children || [];
        return [];
    }
}

/**
 * 展开目录时加载子节点
 */
async function handleTreeNodeToggle(node: WorkspaceNode, expanded: boolean) {
    if (!expanded || !node.isDirectory) return;

    // 标记加载中
    loadingPaths.value = new Set(loadingPaths.value).add(node.path);

    try {
        const children = await loadChildren(node);
        node.children = children;
    } finally {
        const next = new Set(loadingPaths.value);
        next.delete(node.path);
        loadingPaths.value = next;
    }
}

const expandedPaths = ref<Set<string>>(new Set());

function resetExpandedPaths() {
    expandedPaths.value = new Set();
}

function handleTreeNodeExpandToggle(node: WorkspaceNode, expanded: boolean) {
    if (expanded) {
        expandedPaths.value = new Set(expandedPaths.value).add(node.path);
    } else {
        const next = new Set(expandedPaths.value);
        next.delete(node.path);
        expandedPaths.value = next;
    }
}

/**
 * 点击文件节点选中
 */
function handleTreeNodeSelect(node: WorkspaceNode, isPreview?: boolean) {
    if (node.isDirectory) return;
    handleFileSelect(node, isPreview);
}

/**
 * 递归合并树数据，保留已加载的子节点（避免刷新时丢失懒加载的 children）
 */
function mergeTreeData(oldNodes: WorkspaceNode[], newNodes: WorkspaceNode[]): WorkspaceNode[] {
    const oldMap = new Map(oldNodes.map(n => [n.path, n]));
    return newNodes.map(newNode => {
        const old = oldMap.get(newNode.path);
        if (old?.children?.length) {
            return { ...newNode, children: mergeTreeData(old.children, newNode.children || []) };
        }
        return newNode;
    });
}

/**
 * 加载工作目录树（使用官方节流）
 */
let treeLoadGeneration = 0;

async function loadTree(force = false) {
    const sessionId = props.sessionId;
    if (!sessionId) return;

    if (isLoading.value && !force) return;

    const generation = ++treeLoadGeneration;
    isLoading.value = true;
    try {
        const response = await apiService.getWorkspaceTree(sessionId);
        if (generation !== treeLoadGeneration || sessionId !== props.sessionId) {
            return;
        }

        // 合并树数据，保留已加载的子节点和展开状态
        treeData.value = mergeTreeData(treeData.value, response.tree || []);

        // 加载工作目录路径（用于顶部工具栏显示）
        if (!currentWorkspacePath.value) {
            const path = await fetchWorkspacePath(sessionId);
            if (generation === treeLoadGeneration && sessionId === props.sessionId) {
                currentWorkspacePath.value = path;
            }
        }
    } catch (error: any) {
        if (generation === treeLoadGeneration && sessionId === props.sessionId) {
            console.error('Failed to load workspace tree:', error);
        }
    } finally {
        if (generation === treeLoadGeneration) {
            isLoading.value = false;
        }
    }
}


/**
 * 刷新树（强制立即执行）
 * 清空数据重新加载，就像新打开会话一样
 */
function refreshTree() {
    treeData.value = [];
    loadTree(true);
}

/**
 * 处理文件系统变化事件
 * 直接本地更新节点，不再请求后端 API
 */
function handleFileChange(event: FileChangeEvent) {
    // 忽略心跳消息
    if (event.type === 'heartbeat') {
        return;
    }

    if (!event.path) return;

    // 本地更新节点
    updateNodeLocal(event);
}

/**
 * 根据文件变化事件本地更新节点
 */
function updateNodeLocal(event: FileChangeEvent) {
    const normalizedPath = event.path.replace(/\\/g, '/');
    const parts = normalizedPath.split('/');
    const fileName = parts[parts.length - 1];
    const parentPath = parts.length > 1 ? parts.slice(0, -1).join('/') : '';

    // 查找父节点
    const parentNode = findNodeByPath(treeData.value, parentPath);
    if (!parentNode) {
        return;
    }

    // 如果父节点尚未加载（未展开过），忽略此次更新
    // 根目录（path 为空）始终视为已加载
    if (!parentNode.children && parentNode.path !== '') {
        return;
    }

    // 确保父节点有 children 数组
    if (!parentNode.children) {
        parentNode.children = [];
    }

    switch (event.type) {
        case 'add':
        case 'addDir':
            // 检查是否已存在
            if (parentNode.children.some(child => child.name === fileName)) {
                break;
            }
            // 创建新节点
            const newNode: WorkspaceNode = {
                name: fileName,
                path: normalizedPath,
                isDirectory: event.type === 'addDir',
                hasChildren: event.type === 'addDir',
            };
            // 直接添加到数组，Vue 响应式会自动更新视图
            parentNode.children.push(newNode);
            parentNode.children.sort((a, b) => {
                if (a.isDirectory !== b.isDirectory) {
                    return a.isDirectory ? -1 : 1;
                }
                return a.name.localeCompare(b.name);
            });
            break;

        case 'unlink':
        case 'unlinkDir': {
            // 从 children 数组中移除
            const rmIdx = parentNode.children.findIndex(child => child.name === fileName);
            if (rmIdx !== -1) {
                parentNode.children.splice(rmIdx, 1);
            }
            // 如果删除的是已打开的文件标签，关闭对应标签
            const unlinkPath = normalizedPath;
            const unlinkKey = `file:${unlinkPath}`;
            const unlinkTab = tabStore.tabs.find(t => t.key === unlinkKey);
            if (unlinkTab) {
                void closeTab(unlinkTab);
            }
            break;
        }

        case 'change':
            // 递增文件变更版本号 → FilePreviewPanel 的 watch 会处理重载
            fileChangeVersions.value = {
                ...fileChangeVersions.value,
                [normalizedPath]: (fileChangeVersions.value[normalizedPath] || 0) + 1
            }
            break;
    }
}

/**
 * 根据路径查找节点
 */
function findNodeByPath(nodes: WorkspaceNode[], path: string): WorkspaceNode | null {
    if (!path) {
        // 返回根节点（虚拟节点，包含所有根级子节点）
        return { name: '', path: '', isDirectory: true, children: nodes };
    }

    for (const node of nodes) {
        if (node.path === path) {
            return node;
        }
        if (node.children && node.children.length > 0) {
            const found = findNodeByPath(node.children, path);
            if (found) return found;
        }
    }
    return null;
}

/**
 * 处理节点右键菜单
 */
function handleContextMenu(event: MouseEvent, data: WorkspaceNode) {
    event.preventDefault();
    contextMenu.value = {
        visible: true,
        x: event.clientX,
        y: event.clientY,
        node: data,
    };
}

/**
 * 关闭右键菜单
 */
function closeContextMenu() {
    contextMenu.value.visible = false;
    contextMenu.value.node = null;
}

/**
 * 安全写入剪贴板
 */
async function writeToClipboard(text: string): Promise<void> {
    if (!text) return;

    const electronAPI = window.electronAPI;

    // 优先使用 Electron IPC 方式
    if (electronAPI?.clipboardIPC?.writeText) {
        try {
            const result = await electronAPI.clipboardIPC.writeText(text);
            if (!result.success) {
                throw new Error(result.error);
            }
            return;
        } catch (error) {
            console.warn('[Workspace] IPC 写入失败，尝试其他方式:', error);
        }
    }

    // 尝试直接调用 preload 暴露的 clipboard API
    if (electronAPI?.clipboard?.writeText) {
        try {
            electronAPI.clipboard.writeText(text);
            return;
        } catch (error) {
            console.warn('[Workspace] 直接调用失败，尝试 Web API:', error);
        }
    }

    // 回退到 Web Clipboard API
    if (navigator.clipboard && navigator.clipboard.writeText) {
        try {
            await navigator.clipboard.writeText(text);
        } catch (error) {
            console.error('[Workspace] Web Clipboard API 写入失败:', error);
            message.error(t('chat.workspace.copyFailed'));
        }
    } else {
        console.error('[Workspace] 所有剪贴板 API 都不可用');
        message.error(t('chat.workspace.copyFailed'));
    }
}

/**
 * 复制文件名
 */
async function handleCopyFileName() {
    const node = contextMenu.value.node;
    if (!node) return;

    await writeToClipboard(node.name);
    message.success(t('chat.workspace.fileNameCopied'));
    closeContextMenu();
}

/**
 * 复制路径（绝对路径）
 */
async function handleCopyFilePath() {
    const node = contextMenu.value.node;
    if (!node || !props.sessionId) return;

    try {
        // 获取工作目录绝对路径
        const response = await apiService.getWorkspacePath(props.sessionId);
        const workspacePath = response.workspacePath;
        if (!workspacePath) {
            message.error(t('chat.workspace.workspacePathError'));
            closeContextMenu();
            return;
        }

        // 拼接完整绝对路径
        const relativePath = node.path.replace(/\\/g, '/');
        const separator = workspacePath.endsWith('/') || workspacePath.endsWith('\\') || relativePath.startsWith('/') ? '' : '/';
        const fullPath = workspacePath + separator + relativePath;

        await writeToClipboard(fullPath);
        message.success(t('chat.workspace.pathCopied'));
    } catch (error: any) {
        console.error('Failed to get workspace path for copy:', error);
        message.error(t('common.copyFailed'));
    }
    closeContextMenu();
}

/**
 * 在资源管理器中打开（文件会选中，目录直接打开）
 */
async function handleOpenInExplorer() {
    const node = contextMenu.value.node;
    if (!node || !isElectron || !props.sessionId) return;

    try {
        // 获取工作目录绝对路径
        const response = await apiService.getWorkspacePath(props.sessionId);
        const workspacePath = response.workspacePath;
        if (!workspacePath) {
            message.error(t('chat.workspace.workspacePathError'));
            closeContextMenu();
            return;
        }

        // 拼接完整绝对路径
        const relativePath = node.path.replace(/\\/g, '/');
        const separator = workspacePath.endsWith('/') || workspacePath.endsWith('\\') || relativePath.startsWith('/') ? '' : '/';
        const fullPath = workspacePath + separator + relativePath;

        if (node.isDirectory) {
            // 目录：直接打开
            await window.electronAPI!.openFolder(fullPath);
        } else {
            // 文件：在资源管理器中显示并选中
            await window.electronAPI!.showItemInFolder(fullPath);
        }
    } catch (error: any) {
        console.error('Failed to open in explorer:', error);
        message.error(t('chat.workspace.openFailed'));
    }
    closeContextMenu();
}

/**
 * 将节点路径插入到聊天输入框光标处
 */
function handleInsertToInput() {
    const node = contextMenu.value.node;
    if (!node) return;
    emit('insert-to-input', node.path);
    closeContextMenu();
}

/**
 * 用 VSCode 打开文件
 */
async function handleOpenInVSCode() {
    const node = contextMenu.value.node;
    if (!node || !isElectron || !props.sessionId) return;

    try {
        const response = await apiService.getWorkspacePath(props.sessionId);
        const workspacePath = response.workspacePath;
        if (!workspacePath) {
            message.error(t('chat.workspace.workspacePathError'));
            closeContextMenu();
            return;
        }

        const relativePath = node.path.replace(/\\/g, '/');
        const separator = workspacePath.endsWith('/') || workspacePath.endsWith('\\') || relativePath.startsWith('/') ? '' : '/';
        const fullPath = workspacePath + separator + relativePath;

        await window.electronAPI!.openWithEditor(fullPath, 'vscode');
        message.success(t('chat.workspace.openedInVSCode'));
    } catch (error: any) {
        console.error('Failed to open in VSCode:', error);
        message.error(t('chat.workspace.openVSCodeFailed'));
    }
    closeContextMenu();
}

/**
 * 重命名文件/目录 - 弹出输入框
 */
async function handleRename() {
    const node = contextMenu.value.node;
    if (!node || !props.sessionId) {
        closeContextMenu();
        return;
    }

    try {
        const { value: newName } = await ElMessageBox.prompt(
            t('chat.workspace.renameTitle'),
            t('chat.workspace.rename'),
            {
                inputValue: node.name,
                inputPlaceholder: t('chat.workspace.renameInputPlaceholder'),
                confirmButtonText: t('common.ok'),
                cancelButtonText: t('common.cancel'),
                inputValidator: (val: string) => {
                    if (!val || !val.trim()) return t('chat.workspace.nameRequired');
                    if (val.includes('/') || val.includes('\\')) return t('chat.workspace.nameNoSeparator');
                    return true;
                },
            },
        );

        if (!newName || !newName.trim()) {
            closeContextMenu();
            return;
        }

        const result = await apiService.renameWorkspaceFile(
            props.sessionId,
            node.path,
            newName.trim(),
        );

        if (result.success) {
            message.success(t('chat.workspace.renameSuccess'));
            // 本地更新节点名称，避免重新加载整棵树
            const oldPath = node.path;
            node.name = newName.trim();
            if (result.newPath) {
                node.path = result.newPath;
            }
            // 更新标签中的文件路径（key 变化导致旧面板卸载、新面板挂载）
            const oldKey = `file:${oldPath}`;
            const newKey = `file:${result.newPath || oldPath}`;
            const oldTab = tabStore.tabs.find(t => t.key === oldKey);
            if (oldTab) {
                const wasActive = tabStore.activeTabKey === oldKey;
                const newExt = newName.trim().substring(newName.trim().lastIndexOf('.')).toLowerCase();
                tabStore.removeTab(oldKey);
                tabStore.addTab({
                    type: 'file', key: newKey, name: newName.trim(),
                    path: result.newPath || oldPath, extension: newExt, size: oldTab.size || 0,
                });
                if (wasActive) tabStore.selectTab(newKey);
            }
            // 清除旧路径的文件变更版本号
            delete fileChangeVersions.value[oldPath];
        }
    } catch (error: any) {
        // ElMessageBox.prompt 取消会抛异常，忽略
        if (error === 'cancel' || error === 'close') {
            closeContextMenu();
            return;
        }
        console.error('[WorkspaceSidebar] Rename failed:', error);
        message.error(error?.response?.data?.message || error.message || t('chat.workspace.renameFailed'));
    }
    closeContextMenu();
}

/**
 * 删除文件/目录 - 二次确认后执行
 */
async function handleDelete() {
    const node = contextMenu.value.node;
    if (!node || !props.sessionId) {
        closeContextMenu();
        return;
    }

    const displayName = node.name;

    try {
        await ElMessageBox.confirm(
            node.isDirectory
                ? t('chat.workspace.deleteConfirmDir', { name: displayName })
                : t('chat.workspace.deleteConfirmFile', { name: displayName }),
            t('chat.workspace.deleteConfirmTitle'),
            {
                confirmButtonText: t('chat.workspace.confirmDelete'),
                cancelButtonText: t('common.cancel'),
                type: 'warning',
                distinguishCancelAndClose: true,
            },
        );

        const result = await apiService.deleteWorkspaceFile(
            props.sessionId,
            node.path,
        );

        if (result.success) {
            message.success(t('common.deleteSuccess'));
            // 删除成功后强制刷新目录树，避免残留已删除节点
            refreshTree();
            // 如果删除的是已打开的文件标签，关闭对应标签
            const deleteTabKey = `file:${node.path}`;
            const deleteTab = tabStore.tabs.find(t => t.key === deleteTabKey);
            if (deleteTab) {
                void closeTab(deleteTab);
            }
        }
    } catch (error: any) {
        // ElMessageBox.confirm 取消会抛异常，忽略
        if (error === 'cancel' || error === 'close') {
            closeContextMenu();
            return;
        }
        console.error('[WorkspaceSidebar] Delete failed:', error);
        message.error(error?.response?.data?.message || error.message || t('chat.workspace.deleteFailed'));
    }
    closeContextMenu();
}

/**
 * 新建时的落点目录：右键目录 → 该目录；否则 → 当前打开文件所在目录；再否则 → 工作区根
 * （树为空时返回空串，交给后端按工作区根解析）。
 *
 * @param preferred 右键菜单指定的目录（可选）
 */
function resolveCreateBaseDir(preferred?: string | null): string {
    if (preferred) {
        return preferred;
    }
    const opened = selectedNodePath.value;
    if (opened) {
        const idx = Math.max(opened.lastIndexOf('/'), opened.lastIndexOf('\\'));
        return idx > 0 ? opened.slice(0, idx) : '';
    }
    const first = treeData.value[0];
    if (first?.path) {
        const idx = Math.max(first.path.lastIndexOf('/'), first.path.lastIndexOf('\\'));
        return idx > 0 ? first.path.slice(0, idx) : '';
    }
    return '';
}

/**
 * 拼接路径：沿用父目录的分隔符（Windows 树节点给的是反斜杠）。
 *
 * @param dir  父目录；空串表示工作区根
 * @param name 单级名称
 */
function joinEntryPath(dir: string, name: string): string {
    if (!dir) {
        return name;
    }
    if (dir.endsWith('/') || dir.endsWith('\\')) {
        return dir + name;
    }
    const sep = dir.includes('\\') && !dir.includes('/') ? '\\' : '/';
    return dir + sep + name;
}

/**
 * 新建完成后只刷新受影响的目录，保留其它已展开节点（整树刷新会把展开状态全丢掉）。
 *
 * @param dir 新建落点目录
 */
async function reloadCreatedDirectory(dir: string): Promise<void> {
    const node = dir ? findNodeByPath(treeData.value, dir) : null;
    if (node && node.isDirectory) {
        await handleTreeNodeToggle(node, true);
        return;
    }
    refreshTree();
}

/**
 * 新建文件/目录（侧栏头部按钮与右键菜单共用）。
 *
 * <p>可写范围由后端钉死在工作区内，前端只负责取名称并发起请求；同名已存在时后端 409，
 * 这里把原因原样提示出来，不静默覆盖。</p>
 *
 * @param directory true 建目录，false 建空文件
 * @param baseDir   指定落点目录（右键目录时传入）；省略则按当前上下文推导
 */
async function handleCreateEntry(directory: boolean, baseDir?: string | null) {
    closeContextMenu();
    if (!props.sessionId) {
        return;
    }
    const parent = resolveCreateBaseDir(baseDir);
    try {
        const { value: name } = await ElMessageBox.prompt(
            directory ? t('chat.workspace.newFolderTitle') : t('chat.workspace.newFileTitle'),
            directory ? t('chat.workspace.newFolder') : t('chat.workspace.newFile'),
            {
                inputPlaceholder: directory
                    ? t('chat.workspace.newFolderPlaceholder')
                    : t('chat.workspace.newFilePlaceholder'),
                confirmButtonText: t('common.ok'),
                cancelButtonText: t('common.cancel'),
                inputValidator: (val: string) => {
                    const trimmed = (val || '').trim();
                    if (!trimmed) return t('chat.workspace.nameRequired');
                    if (trimmed === '.' || trimmed === '..') return t('chat.workspace.nameNoSeparator');
                    if (trimmed.includes('/') || trimmed.includes('\\')) return t('chat.workspace.nameNoSeparator');
                    return true;
                },
            },
        );
        const trimmed = (name || '').trim();
        if (!trimmed) {
            return;
        }
        const result = await apiService.createWorkspaceEntry(
            props.sessionId,
            joinEntryPath(parent, trimmed),
            directory,
        );
        if (result?.success) {
            message.success(directory
                ? t('chat.workspace.createFolderSuccess', { name: result.name || trimmed })
                : t('chat.workspace.createFileSuccess', { name: result.name || trimmed }));
            await reloadCreatedDirectory(parent);
            if (!directory) {
                // 新建的空文件直接打开，省得用户再回树里找
                await handleFileSelect({
                    name: result.name || trimmed,
                    path: result.path,
                    isDirectory: false,
                    size: 0,
                } as WorkspaceNode);
            }
        }
    } catch (error: any) {
        // ElMessageBox.prompt 取消会抛异常，忽略
        if (error === 'cancel' || error === 'close') {
            return;
        }
        console.error('[WorkspaceSidebar] Create failed:', error);
        message.error(error?.response?.data?.message || error.message || t('chat.workspace.createFailed'));
    }
}

/**
 * 右键菜单里的新建：按被右键的节点决定落点。
 *
 * @param directory true 建目录，false 建文件
 */
async function handleCreateFromMenu(directory: boolean) {
    const node = contextMenu.value.node;
    const base = node && node.isDirectory ? node.path : null;
    await handleCreateEntry(directory, base);
}

/**
 * 处理文件选择
 *
 * 所有文件都打开预览面板，按类型决定显示内容：
 * - 文本文件 → 通过 API 加载内容（后端限制 5MB）
 * - 图片文件（Electron）→ 拼接本地 file:// 路径，无大小限制
 * - 图片文件（非 Electron）→ 使用 rawfile URL（后端限制 20MB）
 * - 不支持格式 → 显示"此文件暂不支持预览" + Electron 打开按钮
 */
async function handleFileSelect(node: WorkspaceNode, isPreview: boolean = true) {
    if (node.isDirectory) return;
    if (!props.sessionId) return;

    const ext = node.name.substring(node.name.lastIndexOf('.')).toLowerCase();

    // 添加标签 + 选中 + 进入预览模式（内容加载由 FilePreviewPanel 自动处理）
    const tabKey = `file:${node.path}`;
    tabStore.addTab({
        type: 'file',
        key: tabKey,
        name: node.name,
        path: node.path,
        extension: ext,
        size: node.size || 0,
        isPreview,
    });
    tabStore.enterPreviewMode()
    tabStore.selectTab(tabKey)
}

/**
 * 在文件管理器中打开工作目录
 */
async function openInFileManager() {
    if (!props.sessionId || !isElectron) return;

    try {
        const response = await apiService.getWorkspacePath(props.sessionId);
        if (response.workspacePath && window.electronAPI) {
            await window.electronAPI.openFolder(response.workspacePath);
        }
    } catch (error: any) {
        console.error('Failed to open workspace folder:', error);
        message.error(t('chat.workspace.openFolderFailed'));
    }
}

/**
 * 以 VSCode 打开工作目录
 */
async function openWorkspaceInVSCode() {
    if (!props.sessionId || !isElectron) return;

    try {
        const response = await apiService.getWorkspacePath(props.sessionId);
        if (response.workspacePath && window.electronAPI) {
            await window.electronAPI.openWithEditor(response.workspacePath, 'vscode');
        }
    } catch (error: any) {
        console.error('Failed to open workspace in VSCode:', error);
        message.error(t('chat.workspace.openVSCodeFailed'));
    }
}

let unsubscribeWatcher: (() => void) | null = null;
let watchedWorkspacePath: string | null = null;

// Deduplicate concurrent getWorkspacePath requests (loadTree and watcher connect race)
let workspacePathPromise: Promise<string | null> | null = null;
let workspacePathSessionId: string | null = null;

async function fetchWorkspacePath(sessionId: string): Promise<string | null> {
    if (workspacePathPromise && workspacePathSessionId === sessionId) {
        return workspacePathPromise;
    }
    workspacePathSessionId = sessionId;
    workspacePathPromise = apiService.getWorkspacePath(sessionId)
        .then(resp => resp.workspacePath || null)
        .catch(() => null)
        .finally(() => {
            workspacePathPromise = null;
            workspacePathSessionId = null;
        });
    return workspacePathPromise;
}

async function handleWorkspaceWatcherConnected(sessionId: string) {
    if (sessionId !== props.sessionId) return;

    try {
        const nextWorkspacePath = await fetchWorkspacePath(sessionId);
        if (sessionId !== props.sessionId) return;

        if (currentWorkspacePath.value === null) {
            currentWorkspacePath.value = nextWorkspacePath;
        }

        const workspaceChanged =
            watchedWorkspacePath !== null &&
            nextWorkspacePath !== watchedWorkspacePath;
        watchedWorkspacePath = nextWorkspacePath;

        if (workspaceChanged) {
            resetExpandedPaths();
            treeData.value = [];
            await loadTree(true);
        }
    } catch (error) {
        console.error('[WorkspaceSidebar] 恢复工作目录监听失败:', error);
    }
}

watch(() => props.sessionId, async (newSessionId, oldSessionId) => {
    treeLoadGeneration++;
    isLoading.value = false;

    // 会话切换或组件重新挂载时清理旧状态
    // oldSessionId 为 undefined 时是组件重新挂载（如新建会话后），tabStore 可能有上一个会话的残留
    if (newSessionId !== oldSessionId) {
        tabStore.exitPreviewMode()
        tabStore.clearAll();
        fileChangeVersions.value = {};
        watchedWorkspacePath = null;
        resetExpandedPaths();
        treeData.value = [];
        currentWorkspacePath.value = null;
        clearSearch();
        apiService.disconnectWorkspaceWatcher();
        if (unsubscribeWatcher) {
            unsubscribeWatcher();
            unsubscribeWatcher = null;
        }
    }

    if (newSessionId) {
        loadTree(true); // 会话切换时强制启动新请求

        // 先注册变化监听器，再连接并在每次自动重连后重报展开状态
        unsubscribeWatcher = apiService.onWorkspaceChange(handleFileChange);
        apiService.connectWorkspaceWatcher(newSessionId, () => {
            void handleWorkspaceWatcherConnected(newSessionId);
        });

        // 恢复预览标签状态
        await restorePreviewCache(newSessionId);
    } else {
        watchedWorkspacePath = null;
        resetExpandedPaths();
        treeData.value = [];
        apiService.disconnectWorkspaceWatcher();
        if (unsubscribeWatcher) {
            unsubscribeWatcher();
            unsubscribeWatcher = null;
        }
    }
}, { immediate: true });

/**
 * 会话的工作目录被换掉（会话页中途切项目）。
 *
 * <p>树的根、预览标签、展开状态全部属于旧目录，必须整体丢弃后按新根重载；
 * 只 loadTree 会把旧目录的节点与新目录合并成一棵不存在的树。
 * SSE 监听必须重连：后端在订阅时用当时的会话根建 watch（/workspace/events 里
 * {@code resolveSessionRoot} 只算一次），不重连就还在盯旧目录，新目录的文件改动收不到。</p>
 */
watch(() => workspaceStore.rootRevision, async () => {
    const sessionId = props.sessionId;
    if (!sessionId) return;
    treeLoadGeneration++;
    isLoading.value = false;
    tabStore.exitPreviewMode();
    tabStore.clearAll();
    fileChangeVersions.value = {};
    watchedWorkspacePath = null;
    resetExpandedPaths();
    treeData.value = [];
    currentWorkspacePath.value = null;

    // 按新根重建监听（onWorkspaceChange 的订阅是全局的，保留一份即可）
    apiService.disconnectWorkspaceWatcher();
    apiService.connectWorkspaceWatcher(sessionId, () => {
        void handleWorkspaceWatcherConnected(sessionId);
    });

    await loadTree(true);
});

onUnmounted(() => {
    watchedWorkspacePath = null;
    resetExpandedPaths();
    apiService.disconnectWorkspaceWatcher();
    if (unsubscribeWatcher) {
        unsubscribeWatcher();
        unsubscribeWatcher = null;
    }
    if (treeHideTimer) {
        clearTimeout(treeHideTimer);
        treeHideTimer = null;
    }
    if (treeShowTimer) {
        clearTimeout(treeShowTimer);
        treeShowTimer = null;
    }
    closeContextMenu();
});
</script>
<style scoped>
.workspace-sidebar {
    width: 100%;
    height: 100%;
}

/* 非激活文件预览面板：visibility:hidden 保留渲染状态（含滚动位置），不触发 display:none 的重置 */
.workspace-sidebar .panel-hidden {
    position: absolute !important;
    top: 2.75rem; /* 44px = h-11 工具栏高度，避免覆盖 drag-region */
    left: 0;
    right: 0;
    bottom: 0;
    visibility: hidden;
    pointer-events: none;
    z-index: 0;
}

.workspace-sidebar pre {
    font-family: 'Consolas', 'Monaco', 'Courier New', monospace;
}

/* 工作目录树样式 — 已迁移到 WorkspaceTreeNode.vue */

/* 工作目录工具按钮 - 纯图标无框样式 */
<style scoped>
/* ============================================================================
   令牌口径（与本应用其余已改组件统一）：
   1. 结构色由 --color-* 收敛到 refactor.css 已映射好的 --el-*。
      --color-sidebar-bg-hover / --color-sidebar-bg-active 现由 refactor.css
      的明暗两套变量块定义；src/style.css 未被 main.js 装配（仅作 markdown
      预览 iframe 的 ?raw 样式源），它的旧值不参与主应用取值。
      --el-fill-color-light / --el-fill-color 是随主题切换的填充档。
   2. 圆角、过渡统一取 --el-radius-* / --el-transition-duration-fast 令牌。
   3. 悬浮目录树面板（.tree-floating-panel）压在内容之上，投影与位移都是
      「浮起」提示，属 koi 允许的第二类；本文件其余元素一律零投影。
   ============================================================================ */
.workspace-tool-btn {
    color: var(--el-text-color-secondary);
    cursor: pointer;
    font-size: 14px;
    height: 24px;
    width: 24px;
    padding: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    transition:
        background-color var(--el-transition-duration-fast, 0.2s) ease,
        color var(--el-transition-duration-fast, 0.2s) ease;
    margin: 0 2px;
    border: none;
    background: transparent;
    /* 原值 6px → sm 档 */
    border-radius: var(--el-radius-sm, 6px);
    outline: none;
}

/* 24px 纯图标按钮，浏览器默认 outline 太弱 */
.workspace-tool-btn:focus-visible {
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--el-color-primary) 12%, transparent);
}

.workspace-tool-btn:hover {
    background: var(--el-fill-color-light);
    color: var(--el-text-color-primary);
}

.drag-region {
    -webkit-app-region: drag;
}

/* ── 搜索结果 ── */
.search-result-list {
    margin: 0;
    padding: 0;
    list-style: none;
}

.search-result {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 26px;
    padding: 0 8px;
    border-radius: var(--el-radius-xs, 4px);
    cursor: pointer;
    font-size: 13px;
    color: var(--color-text);
    outline: none;
}

.search-result:hover {
    background: var(--el-fill-color-light);
}

.search-result:focus-visible {
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--el-color-primary) 12%, transparent);
}

.search-result__icon {
    width: 16px;
    height: 16px;
    flex-shrink: 0;
}

.search-result__name {
    flex-shrink: 0;
    max-width: 55%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.search-result__dir {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    color: var(--el-text-color-secondary);
    direction: rtl;
    text-align: left;
}

.no-drag {
    -webkit-app-region: no-drag;
}

/* ── 顶部工具栏按钮 ── */
.sidebar-tool-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 4px;
    border: none;
    /* 原值 8px → md 档 */
    border-radius: var(--el-radius-md, 8px);
    background: transparent;
    cursor: pointer;
    color: var(--el-text-color-secondary);
    flex-shrink: 0;
    align-self: center;
    transition:
        background-color var(--el-transition-duration-fast, 0.2s) ease,
        color var(--el-transition-duration-fast, 0.2s) ease;
}

.sidebar-tool-btn:focus-visible {
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--el-color-primary) 12%, transparent);
}

.sidebar-tool-btn:hover:not(:disabled) {
    background: var(--el-fill-color-light);
    color: var(--el-text-color-primary);
}

.sidebar-tool-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
}

/* ── 浏览器标签 ── */
.browser-tabs-scroll {
    scrollbar-width: none;
    padding: 0 2px;
}

.browser-tabs-scroll::-webkit-scrollbar {
    display: none;
}

.browser-tab {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 1px 6px;
    height: 26px;
    min-width: 0;
    max-width: 190px;
    /* 原值 6px → sm 档 */
    border-radius: var(--el-radius-sm, 6px);
    cursor: pointer;
    flex-shrink: 0;
    transition: background-color var(--el-transition-duration-fast, 0.2s) ease;
}

.browser-tab:hover {
    background: var(--el-fill-color-light);
}

.browser-tab.active {
    background: var(--el-fill-color);
    color: var(--el-text-color-primary);
}

.tab-favicon {
    width: 14px;
    height: 14px;
    /* 原值 2px → 不在六档内，最小的 xs(4px) 会让 14px 图标变成圆点；
       2px 本身已接近方角，保留原值并在同行注明（这是本文件唯一保留的魔法圆角） */
    border-radius: 2px;
    flex-shrink: 0;
    object-fit: contain;
}

.tab-globe {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--el-text-color-secondary);
}

.tab-title {
    font-size: 13px;
    line-height: 1;
    color: var(--el-text-color-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
}

.browser-tab.active .tab-title {
    color: var(--el-text-color-primary);
    font-weight: 500;
}

/* 临时标签斜体显示 */
.browser-tab .tab-title.is-preview {
    font-style: italic;
}

.tab-close {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    /* 原值 4px → xs 档 */
    border-radius: var(--el-radius-xs, 4px);
    color: var(--el-text-color-primary);
    flex-shrink: 0;
    opacity: 0.7;
    transition:
        opacity var(--el-transition-duration-fast, 0.2s) ease,
        background-color var(--el-transition-duration-fast, 0.2s) ease,
        color var(--el-transition-duration-fast, 0.2s) ease;
}

.browser-tab:hover .tab-close,
.browser-tab.active .tab-close {
    opacity: 1;
}

/* 关闭标签是「不可撤销」动作，用危险语义色 + 同色淡底 */
.tab-close:hover {
    background: color-mix(in srgb, var(--el-color-danger) 10%, transparent);
    color: var(--el-color-danger);
}

/* ── 悬浮目录树面板（预览模式下） ── 视觉风格对齐 CustomPopover */

/* Phase 1 hide: visibility:hidden without transform/opacity to avoid compositing layer flash */
.tree-hidden-preview {
    position: absolute;
    top: 2.75rem;
    left: 0;
    right: 0;
    bottom: 0;
    visibility: hidden;
    pointer-events: none;
}

/* 悬浮目录树面板：position:fixed 压在内容之上，投影 + 位移是「浮起」提示，
   属 koi 允许的第二类投影。原来这里写死白底 + .dark 覆盖两套色，
   而 refactor.css 的 --el-bg-color / --el-border-color-lighter 已随模式切换，
   覆盖后即为多余（且 .dark 覆盖里那两行兜底在浅色下会误生效）。 */
.tree-floating-panel {
    position: fixed;
    z-index: 2000;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: var(--el-bg-color);
    border: 1px solid var(--el-border-color-lighter);
    /* 原值 12px → lg 档 */
    border-radius: var(--el-radius-lg, 12px);
    box-shadow: 0 0 16px color-mix(in srgb, var(--el-text-color-primary) 10%, transparent);
    opacity: 0;
    visibility: hidden;
    pointer-events: none;
    transform: translateY(-8px) scale(0.98);
    padding-bottom: 4px;
}

.tree-floating-panel.tree-transition-ready {
    transition:
        opacity var(--el-transition-duration-fast, 0.2s) ease,
        transform var(--el-transition-duration-fast, 0.2s) ease,
        visibility var(--el-transition-duration-fast, 0.2s) ease;
}

.tree-floating-panel.tree-floating-visible {
    opacity: 1;
    visibility: visible;
    pointer-events: auto;
    transform: translateY(0) scale(1);
}

/* ── 工作区/预览区 分段按钮 ── */
.seg-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 4px;
    border: none;
    background: transparent;
    color: var(--el-text-color-secondary);
    cursor: pointer;
    /* 原值 8px → md 档 */
    border-radius: var(--el-radius-md, 8px);
    transition:
        background-color var(--el-transition-duration-fast, 0.2s) ease,
        color var(--el-transition-duration-fast, 0.2s) ease;
    outline: none;
}

.seg-btn :deep(svg) {
    width: 20px;
    height: 20px;
}

.seg-btn:focus-visible {
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--el-color-primary) 12%, transparent);
}

.seg-btn:hover:not(:disabled) {
    background: var(--el-fill-color-light);
    color: var(--el-text-color-primary);
}

.seg-btn.active {
    background: var(--el-fill-color);
    color: var(--el-text-color-primary);
}

.seg-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
}

/* ── 空状态页按钮 ── */
.empty-state-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 14px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: var(--el-radius-md, 8px);
    background: transparent;
    color: var(--el-text-color-secondary);
    cursor: pointer;
    font-size: 13px;
    transition:
        background-color var(--el-transition-duration-fast, 0.2s) ease,
        color var(--el-transition-duration-fast, 0.2s) ease,
        border-color var(--el-transition-duration-fast, 0.2s) ease;
    outline: none;
}

.empty-state-btn:focus-visible {
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--el-color-primary) 12%, transparent);
}

.empty-state-btn:hover:not(:disabled) {
    background: var(--el-fill-color-light);
    color: var(--el-text-color-primary);
    border-color: var(--el-text-color-secondary);
}

.empty-state-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
}

/* 尊重系统「减少动态效果」偏好 */
@media (prefers-reduced-motion: reduce) {
    .workspace-tool-btn,
    .sidebar-tool-btn,
    .browser-tab,
    .tab-close,
    .tree-floating-panel.tree-transition-ready,
    .seg-btn,
    .empty-state-btn {
        transition: none;
    }
    .tree-floating-panel {
        transform: none;
    }
}
</style>
