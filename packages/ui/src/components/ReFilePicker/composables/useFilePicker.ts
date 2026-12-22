/**
 * ReFilePicker 状态机。
 *
 * <p>把「加载目录 / 导航与历史 / 过滤排序 / 选中」从视图里拆出来：
 * index.vue 只负责 props→composable→子组件 的接线与确认事件。</p>
 */
import { computed, onBeforeUnmount, ref, watch, type ComputedRef, type Ref } from "vue";
import type {
  FilePickerData,
  FilePickerItem,
  FilePickerListResult,
  FilePickerLoader,
  FilePickerSelectModifiers,
  FilePickerSortKey,
  FilePickerTreeNode,
} from "../types";
import {
  acceptHasDir,
  breadcrumbOf,
  buildAcceptFilter,
  compareItems,
  dedupeItems,
  isRootPath,
  joinPath,
  parentPathOf,
  pathSegments,
  samePath,
  type FilePickerCrumb,
} from "../utils";

export interface UseFilePickerOptions {
  /** 远端加载器（与 data 二选一） */
  loader: () => FilePickerLoader | undefined;
  /** 本地静态数据（与 loader 二选一） */
  data: () => FilePickerData | undefined;
  /** accept 文件类型过滤串（可含 `dir`，表示目录也可选） */
  accept: () => string;
  /** 起始目录 */
  initialPath: () => string;
  /** 目录选择模式 */
  directoryMode: () => boolean;
  /** 多选 */
  multiple: () => boolean;
  /** 最多可选数量（0/undefined = 不限） */
  limit?: () => number;
}

export interface UseFilePickerReturn {
  currentPath: Ref<string>;
  items: Ref<FilePickerItem[]>;
  loading: Ref<boolean>;
  loadError: Ref<string>;
  searchText: Ref<string>;
  selectedItems: Ref<FilePickerItem[]>;
  history: Ref<string[]>;
  sortKey: Ref<FilePickerSortKey>;
  sortAsc: Ref<boolean>;
  /** 键盘导航当前行下标（-1 = 无） */
  activeIndex: Ref<number>;

  breadcrumb: ComputedRef<FilePickerCrumb[]>;
  treeNodes: ComputedRef<FilePickerTreeNode[]>;
  treeDirs: ComputedRef<FilePickerItem[]>;
  parentEntry: ComputedRef<FilePickerItem | null>;
  rows: ComputedRef<FilePickerItem[]>;
  /** 列表实际渲染的行（滚动分页切片：仅前 visibleLimit 条） */
  pagedRows: ComputedRef<FilePickerItem[]>;
  /** 是否还有未渲染的行 */
  hasMoreRows: ComputedRef<boolean>;
  /** 再加载一页（滚到底部时调用） */
  loadMoreRows: () => void;
  selectedCount: ComputedRef<number>;
  searching: ComputedRef<boolean>;
  canConfirm: ComputedRef<boolean>;
  selectedSummary: ComputedRef<string>;
  /** 选择数量上限（0 = 不限） */
  limit: ComputedRef<number>;
  /** 到达上限时的瞬时提示（空串 = 无提示） */
  limitHint: Ref<string>;
  /** 该条目当前是否可被选中（目录需要 directoryMode 或 accept 含 dir） */
  canSelect: (item: FilePickerItem) => boolean;
  /** 是否已达选择上限 */
  isLimitReached: ComputedRef<boolean>;

  /** 拉取某目录的原始条目（分栏视图按列懒加载时复用，不改当前路径 / 历史） */
  fetchItems: (path: string) => Promise<FilePickerItem[]>;
  /** 对任意条目列表套用 accept 过滤 + 搜索 + 排序（分栏视图逐列复用） */
  prepareItems: (list: FilePickerItem[]) => FilePickerItem[];

  load: (path?: string) => Promise<void>;
  refresh: () => Promise<void>;
  reset: (path: string) => Promise<void>;
  navigateTo: (path: string) => void;
  goBack: () => void;
  selectItem: (item: FilePickerItem, modifiers?: FilePickerSelectModifiers) => void;
  /** 只选中该项（右键唤起菜单时用，资源管理器语义：右键即改选） */
  selectOnly: (item: FilePickerItem) => void;
  /** 加/减选一项（Ctrl 多选用） */
  toggleSelect: (item: FilePickerItem) => void;
  /** 双击/回车；返回 true 表示单选模式下选中了文件、调用方应立刻确认 */
  openItem: (item: FilePickerItem) => boolean;
  clearSelection: () => void;
  toggleSort: (key: FilePickerSortKey) => void;
  sortArrow: (key: FilePickerSortKey) => string;
  isSelected: (item: FilePickerItem) => boolean;
  isCurrentPath: (path: string) => boolean;
  isParentEntry: (item: FilePickerItem) => boolean;
  /** 回车激活当前行；返回 true 表示已选中单个文件、视图层应立刻确认 */
  activateActive: () => boolean;
  /** 取出并清空当前选中（确认时用） */
  takeSelection: () => FilePickerItem[];
}

export function useFilePicker(options: UseFilePickerOptions): UseFilePickerReturn {
  const currentPath = ref(options.initialPath());
  const items = ref<FilePickerItem[]>([]);
  const loading = ref(false);
  const loadError = ref("");
  const searchText = ref("");
  const selectedItems = ref<FilePickerItem[]>([]);
  const history = ref<string[]>([]);
  const sortKey = ref<FilePickerSortKey>("name");
  const sortAsc = ref(true);
  const activeIndex = ref(-1);
  /** 到达选择上限的瞬时提示（空串 = 不显示） */
  const limitHint = ref("");
  /** Shift 连选的锚点（最近一次单击改选的条目） */
  const anchorKey = ref("");
  let limitHintTimer: ReturnType<typeof setTimeout> | null = null;

  onBeforeUnmount(() => {
    if (limitHintTimer) clearTimeout(limitHintTimer);
  });

  /** 请求序号：晚到的响应不许覆盖新目录（快速点目录/刷新时的竞态） */
  let loadSeq = 0;

  /**
   * 目录打开防抖时间戳。
   *
   * <p>双击在浏览器里是「click + click + dblclick」：若两次 click 里有一次落在
   * 已重新渲染的新行上，或某些设备重复派发 dblclick，就会连续进入两级目录。
   * 一次双击只允许触发一次「进入目录」，时间窗内对<b>同一目标</b>的后续 open 直接丢弃。
   * 只按时间不看目标会把「先双击 A、再很快双击 B」里的 B 误伤，所以还要比对路径。</p>
   */
  let lastDirOpenAt = 0;
  let lastDirOpenKey = "";
  const DIR_OPEN_GUARD_MS = 400;

  /** 正在加载的目标目录：同一目标在途时不再重复发请求（双击父级/侧栏时常见） */
  let pendingPath = "";

  /* ---------- 数据源解析 ---------- */

  const dataArray = computed<FilePickerItem[]>(() => {
    const raw = options.data();
    if (!raw) return [];
    if (Array.isArray(raw)) return raw;
    return (raw as FilePickerListResult).items ?? [];
  });

  const dataCurrent = computed(() => {
    const raw = options.data();
    return !Array.isArray(raw) && raw ? raw.current ?? "" : "";
  });

  const hasStaticData = computed(() => {
    const raw = options.data();
    return raw !== undefined && raw !== null;
  });

  /** 从扁平静态清单里推断某个目录的直接子项 */
  const staticChildren = (all: FilePickerItem[], path: string): FilePickerItem[] => {
    const baseSegs = pathSegments(path);
    const seen = new Map<string, FilePickerItem>();
    const result: FilePickerItem[] = [];
    for (const origin of all) {
      const key = String(origin.key || origin.name);
      if (samePath(key, path) || (isRootPath(key) && isRootPath(path))) continue;
      const keySegs = pathSegments(key);
      if (keySegs.length <= baseSegs.length) continue;
      const rest = keySegs.slice(baseSegs.length);
      if (rest.length === 1) {
        if (!seen.has(key)) {
          seen.set(key, origin);
          result.push(origin);
        }
        continue;
      }
      const first = rest[0];
      const dirKey = joinPath(path, first);
      if (!seen.has(dirKey)) {
        const child: FilePickerItem = { key: dirKey, name: first, isDir: true };
        seen.set(dirKey, child);
        result.push(child);
      }
    }
    return result;
  };

  const resolveStaticData = (path: string): FilePickerItem[] => {
    if (dataCurrent.value && samePath(dataCurrent.value, path)) return [...dataArray.value];
    return staticChildren(dataArray.value, path);
  };

  const normalizeLoadedResult = (result: unknown): FilePickerItem[] => {
    if (Array.isArray(result)) return result as FilePickerItem[];
    if (result && typeof result === "object") {
      const list = (result as FilePickerListResult | { items?: unknown }).items;
      if (Array.isArray(list)) return list as FilePickerItem[];
    }
    return [];
  };

  /* ---------- 加载 ---------- */

  /** 取某个目录的条目（不改动当前路径 / 历史） */
  const fetchItems = async (path: string): Promise<FilePickerItem[]> => {
    if (hasStaticData.value) {
      return resolveStaticData(path);
    }
    if (options.loader()) {
      return normalizeLoadedResult(await options.loader()!(path));
    }
    throw new Error("ReFilePicker 必须配置 loader（filesystem-starter/宿主远端接口）或 data（本地 JSON）");
  };

  /** 刷新当前目录：保留旧列表直到新数据到达，避免闪烁 */
  const load = async (path = currentPath.value): Promise<void> => {
    const seq = ++loadSeq;
    loading.value = true;
    loadError.value = "";
    try {
      const next = await fetchItems(path);
      if (seq !== loadSeq) return;
      items.value = dedupeItems(next);
      activeIndex.value = -1;
    } catch (err) {
      if (seq !== loadSeq) return;
      items.value = [];
      loadError.value = err instanceof Error ? err.message : String(err);
    } finally {
      if (seq === loadSeq) loading.value = false;
    }
  };

  /**
   * 切换到目标目录：**先取数据，再一次性更新路径 / 历史 / 列表 / 选中**。
   *
   * <p>不能先改 currentPath 再异步 load：那样面包屑、左侧目录树会先变成新路径，
   * 右侧列表还停留在旧目录，等 loader 回来才换内容，视觉上就像「双击触发了两次」。
   * 数据回来后再整体切换，进度条只表示一次加载。</p>
   *
   * @param path          目标目录
   * @param historyAction 后退栈操作：push=进入；back=后退；none=仅切换
   */
  const switchTo = async (path: string, historyAction: "push" | "back" | "none"): Promise<void> => {
    const seq = ++loadSeq;
    pendingPath = path;
    loading.value = true;
    loadError.value = "";
    try {
      const next = await fetchItems(path);
      if (seq !== loadSeq) return;
      if (historyAction === "push") {
        history.value.push(currentPath.value);
      } else if (historyAction === "back") {
        history.value.pop();
      }
      currentPath.value = path;
      items.value = dedupeItems(next);
      selectedItems.value = [];
      activeIndex.value = -1;
    } catch (err) {
      if (seq !== loadSeq) return;
      // 目标目录加载失败：停在原目录，把错误交给列表就地渲染
      loadError.value = err instanceof Error ? err.message : String(err);
    } finally {
      if (seq === loadSeq) {
        loading.value = false;
        pendingPath = "";
      }
    }
  };

  const refresh = () => load(currentPath.value);

  /** 打开弹窗/换起始目录时的整体复位 */
  const reset = async (path: string): Promise<void> => {
    currentPath.value = path;
    // 上一次打开留下的行不能带进新弹窗（否则会先闪一帧旧目录）
    items.value = [];
    selectedItems.value = [];
    history.value = [];
    searchText.value = "";
    sortKey.value = "name";
    sortAsc.value = true;
    activeIndex.value = -1;
    limitHint.value = "";
    anchorKey.value = "";
    await load(path);
  };

  /* ---------- 派生视图 ---------- */

  const breadcrumb = computed(() => breadcrumbOf(currentPath.value));

  const treeNodes = computed<FilePickerTreeNode[]>(() => {
    const nodes: FilePickerTreeNode[] = [{ key: "/", name: "根目录", depth: 0 }];
    breadcrumb.value.slice(1).forEach((crumb, i) => {
      nodes.push({ key: crumb.path, name: crumb.name, depth: i + 1 });
    });
    return nodes;
  });

  const isCurrentPath = (path: string): boolean => samePath(path, currentPath.value);

  const isParentEntry = (item: FilePickerItem): boolean =>
    item.name === ".." || samePath(item.key, parentPathOf(currentPath.value));

  const parentEntry = computed<FilePickerItem | null>(() => {
    if (isRootPath(currentPath.value)) return null;
    const remoteParent = items.value.find((item) => item.name === ".." && item.isDir);
    return remoteParent ?? { key: parentPathOf(currentPath.value), name: "..", isDir: true };
  });

  const treeDirs = computed(() =>
    items.value
      .filter((item) => item.isDir && item.name !== ".." && !isParentEntry(item))
      .slice(0, 30),
  );

  /**
   * 对任意条目列表套用 accept 过滤 + 搜索 + 排序。
   *
   * <p>从 {@code rows} 抽出来，供 macOS 式分栏视图逐列复用：每一列的原始数据
   * 走同一个过滤/排序口径，搜索词变化时各列一起收窄。</p>
   */
  const prepareItems = (list: FilePickerItem[]): FilePickerItem[] => {
    const acceptFilter = buildAcceptFilter(options.accept());
    let out = list.filter((item) => acceptFilter(item));
    const q = searchText.value.trim().toLowerCase();
    if (q) out = out.filter((item) => item.name.toLowerCase().includes(q));
    return [...out].sort((a, b) => compareItems(a, b, sortKey.value, sortAsc.value));
  };

  /** 过滤后的行（不含「..」/上级目录、按 accept + 搜索词筛） */
  const rows = computed<FilePickerItem[]>(() =>
    prepareItems(items.value.filter((item) => !isParentEntry(item))),
  );

  /* ---------- 滚动分页（渐进渲染，防止单页条目过多撑爆 DOM） ---------- */
  const DEFAULT_PAGE_SIZE = 100;
  /** 当前已渲染的条目上限：目录切换 / 刷新 / 搜索 / 排序变化时回到首页额度 */
  const visibleLimit = ref(DEFAULT_PAGE_SIZE);
  /** 列表实际渲染的行（rows 的前 visibleLimit 条） */
  const pagedRows = computed<FilePickerItem[]>(() => rows.value.slice(0, visibleLimit.value));
  /** 是否还有未渲染的行（滚动到底部时继续加载） */
  const hasMoreRows = computed<boolean>(() => rows.value.length > visibleLimit.value);
  /** 再加载一页 */
  const loadMoreRows = (): void => {
    if (!hasMoreRows.value) return;
    visibleLimit.value += DEFAULT_PAGE_SIZE;
  };
  // 目录/数据/搜索/排序变化：总览重置到第一页额度，避免旧目录的「已加载很多」带到新目录
  watch([currentPath, items, searchText, sortKey, sortAsc], () => {
    visibleLimit.value = DEFAULT_PAGE_SIZE;
  });

  const searching = computed(() => searchText.value.trim().length > 0);
  const selectedCount = computed(() => selectedItems.value.length);
  const canConfirm = computed(() =>
    options.multiple() ? selectedCount.value > 0 : selectedCount.value === 1,
  );

  const selectedSummary = computed(() => {
    if (!selectedItems.value.length) return "尚未选择";
    if (options.multiple()) {
      const first = selectedItems.value[0]?.key ?? "";
      return selectedItems.value.length > 1
        ? `${selectedItems.value.length} 项 · ${first}`
        : first;
    }
    return selectedItems.value[0]?.key || selectedItems.value[0]?.name || "";
  });

  /* ---------- 导航 ---------- */

  const navigateTo = (path: string): void => {
    if (samePath(path, currentPath.value)) return;
    if (loading.value && samePath(path, pendingPath)) return;
    void switchTo(path, "push");
  };

  const goBack = (): void => {
    const previous = history.value[history.value.length - 1];
    if (previous === undefined) return;
    if (loading.value && samePath(previous, pendingPath)) return;
    // 数据加载成功后再弹栈，失败时历史不丢
    void switchTo(previous, "back");
  };

  /* ---------- 选中 ---------- */

  /** 目录能否被选中：显式 directoryMode，或 accept 里写了 dir */
  const dirSelectable = computed(() => options.directoryMode() || acceptHasDir(options.accept()));

  /** 选择数量上限（0 = 不限） */
  const limit = computed(() => Math.max(0, Math.floor(Number(options.limit?.() ?? 0) || 0)));

  /**
   * 该条目是否可选中。
   *
   * <p>目录默认只能进不能选；目录模式下文件只作为「目标目录里有什么」的参考展示，
   * 不允许被选中，否则会出现「选文件夹」却确认了一个文件的情况。</p>
   */
  const canSelect = (item: FilePickerItem): boolean =>
    item.isDir ? dirSelectable.value : !options.directoryMode();

  const isLimitReached = computed(() => limit.value > 0 && selectedItems.value.length >= limit.value);

  /** 到上限的提示：2.4s 后自动消失（默认不静默丢弃已有选择） */
  const showLimitHint = (): void => {
    limitHint.value = `最多选择 ${limit.value} 项`;
    if (limitHintTimer) clearTimeout(limitHintTimer);
    limitHintTimer = setTimeout(() => {
      limitHint.value = "";
      limitHintTimer = null;
    }, 2400);
  };

  const isSelected = (item: FilePickerItem): boolean =>
    selectedItems.value.some((selected) => selected.key === item.key);

  const toggleSelect = (item: FilePickerItem): void => {
    const idx = selectedItems.value.findIndex((selected) => selected.key === item.key);
    if (idx >= 0) {
      selectedItems.value.splice(idx, 1);
      limitHint.value = "";
      return;
    }
    if (isLimitReached.value) {
      // 上限为 1 时按单选语义直接改选；上限大于 1 时保留已有选择、只提示，
      // 不静默把用户先前选的项顶掉。
      if (limit.value === 1) {
        selectedItems.value = [item];
        return;
      }
      showLimitHint();
      return;
    }
    selectedItems.value.push(item);
  };

  const clearSelection = (): void => {
    selectedItems.value = [];
    anchorKey.value = "";
    limitHint.value = "";
  };

  /** Shift 连选：锚点 → 目标之间的行；目录不可选时跳过，超上限截断并提示 */
  const selectRangeTo = (item: FilePickerItem): void => {
    const list = rows.value;
    const toIndex = list.findIndex((row) => row.key === item.key);
    const fromIndex = list.findIndex((row) => row.key === anchorKey.value);
    if (toIndex < 0) return;
    if (fromIndex < 0) {
      selectOnly(item);
      return;
    }
    const [start, end] = fromIndex <= toIndex ? [fromIndex, toIndex] : [toIndex, fromIndex];
    let range = list.slice(start, end + 1).filter((row) => canSelect(row));
    if (limit.value > 0 && range.length > limit.value) {
      range = range.slice(0, limit.value);
      showLimitHint();
    }
    selectedItems.value = range;
    activeIndex.value = toIndex;
  };

  /**
   * 单击：目录在文件模式下不选中（进目录靠双击/回车）；「..」直接跳转。
   *
   * <p>多选对齐资源管理器：<b>普通单击 = 改选</b>（不会越点越多），
   * Ctrl/⌘ + 单击 = 加/减选，Shift + 单击 = 从锚点连选。</p>
   */
  const selectItem = (item: FilePickerItem, modifiers?: FilePickerSelectModifiers): void => {
    if (isParentEntry(item)) {
      navigateTo(item.key);
      return;
    }
    if (!canSelect(item)) return;
    if (!options.multiple()) {
      selectOnly(item);
      return;
    }
    if (modifiers?.shiftKey) {
      selectRangeTo(item);
      return;
    }
    if (modifiers?.ctrlKey || modifiers?.metaKey) {
      toggleSelect(item);
      anchorKey.value = item.key;
      return;
    }
    selectOnly(item);
  };

  /** 只选中这一项（右键唤起菜单 / 普通单击时用：资源管理器口径） */
  const selectOnly = (item: FilePickerItem): void => {
    if (!canSelect(item)) return;
    selectedItems.value = [item];
    anchorKey.value = item.key;
    limitHint.value = "";
  };

  /**
   * 双击/回车：目录进入，「..」跳转。
   * @returns 单选模式下选中了一个文件时为 true —— 视图层据此立刻确认（双击即选）
   */
  const openItem = (item: FilePickerItem): boolean => {
    if (isParentEntry(item)) {
      navigateTo(item.key);
      return false;
    }
    if (item.isDir) {
      // 一次双击只进一级：同一目录在时间窗内重复 open 直接丢弃；换目录则不拦
      const now = Date.now();
      if (samePath(item.key, lastDirOpenKey) && now - lastDirOpenAt < DIR_OPEN_GUARD_MS) {
        return false;
      }
      lastDirOpenAt = now;
      lastDirOpenKey = item.key;
      navigateTo(item.key);
      return false;
    }
    // 目录模式下文件只展示、不可选：双击/回车不产生选择，也不触发确认
    if (options.directoryMode()) {
      return false;
    }
    if (!options.multiple()) {
      selectedItems.value = [item];
      return true;
    }
    return false;
  };

  const takeSelection = (): FilePickerItem[] => {
    const picked = [...selectedItems.value];
    selectedItems.value = [];
    return picked;
  };

  /* ---------- 排序 ---------- */

  const toggleSort = (key: FilePickerSortKey): void => {
    if (sortKey.value === key) {
      sortAsc.value = !sortAsc.value;
    } else {
      sortKey.value = key;
      sortAsc.value = true;
    }
  };

  const sortArrow = (key: FilePickerSortKey): string =>
    sortKey.value === key ? (sortAsc.value ? "↑" : "↓") : "";

  /* ---------- 键盘导航 ---------- */

  const activateActive = (): boolean => {
    const item = rows.value[activeIndex.value];
    if (!item) return false;
    // 目录可选中（directoryMode 或 accept 含 dir）时回车=选中，否则回车=进入
    if (item.isDir && canSelect(item)) {
      selectItem(item);
      return false;
    }
    return openItem(item);
  };

  return {
    currentPath,
    items,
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
    selectedCount,
    searching,
    canConfirm,
    selectedSummary,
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
    toggleSelect,
    openItem,
    clearSelection,
    toggleSort,
    sortArrow,
    isSelected,
    isCurrentPath,
    isParentEntry,
    activateActive,
    takeSelection,
  };
}
