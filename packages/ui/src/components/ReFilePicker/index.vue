<template>
  <ReDialog
    v-model="dialogVisible"
    layout="bare"
    width="min(1080px, 96vw)"
    :close-on-click-modal="false"
    append-to-body
    destroy-on-close
    class="re-file-picker"
  >
    <div
      ref="rootRef"
      class="rfp"
      :class="{ 'rfp--plain': !bordered }"
      tabindex="-1"
      @keydown="onKeydown"
      @contextmenu="onContextMenu"
    >
      <!-- 自带标题条（bare 布局下 ReDialog 不渲染 header），关闭即 v-model=false -->
      <div class="rfp__titlebar">
        <span class="rfp__title">{{ dialogTitle }}</span>
        <button
          type="button"
          class="rfp__close"
          title="关闭"
          aria-label="关闭"
          @click="dialogVisible = false"
        >
          <el-icon :size="16"><Close /></el-icon>
        </button>
      </div>

      <FilePickerToolbar
        v-model="searchText"
        :breadcrumb="breadcrumb"
        :loading="loading"
        :can-back="history.length > 0"
        @back="goBack"
        @refresh="refreshAll"
        @navigate="navigateTo"
      />

      <div class="rfp__body">
        <template v-if="!sidebarCollapsed">
          <FilePickerSidebar
            :nodes="treeNodes"
            :dirs="treeDirs"
            :current-path="currentPath"
            :width="sidebarWidth"
            @navigate="navigateTo"
          />
          <!-- 侧栏与内容区之间的拖拽手柄：命中区常驻，线与折叠按钮悬停才出现 -->
          <div class="rfp__sidebar-seam" @click="sidebarCollapsed && toggleSidebar()">
            <ResizeHandle
              direction="horizontal"
              variant="ghost"
              @resize="onSidebarResize"
              @resize-end="onSidebarResizeEnd"
            />
            <button
              type="button"
              class="rfp__sidebar-toggle"
              :title="'收起导航窗格'"
              aria-label="收起导航窗格"
              aria-expanded="true"
              @click.stop="toggleSidebar"
            >
              <el-icon :size="14"><ArrowLeft /></el-icon>
            </button>
          </div>
        </template>
        <div
          v-else
          class="rfp__sidebar-seam rfp__sidebar-seam--collapsed"
          title="展开导航窗格"
          @click="toggleSidebar"
        >
          <button
            type="button"
            class="rfp__sidebar-toggle"
            aria-label="展开导航窗格"
            aria-expanded="false"
            @click.stop="toggleSidebar"
          >
            <el-icon :size="14"><ArrowRight /></el-icon>
          </button>
        </div>

        <FilePickerColumns
          v-if="viewMode === 'columns'"
          ref="columnsRef"
          :base-path="currentPath"
          :reload-key="columnsReloadKey"
          :fetch-items="fetchItems"
          :prepare-items="prepareItems"
          :is-selected="isSelected"
          :can-select="canSelect"
          @pick="onColumnPick"
          @open="onOpen"
        />

        <FilePickerList
          v-else
          ref="listRef"
          :rows="pagedRows"
          :has-more="hasMoreRows"
          :columns="columns"
          :parent-entry="parentEntry"
          :loading="loading"
          :load-error="loadError"
          :searching="searching"
          :sort-key="sortKey"
          :sort-asc="sortAsc"
          :active-index="activeIndex"
          :is-selected="isSelected"
          :can-select="canSelect"
          :view-mode="viewMode"
          @sort="toggleSort"
          @activate="onActivate"
          @open="onOpen"
          @navigate="navigateTo"
          @move-active="onMoveActive"
          @load-more="loadMoreRows"
        >
          <template v-if="$slots.empty" #empty>
            <slot name="empty" />
          </template>
        </FilePickerList>
      </div>

      <div class="rfp__selected">
        <span class="rfp__status-count">{{ rows.length }} 个项目</span>
        <span class="rfp__selected-label">当前选择</span>
        <span class="rfp__selected-value" :title="selectedSummary">{{ selectedSummary }}</span>
        <span v-if="limit > 0" class="rfp__status-limit" :class="{ 'is-full': isLimitReached }">
          {{ selectedCount }} / {{ limit }}
        </span>
        <span v-if="limitHint" class="rfp__status-hint" role="status">{{ limitHint }}</span>
        <el-button
          v-if="selectedItems.length"
          size="small"
          text
          type="primary"
          @click="clearSelection"
        >
          清除
        </el-button>
        <el-dropdown
          v-if="viewMode !== 'details'"
          class="rfp__sort"
          trigger="click"
          @command="onSortCommand"
        >
          <button
            type="button"
            class="rfp-sort-btn"
            :title="`排序：${sortLabel}`"
            :aria-label="`排序：${sortLabel}`"
          >
            <el-icon :size="13"><Sort /></el-icon>
            <span class="rfp-sort-btn__label">{{ sortLabel }}</span>
            <span class="rfp-sort-btn__arrow">{{ sortAsc ? "↑" : "↓" }}</span>
          </button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item
                v-for="col in columns"
                :key="col.key"
                :command="col.key"
              >
                {{ col.label }}
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
        <div class="rfp__views" role="group" aria-label="查看方式">
          <button
            v-for="mode in viewModeOptions"
            :key="mode.key"
            type="button"
            class="rfp-view-btn"
            :class="{ 'is-active': viewMode === mode.key }"
            :data-view="mode.key"
            :title="mode.label"
            :aria-label="mode.label"
            :aria-pressed="viewMode === mode.key"
            @click="setViewMode(mode.key)"
          >
            <el-icon :size="15"><component :is="mode.icon" /></el-icon>
          </button>
        </div>
        <!-- 底部按钮并入状态栏：弹窗只有一条底栏，不再与 ReDialog footer 兼具 -->
        <div class="rfp__actions">
          <el-button size="small" @click="dialogVisible = false">取消</el-button>
          <el-button size="small" type="primary" :disabled="!canConfirm" @click="handleConfirm">
            {{ isDirectoryMode ? "选择该目录" : "确认选择" }}
          </el-button>
        </div>
      </div>
    </div>

    <!-- 右键菜单 / 属性 / 预览：都只在使用时进 DOM，关着时页面上没有多余可点元素 -->
    <FilePickerContextMenu
      v-model:visible="menuVisible"
      :items="menuItems"
      :x="menuX"
      :y="menuY"
      @select="onMenuSelect"
    />

    <FilePickerPropertiesDialog v-model="propsVisible" :item="menuItem" :path="currentPath" />

    <FilePickerPreviewDialog
      v-model="previewVisible"
      :item="previewItem"
      :src="previewSrc"
      :loading="previewLoading"
      :error="previewError"
    >
      <template v-if="$slots.preview" #default="previewSlotProps">
        <slot name="preview" v-bind="previewSlotProps" />
      </template>
    </FilePickerPreviewDialog>
  </ReDialog>
</template>

<script setup lang="ts">
/**
 * ReFilePicker —— 文件 / 目录选择器。
 *
 * <p>交互与外观对齐 Windows 资源管理器的文件对话框：顶栏（后退 / 刷新 /
 * 地址栏 / 搜索）、左侧导航窗格、右侧「详细信息」列表（名称 / 修改时间 /
 * 类型 / 大小，可点表头排序）、底部状态栏，以及键盘上下选行 + 回车打开。</p>
 *
 * <p>数据来源二选一：`loader`（宿主远端接口，返回 FilePickerItem[]）或
 * `data`（本地 JSON）。逻辑在 {@link useFilePicker}，纯函数在 utils.ts，
 * 视图拆成 toolbar / sidebar / list 三个子组件。</p>
 */
import { computed, nextTick, ref, useSlots, watch, type Component } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import {
  ArrowLeft,
  ArrowRight,
  Close,
  Delete,
  Download,
  EditPen,
  FolderAdd,
  Grid,
  InfoFilled,
  List,
  Menu,
  Operation,
  Refresh,
  Sort,
  Tickets,
  Upload as UploadIcon,
  View,
} from "@element-plus/icons-vue";
import type {
  FilePickerContextMenuAction,
  FilePickerContextMenuItem,
  FilePickerContextMenuOptions,
  FilePickerItem,
  FilePickerLoader,
  FilePickerSortKey,
  FilePickerViewMode,
} from "./types";
import { FILE_PICKER_COLUMNS, toNativeAccept } from "./utils";
import { useFilePicker } from "./composables/useFilePicker";
import FilePickerToolbar from "./components/FilePickerToolbar.vue";
import FilePickerSidebar from "./components/FilePickerSidebar.vue";
import FilePickerList from "./components/FilePickerList.vue";
import FilePickerColumns from "./components/FilePickerColumns.vue";
import FilePickerContextMenu from "./components/FilePickerContextMenu.vue";
import FilePickerPropertiesDialog from "./components/FilePickerPropertiesDialog.vue";
import FilePickerPreviewDialog from "./components/FilePickerPreviewDialog.vue";
import ReDialog from "../ReDialog";
import { ResizeHandle } from "../ReSplitLayout";

interface Props {
  /** 是否显示弹窗 */
  modelValue: boolean;
  /** 弹窗标题 */
  title?: string;
  /** 远端 loader：路径 → 文件/目录列表；filesystem-starter 的目录条目也需由宿主 map 成该形状 */
  loader?: FilePickerLoader;
  /** 本地 JSON 数据：FilePickerItem[] 或 { current, parent, items } */
  data?: import("./types").FilePickerData;
  /** 多选 */
  multiple?: boolean;
  /** 最多可选数量（0 = 不限）；为 1 时按单选语义「改选」 */
  limit?: number;
  /** 文件类型过滤（如 'image/*'、'.png,.jpg'、'dir,.zip'；含 `dir` 表示目录也可选） */
  accept?: string;
  /** 起始目录 */
  initialPath?: string;
  /** 目录选择模式：点击目录即选中该目录（无需进入），选择结果返回目录路径 */
  directoryMode?: boolean;
  /**
   * 右键菜单：`true`（默认）= 用默认开关（刷新 / 属性 / 预览开，其余关），
   * `false` = 关闭，对象 = 逐项开关。
   */
  contextMenu?: boolean | FilePickerContextMenuOptions;
  /** 预览地址（如 FileStorageServerFilter 的 `?preview=true` 票据通道）；给了才有「预览」 */
  previewUrl?: (item: FilePickerItem) => string | Promise<string>;
  /** 新建文件夹（宿主负责落盘；给了才有该菜单项） */
  createDir?: (dir: string, name: string) => unknown | Promise<unknown>;
  /** 重命名（宿主负责落盘；给了才有该菜单项） */
  renameItem?: (item: FilePickerItem, newName: string) => unknown | Promise<unknown>;
  /** 删除（多选时为批量；给了才有该菜单项） */
  removeItems?: (items: FilePickerItem[]) => unknown | Promise<unknown>;
  /** 上传文件到当前目录（给了才有该菜单项） */
  uploadFiles?: (dir: string, files: File[]) => unknown | Promise<unknown>;
  /** 下载（给了才有该菜单项） */
  downloadItems?: (items: FilePickerItem[]) => unknown | Promise<unknown>;
  /**
   * 初始视图：`details`（默认）/ `largeIcons` / `mediumIcons` / `smallIcons`。
   * 宿主可用 `v-model:view` 双向绑定并自行持久化；不传则组件内部记住本次打开的选择。
   */
  view?: FilePickerViewMode;
  /**
   * 是否绘制内部容器边框。ReFilePicker 自身已用 ReDialog 作外壳，
   * 内部 .rfp 再画一层边框会与 ReDialog 边框重复，故默认关闭；
   * 仅当宿主把 .rfp 脱离 ReDialog 单独渲染时才传 true。
   */
  bordered?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  title: "选择文件",
  multiple: false,
  limit: 0,
  accept: "",
  initialPath: "/",
  directoryMode: false,
  contextMenu: true,
  previewUrl: undefined,
  createDir: undefined,
  renameItem: undefined,
  removeItems: undefined,
  uploadFiles: undefined,
  downloadItems: undefined,
  view: undefined,
  bordered: false,
});

const emit = defineEmits<{
  (e: "update:modelValue", value: boolean): void;
  (e: "select", items: FilePickerItem[]): void;
  (e: "cancel"): void;
  /** 请求预览某条目（宿主也可只用 previewUrl 或 #preview 插槽） */
  (e: "preview", item: FilePickerItem): void;
  (e: "update:view", value: FilePickerViewMode): void;
}>();

const slots = useSlots();

const dialogVisible = computed({
  get: () => props.modelValue,
  set: (val) => {
    if (!val) emit("cancel");
    emit("update:modelValue", val);
  },
});

const dialogTitle = computed(() => props.title);
const isDirectoryMode = computed(() => props.directoryMode);
const columns = FILE_PICKER_COLUMNS;

/** 视图模式：默认详细列表，可切到大/中/小图标（参考 pages/filesystem 的状态栏切换） */
const viewMode = ref<FilePickerViewMode>(props.view ?? "details");
const viewModeOptions: Array<{ key: FilePickerViewMode; label: string; icon: Component }> = [
  { key: "details", label: "详细信息", icon: List },
  { key: "largeIcons", label: "大图标", icon: Grid },
  { key: "mediumIcons", label: "中图标", icon: Menu },
  { key: "smallIcons", label: "小图标", icon: Tickets },
  { key: "columns", label: "分栏", icon: Operation },
];

/** 切换视图：内部先改，再通知宿主（宿主可 v-model:view 持久化） */
const setViewMode = (mode: FilePickerViewMode): void => {
  viewMode.value = mode;
  emit("update:view", mode);
};

/* ---------- 左侧导航：折叠 + 拖拽调宽（ResizeHandle 的 bar/ghost 两种手柄） ---------- */
const SIDEBAR_WIDTH_KEY = "re-file-picker:sidebar-width";
const SIDEBAR_COLLAPSED_KEY = "re-file-picker:sidebar-collapsed";
const readStored = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw == null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
};
const sidebarCollapsed = ref<boolean>(readStored(SIDEBAR_COLLAPSED_KEY, false));
const sidebarWidth = ref<number>(readStored(SIDEBAR_WIDTH_KEY, 224));
const toggleSidebar = (): void => {
  sidebarCollapsed.value = !sidebarCollapsed.value;
  try { localStorage.setItem(SIDEBAR_COLLAPSED_KEY, JSON.stringify(sidebarCollapsed.value)); } catch { /* ignore */ }
};
const onSidebarResize = (delta: number): void => {
  sidebarWidth.value = Math.max(160, Math.min(420, sidebarWidth.value + delta));
};
const onSidebarResizeEnd = (): void => {
  try { localStorage.setItem(SIDEBAR_WIDTH_KEY, JSON.stringify(sidebarWidth.value)); } catch { /* ignore */ }
};

watch(
  () => props.view,
  (value) => {
    if (value) viewMode.value = value;
  },
);

/** 图标视图的排序入口：没有表头时用紧凑下拉显示当前列与升降序 */
const sortLabel = computed(() => columns.find((col) => col.key === sortKey.value)?.label ?? "名称");
const onSortCommand = (key: FilePickerSortKey): void => {
  toggleSort(key);
};

const rootRef = ref<HTMLElement | null>(null);
/** 列表组件实例：键盘二维导航 + DOM 焦点同步由它负责 */
const listRef = ref<{ moveActive: (direction: "up" | "down" | "left" | "right", focus?: boolean) => void } | null>(null);
/** 分栏组件实例：分栏模式下键盘导航交给它（列栈在组件内部） */
const columnsRef = ref<{ handleKey: (event: KeyboardEvent, focus?: boolean) => boolean } | null>(null);
/** 分栏栈的重载信号：刷新 / 重新打开时 +1，让分栏组件整栈重取 */
const columnsReloadKey = ref(0);

const {
  currentPath,
  loading,
  loadError,
  searchText,
  selectedItems,
  history,
  sortKey,
  sortAsc,
  activeIndex,
  breadcrumb,
  treeNodes,
  treeDirs,
  parentEntry,
  rows,
  pagedRows,
  hasMoreRows,
  loadMoreRows,
  searching,
  canConfirm,
  selectedSummary,
  selectedCount,
  limit,
  limitHint,
  canSelect,
  isLimitReached,
  fetchItems,
  prepareItems,
  load,
  refresh,
  reset,
  navigateTo,
  goBack,
  selectItem,
  selectOnly,
  openItem,
  clearSelection,
  toggleSort,
  toggleSelect,
  isSelected,
  isParentEntry,
  activateActive,
  takeSelection,
} = useFilePicker({
  loader: () => props.loader,
  data: () => props.data,
  accept: () => props.accept,
  initialPath: () => props.initialPath,
  directoryMode: () => props.directoryMode,
  multiple: () => props.multiple,
  limit: () => props.limit,
});

/* ---------- 交互 ---------- */

/** 列表组件的键盘导航回传高亮位（二维寻路在列表里按真实布局算） */
const onMoveActive = (index: number): void => {
  activeIndex.value = index;
};

/** 工具栏刷新：重载当前目录，同时让分栏栈整栈重取 */
const refreshAll = (): void => {
  columnsReloadKey.value += 1;
  refresh();
};

/**
 * 分栏视图点选：目录（可选中时）与文件统一走 selectItem。
 *
 * <p>不传 Shift —— 区间连选以「当前目录」为锚点，跨列不成立；
 * Ctrl/⌘ 加减选照常保留。</p>
 */
const onColumnPick = (item: FilePickerItem, event?: MouseEvent): void => {
  selectItem(item, event ? { ctrlKey: event.ctrlKey, metaKey: event.metaKey } : undefined);
};

/**
 * 行单击：记录键盘高亮位，再按模式选中（Ctrl/⌘ 加减选、Shift 连选，见 selectItem）。
 *
 * <p>双击的第二颗 click 不再改选：浏览器按 click → click → dblclick 派发，
 * 第二颗若在新列表上命中另一行，会把选择 / 高亮带偏；目录进入统一交给 dblclick。</p>
 */
const onActivate = (item: FilePickerItem, index: number, event?: MouseEvent): void => {
  if (event && event.detail > 1) return;
  activeIndex.value = index;
  selectItem(item, event);
};

/** 行双击 / 回车：目录进入；单选文件即确认；多选文件且有预览通道时打开预览 */
const onOpen = (item: FilePickerItem): void => {
  if (openItem(item)) {
    handleConfirm();
    return;
  }
  if (!item.isDir && hasPreview.value) void openPreview(item);
};

const handleConfirm = (): void => {
  if (!canConfirm.value) return;
  emit("select", takeSelection());
  emit("update:modelValue", false);
};

/* ---------- 右键菜单 ---------- */

/**
 * 菜单项默认开关。
 *
 * <p>默认只开「刷新 / 属性」（不动真实文件）；新建文件夹、重命名、删除、上传、
 * 下载要落盘，默认关，由宿主显式打开并且必须同时给对应回调。</p>
 */
const DEFAULT_MENU_ACTIONS: Record<FilePickerContextMenuAction, boolean> = {
  refresh: true,
  properties: true,
  preview: true,
  newFolder: false,
  rename: false,
  remove: false,
  upload: false,
  download: false,
};

const menuVisible = ref(false);
const menuX = ref(0);
const menuY = ref(0);
/** 右键目标条目；null = 当前目录空白处（作用于当前目录） */
const menuItem = ref<FilePickerItem | null>(null);

const propsVisible = ref(false);
const previewVisible = ref(false);
const previewItem = ref<FilePickerItem | null>(null);
const previewSrc = ref("");
const previewLoading = ref(false);
const previewError = ref("");

const menuEnabled = computed(() => props.contextMenu !== false);

/** 开关：默认值 + 宿主覆盖（非布尔值忽略） */
const menuActions = computed<Record<FilePickerContextMenuAction, boolean>>(() => {
  const raw = props.contextMenu;
  const overrides = raw && typeof raw === "object" ? raw : {};
  const next = { ...DEFAULT_MENU_ACTIONS };
  (Object.keys(overrides) as FilePickerContextMenuAction[]).forEach((key) => {
    const value = overrides[key];
    if (typeof value === "boolean") next[key] = value;
  });
  return next;
});

/** 预览通道：地址构造器或 `#preview` 插槽任一存在即可用 */
const hasPreview = computed(() => !!props.previewUrl || !!slots.preview);

/**
 * 按目标拼菜单项：开关打开 <b>且</b> 宿主给了对应回调（或组件自带实现）才出现，
 * 免得菜单里挂一堆点了没反应的项。
 */
const buildMenuItems = (target: FilePickerItem | null): FilePickerContextMenuItem[] => {
  const actions = menuActions.value;
  const dirTarget = !target || target.isDir;
  const list: FilePickerContextMenuItem[] = [];
  let lastGroup = -1;
  const push = (group: number, entry: FilePickerContextMenuItem): void => {
    list.push({ ...entry, divided: group > lastGroup && lastGroup >= 0 });
    lastGroup = group;
  };

  if (actions.refresh) push(0, { key: "refresh", label: "刷新", icon: Refresh });
  if (actions.preview && target && !target.isDir && hasPreview.value) {
    push(0, { key: "preview", label: "预览", icon: View });
  }
  if (actions.properties) push(0, { key: "properties", label: "属性", icon: InfoFilled });

  if (actions.newFolder && dirTarget && props.createDir) {
    push(1, { key: "newFolder", label: "新建文件夹", icon: FolderAdd });
  }
  if (actions.upload && dirTarget && props.uploadFiles) {
    push(1, { key: "upload", label: "上传文件", icon: UploadIcon });
  }

  if (actions.rename && target && props.renameItem) {
    push(2, { key: "rename", label: "重命名", icon: EditPen });
  }
  if (actions.remove && target && props.removeItems) {
    push(2, { key: "remove", label: "删除", icon: Delete });
  }
  if (actions.download && target && !target.isDir && props.downloadItems) {
    push(2, { key: "download", label: "下载", icon: Download });
  }
  return list;
};

const menuItems = computed(() => buildMenuItems(menuItem.value));

/**
 * 右键：只在菜单确实有项时才接管原生菜单。
 *
 * <p>落在条目行上时同时改选该行（资源管理器语义）；多选下右键已选中项保留整批选择，
 * 于是删除/下载天然作用于整批。空白处右键 = 以当前目录为对象。</p>
 */
const onContextMenu = (event: MouseEvent): void => {
  if (!menuEnabled.value) return;
  const rowEl = (event.target as HTMLElement | null)?.closest<HTMLElement>(".re-file-picker__item");
  const index = rowEl ? Number(rowEl.dataset.rowIndex ?? -1) : -1;
  const hovered = index >= 0 ? rows.value[index] ?? null : null;
  const target = hovered && !isParentEntry(hovered) ? hovered : null;
  if (!buildMenuItems(target).length) return;

  event.preventDefault();
  if (target) {
    activeIndex.value = index;
    // 资源管理器口径：右键已选中项保留整批选择；未选中项则改选（Ctrl/⌘ 为加选）
    if (!isSelected(target)) {
      if (event.ctrlKey || event.metaKey) toggleSelect(target);
      else selectOnly(target);
    }
  }
  menuItem.value = target;
  menuX.value = event.clientX;
  menuY.value = event.clientY;
  menuVisible.value = true;
};

/** 宿主文件操作：失败提示原文，成功后刷新当前目录 */
const runFileTask = async (task: () => unknown | Promise<unknown>, reload = true): Promise<void> => {
  try {
    await task();
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : String(err));
    return;
  }
  if (reload) await refresh();
};

/** 非法文件名字符（Windows 口径，与后端落盘规则一致） */
const NAME_PATTERN = /^(?!\s*$)[^\\/:*?"<>|]+$/;
const NAME_MESSAGE = '名称不能为空，且不能包含 \\ / : * ? " < > |';

/** ElMessageBox 输入框：取消返回 null（不把取消当异常抛给调用方） */
const askText = async (
  title: string,
  message: string,
  value = "",
): Promise<string | null> => {
  try {
    const result = await ElMessageBox.prompt(message, title, {
      confirmButtonText: "确定",
      cancelButtonText: "取消",
      inputValue: value,
      inputPattern: NAME_PATTERN,
      inputErrorMessage: NAME_MESSAGE,
      autofocus: true,
    });
    return String((result as { value?: string } | undefined)?.value ?? "").trim();
  } catch {
    return null;
  }
};

/** 操作对象：右键项已在多选里就作用整批，否则只作用它自己 */
const targetsOf = (item: FilePickerItem): FilePickerItem[] =>
  isSelected(item) && selectedItems.value.length > 1 ? [...selectedItems.value] : [item];

/** 目录级操作的落点：右键目录 = 那个目录，其余 = 当前目录 */
const dirTargetOf = (): string => (menuItem.value?.isDir ? menuItem.value.key : currentPath.value);

const onNewFolder = async (): Promise<void> => {
  const create = props.createDir;
  if (!create) return;
  const name = await askText("新建文件夹", "请输入文件夹名称");
  if (!name) return;
  const dir = dirTargetOf();
  await runFileTask(() => create(dir, name));
};

const onRename = async (item: FilePickerItem): Promise<void> => {
  const rename = props.renameItem;
  if (!rename) return;
  const name = await askText("重命名", "请输入新名称", item.name);
  if (!name || name === item.name) return;
  await runFileTask(() => rename(item, name));
};

const onRemove = async (item: FilePickerItem): Promise<void> => {
  const remove = props.removeItems;
  if (!remove) return;
  const targets = targetsOf(item);
  try {
    await ElMessageBox.confirm(
      targets.length > 1 ? `确定删除选中的 ${targets.length} 个条目？` : `确定删除「${item.name}」？`,
      "删除确认",
      {
        type: "warning",
        confirmButtonText: "删除",
        cancelButtonText: "取消",
        confirmButtonClass: "el-button--danger",
      },
    );
  } catch {
    return;
  }
  await runFileTask(() => remove(targets));
};

/**
 * 上传：临时建一个 input[type=file]（原生选择框无法用页面元素替代）。
 *
 * <p>只在点了菜单项的那一刻出现、选完/取消即移除 —— 页面上不留常驻可点元素，
 * 也不会被界面普查（clickable census）当成未分类控件。</p>
 */
const onUpload = (): void => {
  const upload = props.uploadFiles;
  if (!upload) return;
  const dir = dirTargetOf();
  const input = document.createElement("input");
  input.type = "file";
  input.multiple = true;
  const native = toNativeAccept(props.accept);
  if (native) input.accept = native;
  input.style.display = "none";
  input.onchange = () => {
    const files = Array.from(input.files ?? []);
    input.remove();
    if (files.length) void runFileTask(() => upload(dir, files));
  };
  input.oncancel = () => input.remove();
  document.body.appendChild(input);
  input.click();
};

/** 预览：地址来自宿主（如 FileStorageServerFilter 的 ?preview=true 票据通道） */
const openPreview = async (item: FilePickerItem): Promise<void> => {
  previewItem.value = item;
  previewSrc.value = "";
  previewError.value = "";
  previewLoading.value = !!props.previewUrl;
  previewVisible.value = true;
  emit("preview", item);

  const buildUrl = props.previewUrl;
  if (!buildUrl) return; // 只有 #preview 插槽：地址交给宿主自己解析
  try {
    const url = await buildUrl(item);
    previewSrc.value = typeof url === "string" ? url : "";
    if (!previewSrc.value && !slots.preview) previewError.value = "没有可用的预览地址";
  } catch (err) {
    previewError.value = err instanceof Error ? err.message : String(err);
  } finally {
    previewLoading.value = false;
  }
};

const onMenuSelect = (key: FilePickerContextMenuAction): void => {
  const item = menuItem.value;
  switch (key) {
    case "refresh":
      void refresh();
      return;
    case "properties":
      propsVisible.value = true;
      return;
    case "preview":
      if (item) void openPreview(item);
      return;
    case "newFolder":
      void onNewFolder();
      return;
    case "upload":
      onUpload();
      return;
    case "rename":
      if (item) void onRename(item);
      return;
    case "remove":
      if (item) void onRemove(item);
      return;
    case "download": {
      const download = props.downloadItems;
      if (item && download) void runFileTask(() => download(targetsOf(item)), false);
      return;
    }
  }
};

/**
 * 键盘：↑/↓/←/→ 移动高亮项（图标视图按二维方向移动，列表组件负责把焦点同步到高亮项），
 * 回车打开、退格返回上一级。
 *
 * <p>回车必须在这里统一处理：行按钮上的原生回车会触发 click，而单击目录在
 * FILE 模式下「不进入」是刻意约定，键盘用户就永远进不去目录。所以对行按钮
 * 先 preventDefault 掐掉原生 click，再按「回车 = 双击」重建语义：目录进入、
 * 文件选中（单选直接确认）。</p>
 */
const onKeydown = (event: KeyboardEvent): void => {
  const target = event.target as HTMLElement | null;
  const inField = !!target?.closest("input, textarea, [contenteditable='true']");

  // 分栏模式：列栈在组件内部，←/→ 跨列、↑/↓ 列内、回车进入/打开都交给它；
  // 退格仍是返回上一级，由这里兜底。
  if (viewMode.value === "columns") {
    if (inField) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        columnsRef.value?.handleKey(event, false);
      }
      return;
    }
    if (columnsRef.value?.handleKey(event, true)) {
      event.preventDefault();
      return;
    }
    if (event.key === "Backspace") {
      event.preventDefault();
      goBack();
    }
    return;
  }

  if (event.key === "ArrowDown") {
    event.preventDefault();
    listRef.value?.moveActive("down", !inField);
    return;
  }
  if (event.key === "ArrowUp") {
    event.preventDefault();
    listRef.value?.moveActive("up", !inField);
    return;
  }
  if (inField) return;
  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    if (viewMode.value === "details") return;
    event.preventDefault();
    listRef.value?.moveActive(event.key === "ArrowLeft" ? "left" : "right", true);
    return;
  }
  if (event.key === "Enter") {
    const rowEl = target?.closest<HTMLElement>(".re-file-picker__item");
    if (rowEl) {
      event.preventDefault();
      const index = Number(rowEl.dataset.rowIndex ?? -1);
      const item = rows.value[index];
      if (!item) return;
      if (item.isDir) {
        onOpen(item);
      } else {
        // 目录模式下文件不可选：回车不能借道 handleConfirm 把之前选中的目录确认掉
        if (!canSelect(item)) return;
        onActivate(item, index);
        if (!props.multiple) handleConfirm();
      }
      return;
    }
    // 焦点在别的按钮/链接上时由原生 click 负责；只有焦点在根/导航/列表空白处才手动激活
    if (target?.closest("button, a")) return;
    event.preventDefault();
    if (activateActive()) handleConfirm();
    return;
  }
  if (event.key === "Backspace") {
    event.preventDefault();
    goBack();
  }
};

/* ---------- 生命周期 ---------- */

watch(
  () => props.modelValue,
  async (visible) => {
    if (!visible) return;
    await reset(props.initialPath);
    activeIndex.value = -1;
    await nextTick();
    rootRef.value?.focus();
  },
  // immediate：宿主若以 modelValue=true 挂载（不受控/预置弹窗），首帧也要加载，
  // 否则列表永远停在空态（原实现只在 false→true 变化时才加载）。
  { immediate: true },
);

watch(
  () => props.data,
  () => {
    if (props.modelValue) void load();
  },
  { deep: true },
);

watch(
  () => props.initialPath,
  (path) => {
    if (props.modelValue) void reset(path);
  },
);
</script>

<style scoped>
/**
 * Windows 资源管理器风格皮肤。
 *
 * <p>颜色全部走 vue 体系 koi 令牌（换主题自动跟随），只在结构上模拟资源管理器：
 * 卡片底 / 小圆角 / 主色选中。整套 --rfp-* 令牌定义在这里，子组件通过自定义属性继承，
 * 避免各写一份颜色，也不写任何字面色值。</p>
 */
.rfp {
  --rfp-radius: var(--radius-sm);
  --rfp-radius-lg: var(--radius-md);
  --rfp-chrome: var(--bg-fill);
  --rfp-surface: var(--bg-container); /* 卡片底：koi card 令牌 */
  --rfp-head: var(--bg-hover);
  --rfp-border: var(--border-subtle);
  --rfp-text: var(--text-primary);
  --rfp-text-weak: var(--text-secondary);
  --rfp-accent: var(--brand-500);
  --rfp-hover: color-mix(in srgb, var(--brand-500) 10%, transparent);
  --rfp-select-bg: color-mix(in srgb, var(--brand-500) 16%, transparent);
  --rfp-select-border: color-mix(in srgb, var(--brand-500) 45%, transparent);
  --rfp-folder: var(--status-warning);
  /* 轻科技派生令牌：都从主色 mix 出来，换主题色自动跟随，不写死色值 */
  --rfp-hair: color-mix(in srgb, var(--rfp-accent) 18%, transparent);
  --rfp-glow: color-mix(in srgb, var(--rfp-accent) 22%, transparent);
  --rfp-accent-soft: color-mix(in srgb, var(--rfp-accent) 9%, transparent);
  --rfp-mono: var(--font-mono, ui-monospace, "SFMono-Regular", "JetBrains Mono", Menlo, Consolas, monospace);

  display: flex;
  flex-direction: column;
  flex: 1;
  height: 100%;
  min-height: clamp(360px, 62vh, 560px);
  border: 1px solid color-mix(in srgb, var(--rfp-accent) 12%, var(--rfp-border));
  border-radius: var(--rfp-radius-lg);
  background: var(--rfp-surface);
  overflow: hidden;
  outline: none;
}

.rfp:focus-visible {
  border-color: var(--rfp-accent);
  box-shadow: 0 0 0 2px var(--rfp-select-bg);
}

/* 嵌进 ReDialog 等已有边框的容器：去掉自身边框/圆角，避免两层边框叠加 */
.rfp--plain {
  border: none;
  border-radius: 0;
}
.rfp--plain:focus-visible {
  border-color: transparent;
  box-shadow: none;
}

/* 自带标题条（bare 布局下替代 ReDialog header）：与弹窗边框同宽、下沿发丝线 */
.rfp__titlebar {
  flex-shrink: 0;
  min-height: 46px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 18px;
  border-bottom: 1px solid color-mix(in srgb, var(--rfp-accent) 16%, var(--rfp-border));
}
.rfp__title {
  font-weight: 600;
  font-size: 14px;
  letter-spacing: 0.01em;
  color: var(--rfp-text);
}
.rfp__close {
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: var(--rfp-radius);
  background: transparent;
  color: var(--rfp-text-weak);
  cursor: pointer;
}
.rfp__close:hover {
  background: var(--rfp-hover);
  color: var(--rfp-accent);
}
.rfp__close:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring, inset 0 0 0 2px var(--rfp-accent));
}

/* 底部按钮并入状态栏：右对齐，与状态信息同一行 */
.rfp__actions {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-left: 8px;
  padding-left: 12px;
  border-left: 1px solid var(--rfp-border);
}

.rfp__body {
  flex: 1;
  min-height: 0;
  display: flex;
}

/* 导航窗格分隔线：5px 命中区常驻，视觉线与折叠按钮只在悬停时出现 */
.rfp__sidebar-seam {
  position: relative;
  z-index: 12;
  flex: 0 0 5px;
  width: 5px;
  cursor: col-resize;
}
.rfp__sidebar-seam :deep(.resize-handle) {
  width: 5px;
  height: 100%;
}
.rfp__sidebar-seam :deep(.resize-handle.variant-ghost::before) {
  opacity: 0;
}
.rfp__sidebar-seam:hover :deep(.resize-handle.variant-ghost::before),
.rfp__sidebar-seam :has(.resize-handle.active) :deep(.resize-handle.variant-ghost::before) {
  opacity: 1;
}

/* 折叠按钮：悬停分隔线时显示，按钮本身浮在分隔线中间 */
.rfp__sidebar-toggle {
  flex-shrink: 0;
  position: absolute;
  z-index: 2;
  left: 50%;
  top: 50%;
  width: 18px;
  height: 36px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: none;
  border: 1px solid var(--rfp-border);
  border-radius: var(--rfp-radius);
  background: var(--rfp-chrome);
  color: var(--rfp-text-weak);
  cursor: pointer;
  opacity: 0;
  pointer-events: none;
  transform: translate(-50%, -50%);
  transition: opacity var(--ease-out, 0.15s), color var(--ease-out, 0.15s), background var(--ease-out, 0.15s);
}
.rfp__sidebar-seam:hover .rfp__sidebar-toggle,
.rfp__sidebar-seam:focus-within .rfp__sidebar-toggle {
  opacity: 1;
  pointer-events: auto;
}
.rfp__sidebar-toggle:hover {
  color: var(--rfp-accent);
  background: var(--rfp-hover);
}
.rfp__sidebar-toggle:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring, inset 0 0 0 2px var(--rfp-accent));
}

/* 折叠后保留窄命中线，悬停/聚焦时显示展开按钮 */
.rfp__sidebar-seam--collapsed {
  flex-basis: 5px;
  width: 5px;
  background: transparent;
}

/* 状态栏：左侧项目数，右侧当前选择（对齐资源管理器底部状态栏） */
.rfp__selected {
  flex-shrink: 0;
  min-height: 34px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border-top: 1px solid color-mix(in srgb, var(--rfp-accent) 14%, var(--rfp-border));
  background: linear-gradient(
    to bottom,
    color-mix(in srgb, var(--rfp-accent) 3%, var(--rfp-chrome)),
    var(--rfp-chrome)
  );
  color: var(--rfp-text-weak);
  font-size: 12px;
}

.rfp__status-count {
  flex-shrink: 0;
  padding: 1px 9px;
  border-radius: 999px;
  background: var(--rfp-accent-soft);
  color: var(--rfp-accent);
  font-family: var(--rfp-mono);
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}

.rfp__selected-label {
  flex-shrink: 0;
  margin-left: 8px;
  padding-left: 10px;
  border-left: 1px solid var(--rfp-border);
  color: var(--rfp-text-weak);
}

.rfp__selected-value {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--rfp-accent);
  font-weight: 600;
}

/* 视图切换（状态栏右侧）：详细信息 / 大图标 / 中图标 / 小图标 / 分栏 */
.rfp__views {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin-left: 8px;
  padding: 2px;
  border-left: 1px solid var(--rfp-border);
  padding-left: 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--rfp-text) 6%, transparent);
}

.rfp-view-btn {
  width: 26px;
  height: 22px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: var(--rfp-text-weak);
  cursor: pointer;
  transition: background 0.12s, color 0.12s, box-shadow 0.12s;
}

.rfp-view-btn:hover {
  background: var(--rfp-hover);
  color: var(--rfp-accent);
}

.rfp-view-btn.is-active {
  background: var(--rfp-surface);
  color: var(--rfp-accent);
  box-shadow: 0 0 0 1px var(--rfp-hair), 0 1px 3px color-mix(in srgb, var(--rfp-accent) 18%, transparent);
}

.rfp-view-btn:focus-visible {
  outline: 2px solid var(--rfp-accent);
  outline-offset: -2px;
}

/* 图标视图的排序入口：没有表头时补一个紧凑下拉（当前列 + 升降序） */
.rfp__sort {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  margin-left: 4px;
  padding-left: 8px;
  border-left: 1px solid var(--rfp-border);
}

.rfp-sort-btn {
  height: 24px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0 9px;
  border: 1px solid color-mix(in srgb, var(--rfp-accent) 16%, transparent);
  border-radius: 999px;
  background: color-mix(in srgb, var(--rfp-accent) 5%, transparent);
  color: var(--rfp-text-weak);
  font-family: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: background 0.12s, color 0.12s, border-color 0.12s;
}

.rfp-sort-btn:hover {
  background: var(--rfp-accent-soft);
  border-color: var(--rfp-hair);
  color: var(--rfp-accent);
}

.rfp-sort-btn:focus-visible {
  outline: 2px solid var(--rfp-accent);
  outline-offset: -2px;
}

.rfp-sort-btn__arrow {
  color: var(--rfp-accent);
  font-weight: 700;
}

/* 窄弹窗优先保住项目数和视图按钮，收起次要文字 */
@media (max-width: 760px) {
  .rfp__selected-label,
  .rfp-sort-btn__label {
    display: none;
  }
}

/* 数量上限：常态灰字，到达上限变警示色 */
.rfp__status-limit {
  flex-shrink: 0;
  color: var(--rfp-text-weak);
  font-variant-numeric: tabular-nums;
}

.rfp__status-limit.is-full {
  color: var(--status-warning);
  font-weight: 600;
}

/* 到上限的瞬时提示（2.4s 自动消失） */
.rfp__status-hint {
  flex-shrink: 0;
  color: var(--status-warning);
}

.rfp__footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>

<!--
  轻科技·留白：弹窗外壳。
  非 scoped，但选择器都锚在 .re-file-picker 上，只影响本选择器自己的弹窗，
  不碰其它 el-dialog；头部加主色发丝线，底部主按钮给一点轻投影。
-->
<style>
.re-file-picker .el-dialog__header,
.el-dialog.re-file-picker .el-dialog__header {
  margin-right: 0;
  padding-bottom: 14px;
  border-bottom: 1px solid color-mix(in srgb, var(--brand-500) 16%, transparent);
}

.re-file-picker .el-dialog__title,
.el-dialog.re-file-picker .el-dialog__title {
  font-weight: 600;
  letter-spacing: 0.01em;
}

.re-file-picker .el-dialog__footer .el-button--primary,
.el-dialog.re-file-picker .el-dialog__footer .el-button--primary {
  box-shadow: 0 1px 3px color-mix(in srgb, var(--brand-500) 35%, transparent);
}
</style>
