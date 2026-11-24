/**
 * 自定义大屏配置状态机：加载（本地缓存优先 + 远端同步）、800ms 防抖保存、
 * 区块增删改、布局回写、恢复默认。
 *
 * <p>持久化与 home 布局同款双通道：本地缓存先渲染保证首屏，远端
 * {@code /v2/user/layout} 的 {@code bigscreen} 字段为准；保存走整行读改写
 * （见 api.ts）。本地缓存用独立键，经 tokenStorage 按用户隔离，不污染 home 的
 * {@code layout} 缓存。</p>
 *
 * @author CH
 * @since 4.0.0.53
 */
import { computed, reactive, ref } from "vue";
import { getFrameworkStorage } from "@repo/utils";
import { isUnauthorizedError, loadBigscreenConfig, persistBigscreenConfig } from "./api";
import {
  BIGSCREEN_BLOCK_CATALOG,
  BIGSCREEN_CONFIG_VERSION,
  createBlockId,
  emptyBigscreenConfig,
} from "./types";
import type { BigscreenBlock, BigscreenBlockType, BigscreenConfig } from "./types";

/** 本地缓存键（独立于 home 的 layout 键；tokenStorage 内部按 userId 隔离） */
const BIGSCREEN_CACHE_KEY = "bigscreen-layout";

/** 防抖保存延时（毫秒），与 home 自定义布局同款 */
const SAVE_DEBOUNCE_MS = 800;

/** 按类型给出新建区块的展示选项初值（其余字段由设置弹窗补齐） */
function defaultOptionsFor(type: BigscreenBlockType): BigscreenBlock["options"] {
  switch (type) {
    case "chart":
      return { chartType: "bar", labelKey: "name", valueKey: "value", limit: 20 };
    case "rank":
      return { labelKey: "name", valueKey: "value", limit: 8 };
    case "table":
      return { limit: 10 };
    case "scroll-list":
      return { labelKey: "name", limit: 20 };
    case "map":
      return { mapRegion: "china" };
    case "image":
      return { fit: "contain" };
    case "video":
      return { muted: true, autoplay: false, loop: false };
    default:
      return {};
  }
}

/** 自定义大屏状态机（页面单实例使用） */
export function useCustomScreen() {
  const config = ref<BigscreenConfig>(emptyBigscreenConfig());
  const loading = ref(true);
  const loadError = ref("");
  const saving = ref(false);
  const saveError = ref("");
  const dirty = ref(false);
  const editing = ref(false);
  /** 当前打开设置弹窗的区块 id（空串 = 关闭） */
  const activeBlockId = ref("");

  const activeBlock = computed<BigscreenBlock | null>(
    () => config.value.blocks.find((block) => block.i === activeBlockId.value) ?? null,
  );

  function readCache(): BigscreenConfig | null {
    try {
      return getFrameworkStorage().get<BigscreenConfig>(BIGSCREEN_CACHE_KEY) ?? null;
    } catch {
      return null;
    }
  }

  function writeCache(value: BigscreenConfig): void {
    try {
      getFrameworkStorage().set(BIGSCREEN_CACHE_KEY, value);
    } catch {
      /* 缓存写失败不阻断主流程（隐私模式 / 配额满） */
    }
  }

  /** 首屏加载：本地缓存先渲染，远端成功后以远端为准 */
  async function load(): Promise<void> {
    loading.value = true;
    loadError.value = "";
    const cached = readCache();
    if (cached && Array.isArray(cached.blocks)) {
      config.value = cached;
    }
    try {
      const remote = await loadBigscreenConfig();
      if (remote) {
        config.value = remote;
        writeCache(remote);
      } else if (!cached) {
        config.value = emptyBigscreenConfig();
      }
    } catch (cause) {
      if (!isUnauthorizedError(cause)) {
        // 远端失败但有缓存：保留缓存渲染（离线兜底）；两者皆无才报错
        loadError.value = cause instanceof Error ? cause.message : String(cause);
      }
    } finally {
      loading.value = false;
    }
  }

  let saveTimer: number | null = null;

  function clearSaveTimer(): void {
    if (saveTimer !== null) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
  }

  /** 立即保存（清掉挂起的防抖） */
  async function save(): Promise<void> {
    clearSaveTimer();
    saving.value = true;
    saveError.value = "";
    try {
      await persistBigscreenConfig(config.value);
      dirty.value = false;
      writeCache(config.value);
    } catch (cause) {
      saveError.value = cause instanceof Error ? cause.message : String(cause);
    } finally {
      saving.value = false;
    }
  }

  /** 800ms 防抖保存：拖拽/编辑过程中高频触发，静默合并 */
  function scheduleSave(): void {
    dirty.value = true;
    clearSaveTimer();
    saveTimer = window.setTimeout(() => {
      saveTimer = null;
      void save();
    }, SAVE_DEBOUNCE_MS);
  }

  /** 退出编辑等时点：有未落盘改动就立即保存 */
  async function flushSave(): Promise<void> {
    if (dirty.value || saveTimer !== null) {
      await save();
    }
  }

  /** 新增区块：默认尺寸取目录推荐值，位置由 vertical-compact 自动落位 */
  function addBlock(type: BigscreenBlockType): void {
    const item = BIGSCREEN_BLOCK_CATALOG.find((entry) => entry.type === type);
    const maxY = config.value.blocks.reduce((max, block) => Math.max(max, block.y + block.h), 0);
    config.value.blocks.push({
      i: createBlockId(type),
      x: 0,
      y: maxY,
      w: item?.defaultSize.w ?? 3,
      h: item?.defaultSize.h ?? 2,
      type,
      title: item?.label ?? type,
      options: defaultOptionsFor(type),
    });
    scheduleSave();
  }

  function removeBlock(id: string): void {
    config.value.blocks = config.value.blocks.filter((block) => block.i !== id);
    if (activeBlockId.value === id) {
      activeBlockId.value = "";
    }
    scheduleSave();
  }

  function updateBlock(id: string, patch: Partial<BigscreenBlock>): void {
    const block = config.value.blocks.find((item) => item.i === id);
    if (block) {
      Object.assign(block, patch);
      scheduleSave();
    }
  }

  /** GridLayout 拖拽/缩放结束：把位置写回区块并防抖保存 */
  function applyLayout(items: { i: string; x: number; y: number; w: number; h: number }[]): void {
    for (const item of items) {
      const block = config.value.blocks.find((entry) => entry.i === item.i);
      if (block) {
        block.x = item.x;
        block.y = item.y;
        block.w = item.w;
        block.h = item.h;
      }
    }
    scheduleSave();
  }

  /** 恢复默认（清空全部区块并立即保存） */
  async function resetToDefault(): Promise<void> {
    config.value = { version: BIGSCREEN_CONFIG_VERSION, title: config.value.title, blocks: [] };
    await save();
  }

  function openSettings(id: string): void {
    activeBlockId.value = id;
  }

  function closeSettings(): void {
    activeBlockId.value = "";
  }

  // reactive 包装：嵌套 ref 在模板 / props 里不自动解包，包成 reactive 后
  // 组件里直接以 store.config、store.editing 读写，避免到处 .value
  return reactive({
    config,
    loading,
    loadError,
    saving,
    saveError,
    dirty,
    editing,
    activeBlockId,
    activeBlock,
    load,
    save,
    scheduleSave,
    flushSave,
    addBlock,
    removeBlock,
    updateBlock,
    applyLayout,
    resetToDefault,
    openSettings,
    closeSettings,
  });
}

/** 状态机类型（供组件 props / emit 标型；reactive 解包后的 store） */
export type CustomScreenStore = ReturnType<typeof useCustomScreen>;
