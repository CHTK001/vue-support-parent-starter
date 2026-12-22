<script setup lang="ts">
/**
 * AI 图像生成工作台（@pages/home 主视图）。
 *
 * <p>布局对照参考稿：顶部工具栏（搜索提示词 / 模型 / 状态 / 仅收藏 / 排序 /
 * 视图切换）+ 按任务分行的图片条与右侧信息卡 + 底部生成条（提示词、模型、
 * 尺寸、张数、风格、参考图）。数据全部来自真实接口 /v2/ai/generate/*，
 * 不含任何 mock：模型列表、任务历史、提交、轮询、取消、删除都走后端契约。</p>
 *
 * <p>搜索 / 状态 / 模型筛选、仅收藏（localStorage 偏好）、排序都是对真实
 * 已加载数据的前端过滤；滚动到底自动加载下一页。PENDING / RUNNING 任务
 * 定时回源轮询（后端向 provider 查进度），全部到终态后自然空转。</p>
 */
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import {
  Close,
  Delete,
  Picture,
  Promotion,
  Search,
  Star,
  StarFilled,
} from "@element-plus/icons-vue";
import ReButtonGroup from "@repo/ui/re-button-group";
import {
  cancelGenerateTask,
  createGenerateTask,
  deleteGenerateTask,
  fetchGenerateHistory,
  fetchGenerateModels,
  fetchGenerateTask,
  type CreateGenerateTask,
  type GenerateModel,
  type GenerateTask,
  type GenerateTaskStatus,
} from "../api";
import { revokeAllAuthImages } from "../utils/authImage";
import { scaleImageFile } from "../utils/image";
import {
  STYLE_OPTIONS,
  styleOf,
  type StyleOption,
} from "../config/styleCatalog";
import HmImage from "../components/HmImage.vue";
import { ReOption } from "@repo/ui/re-kit";

/* ==================== 常量 ==================== */

/** 任务状态筛选/徽标文案 */
const STATUS_OPTIONS: ReadonlyArray<{ label: string; value: GenerateTaskStatus }> = [
  { label: "排队中", value: "PENDING" },
  { label: "生成中", value: "RUNNING" },
  { label: "已完成", value: "SUCCESS" },
  { label: "失败", value: "FAILED" },
  { label: "已取消", value: "CANCELED" },
];

/** 历史分页大小 */
const PAGE_SIZE = 30;
/** 进行中任务回源轮询间隔（毫秒） */
const POLL_INTERVAL = 4000;
/** 收藏偏好的 localStorage 键 */
const FAV_KEY = "hm-fav-task-ids";
/** 视图模式偏好的 localStorage 键 */
const VIEW_KEY = "hm-view-mode";

function statusLabel(status: GenerateTaskStatus): string {
  return STATUS_OPTIONS.find((item) => item.value === status)?.label ?? status;
}

function fmtTime(ts: number | null): string {
  if (!ts) {
    return "--";
  }
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 毫秒 → 人类可读耗时 */
function fmtElapsed(ms: number | null): string {
  if (ms === null || ms === undefined) {
    return "--";
  }
  if (ms < 60_000) {
    return `${(ms / 1000).toFixed(1)}s`;
  }
  const m = Math.floor(ms / 60_000);
  const s = Math.round((ms % 60_000) / 1000);
  return `${m}m${String(s).padStart(2, "0")}s`;
}

function errorMessage(e: unknown, fallback: string): string {
  if (e instanceof Error && e.message) {
    return e.message;
  }
  return fallback;
}

/* ==================== 数据 ==================== */

const models = ref<GenerateModel[]>([]);
const tasks = ref<GenerateTask[]>([]);
const listLoading = ref(false);
const modelsLoading = ref(false);
const hasMore = ref(true);
let offset = 0;

/* 工具栏 */
const keyword = ref("");
const modelFilter = ref("");
const statusFilter = ref("");
const favOnly = ref(false);
const sortBy = ref<"newest" | "oldest">("newest");
const viewMode = ref<"gallery" | "grid">(
  localStorage.getItem(VIEW_KEY) === "grid" ? "grid" : "gallery",
);
const viewModes = [
  { value: "gallery", label: "画廊视图", icon: "Menu" },
  { value: "grid", label: "网格视图", icon: "Grid" },
];

/* 生成条 */
const prompt = ref("");
const selectedModel = ref("");
const selectedSize = ref("");
const selectedCount = ref(1);
const selectedStyle = ref("");
const reference = ref<{ dataUrl: string; width: number; height: number } | null>(null);
const submitting = ref(false);
/** 中文输入法组合输入期间不触发 Enter 发送 */
const isComposing = ref(false);

/* 收藏 */
const favIds = ref<Set<string>>(loadFavs());

function loadFavs(): Set<string> {
  try {
    const raw = localStorage.getItem(FAV_KEY);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

function persistFavs(): void {
  try {
    localStorage.setItem(FAV_KEY, JSON.stringify([...favIds.value]));
  } catch {
    /* 存储不可用时静默（隐私模式等） */
  }
}

function toggleFav(task: GenerateTask): void {
  const next = new Set(favIds.value);
  if (next.has(task.taskId)) {
    next.delete(task.taskId);
  } else {
    next.add(task.taskId);
  }
  favIds.value = next;
  persistFavs();
}

/* ==================== 派生 ==================== */

const currentModel = computed(
  () => models.value.find((item) => item.model === selectedModel.value) ?? null,
);

/** 风格可选项：模型声明了 styles 用声明的，否则用默认表；不支持 style 的模型为空 */
const styleOptions = computed<ReadonlyArray<StyleOption>>(() => {
  const config = currentModel.value?.config;
  if (!config || config.style !== true) {
    return [];
  }
  if (config.styles?.length) {
    return config.styles.map(
      (key) => styleOf(key) ?? { key, name: key, prompt: "" },
    );
  }
  return STYLE_OPTIONS;
});

/** 张数可选项 1..maxCount */
const countOptions = computed<number[]>(() => {
  const max = Math.max(1, currentModel.value?.config.maxCount ?? 1);
  return Array.from({ length: max }, (_, i) => i + 1);
});

/** 工具栏过滤 + 排序后的任务视图（作用于真实已加载数据） */
const viewTasks = computed<GenerateTask[]>(() => {
  let list = tasks.value.slice();
  const kw = keyword.value.trim().toLowerCase();
  if (kw) {
    list = list.filter((t) => (t.prompt || "").toLowerCase().includes(kw));
  }
  if (modelFilter.value) {
    list = list.filter((t) => t.model === modelFilter.value);
  }
  if (statusFilter.value) {
    list = list.filter((t) => t.status === statusFilter.value);
  }
  if (favOnly.value) {
    list = list.filter((t) => favIds.value.has(t.taskId));
  }
  list.sort((a, b) =>
    sortBy.value === "newest"
      ? (b.createdAt ?? 0) - (a.createdAt ?? 0)
      : (a.createdAt ?? 0) - (b.createdAt ?? 0),
  );
  return list;
});

const activeCount = computed(
  () =>
    tasks.value.filter((t) => t.status === "PENDING" || t.status === "RUNNING").length,
);

function styleName(key: string | null): string {
  if (!key) {
    return "";
  }
  return styleOf(key)?.name ?? key;
}

/* ==================== 数据加载 ==================== */

async function loadModels(): Promise<void> {
  modelsLoading.value = true;
  try {
    models.value = await fetchGenerateModels("image");
  } catch (e) {
    ElMessage.error(errorMessage(e, "模型列表加载失败"));
  } finally {
    modelsLoading.value = false;
  }
}

async function loadHistory(reset = false): Promise<void> {
  if (listLoading.value || (!reset && !hasMore.value)) {
    return;
  }
  listLoading.value = true;
  try {
    if (reset) {
      offset = 0;
    }
    const batch = await fetchGenerateHistory(PAGE_SIZE, offset);
    if (reset) {
      tasks.value = batch;
    } else {
      tasks.value.push(...batch);
    }
    offset += batch.length;
    hasMore.value = batch.length >= PAGE_SIZE;
  } catch (e) {
    ElMessage.error(errorMessage(e, "生成历史加载失败"));
  } finally {
    listLoading.value = false;
  }
}

function onFeedScroll(e: Event): void {
  const el = e.target as HTMLElement;
  if (el.scrollHeight - el.scrollTop - el.clientHeight < 160) {
    void loadHistory();
  }
}

/* ==================== 轮询 ==================== */

let pollTimer: number | null = null;

function ensurePolling(): void {
  if (pollTimer !== null) {
    return;
  }
  pollTimer = window.setInterval(() => void pollRunning(), POLL_INTERVAL);
}

async function pollRunning(): Promise<void> {
  const active = tasks.value.filter(
    (t) => t.status === "PENDING" || t.status === "RUNNING",
  );
  if (!active.length) {
    return;
  }
  await Promise.all(
    active.map(async (task) => {
      try {
        const fresh = await fetchGenerateTask(task.taskId);
        if (!fresh) {
          return;
        }
        const idx = tasks.value.findIndex((t) => t.taskId === task.taskId);
        if (idx >= 0) {
          tasks.value[idx] = fresh;
        }
      } catch {
        /* 单任务回源失败不中断整体轮询，等下一拍 */
      }
    }),
  );
}

/* ==================== 生成提交 ==================== */

function onModelChange(): void {
  const config = currentModel.value?.config;
  selectedSize.value = config?.sizes?.[0] ?? "";
  selectedCount.value = 1;
  selectedStyle.value = "";
  if (reference.value && config && !config.referenceImage) {
    reference.value = null;
  }
}

async function submit(): Promise<void> {
  const text = prompt.value.trim();
  if (!text) {
    ElMessage.warning("请先描述你想生成的画面");
    return;
  }
  if (!currentModel.value) {
    ElMessage.warning("请先选择模型");
    return;
  }
  submitting.value = true;
  try {
    const payload: CreateGenerateTask = {
      type: "image",
      model: currentModel.value.model,
      prompt: text,
      size: selectedSize.value || undefined,
      count: selectedCount.value,
    };
    if (currentModel.value.config.style === true && selectedStyle.value) {
      payload.style = selectedStyle.value;
      payload.stylePrompt = styleOf(selectedStyle.value)?.prompt ?? "";
    }
    if (reference.value && currentModel.value.config.referenceImage) {
      payload.referenceImage = reference.value.dataUrl;
      payload.referenceWidth = reference.value.width;
      payload.referenceHeight = reference.value.height;
    }
    const task = await createGenerateTask(payload);
    tasks.value.unshift(task);
    prompt.value = "";
    reference.value = null;
    ElMessage.success("生成任务已提交");
  } catch (e) {
    ElMessage.error(errorMessage(e, "提交失败"));
  } finally {
    submitting.value = false;
  }
}

function onComposerKeydown(): void {
  if (isComposing.value) {
    return;
  }
  void submit();
}

/* ==================== 参考图 ==================== */

async function onReferenceChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  // 允许重复选择同一文件
  input.value = "";
  if (!file) {
    return;
  }
  if (!file.type.startsWith("image/")) {
    ElMessage.warning("请选择图片文件");
    return;
  }
  try {
    reference.value = await scaleImageFile(file, 1024);
  } catch (e) {
    ElMessage.error(errorMessage(e, "参考图处理失败"));
  }
}

function removeReference(): void {
  reference.value = null;
}

/* ==================== 行操作 ==================== */

async function cancelTask(task: GenerateTask): Promise<void> {
  try {
    await cancelGenerateTask(task.taskId);
    ElMessage.success("已请求取消");
  } catch (e) {
    ElMessage.error(errorMessage(e, "取消失败"));
  }
}

async function removeTask(task: GenerateTask): Promise<void> {
  try {
    await ElMessageBox.confirm("删除这条生成记录？删除后不可恢复。", "删除确认", {
      type: "warning",
      confirmButtonText: "删除",
      cancelButtonText: "取消",
    });
  } catch {
    return; // 用户取消
  }
  try {
    await deleteGenerateTask(task.taskId);
    tasks.value = tasks.value.filter((t) => t.taskId !== task.taskId);
    ElMessage.success("已删除");
  } catch (e) {
    ElMessage.error(errorMessage(e, "删除失败"));
  }
}

/* ==================== 视图偏好 ==================== */

function setViewMode(mode: "gallery" | "grid"): void {
  viewMode.value = mode;
  try {
    localStorage.setItem(VIEW_KEY, mode);
  } catch {
    /* 忽略存储异常 */
  }
}


/* ==================== 生命周期 ==================== */

onMounted(() => {
  void loadModels();
  void loadHistory(true);
  ensurePolling();
});

onBeforeUnmount(() => {
  if (pollTimer !== null) {
    window.clearInterval(pollTimer);
    pollTimer = null;
  }
  revokeAllAuthImages();
});
</script>

<template>
  <div class="hm-page hm-layout--mosaic" :class="{ 'is-grid': viewMode === 'grid' }" data-layout="mosaic">
    <!-- 页面内容工具区：不使用页面 header，布局壳负责全局导航。 -->
    <div class="hm-toolbar">
      <el-input
        v-model="keyword"
        class="hm-toolbar__search"
        placeholder="搜索提示词"
        clearable
        :prefix-icon="Search"
      />
      <el-select
        v-model="modelFilter"
        class="hm-toolbar__select"
        placeholder="全部模型"
        clearable
        :loading="modelsLoading"
      >
        <ReOption
          v-for="m in models"
          :key="m.model"
          :label="m.alias || m.model"
          :value="m.model"
        />
      </el-select>
      <el-select
        v-model="statusFilter"
        class="hm-toolbar__select"
        placeholder="全部状态"
        clearable
      >
        <ReOption
          v-for="s in STATUS_OPTIONS"
          :key="s.value"
          :label="s.label"
          :value="s.value"
        />
      </el-select>
      <button
        class="hm-fav-toggle"
        :class="{ 'is-on': favOnly }"
        type="button"
        @click="favOnly = !favOnly"
      >
        <el-icon><component :is="favOnly ? StarFilled : Star" /></el-icon>
        仅收藏
      </button>
      <el-select v-model="sortBy" class="hm-toolbar__select" placeholder="排序">
        <ReOption label="最新优先" value="newest" />
        <ReOption label="最早优先" value="oldest" />
      </el-select>
      <span class="hm-toolbar__spacer" />
      <ReButtonGroup
        :model-value="viewMode"
        :options="viewModes"
        ariaLabel="视图切换"
        class="hm-views"
        iconOnly
        density="compact"
        notifyOnReselect
        @change="setViewMode($event as 'gallery' | 'grid')"
      />
    </div>

    <!-- 任务画廊 -->
    <main class="hm-feed" :class="{ 'hm-feed--grid': viewMode === 'grid' }" @scroll="onFeedScroll">
      <div v-if="!listLoading && !viewTasks.length" class="hm-empty">
        <el-icon><Picture /></el-icon>
        <span>{{ tasks.length ? "没有符合筛选条件的任务" : "还没有生成记录，在下方描述你的第一个画面吧" }}</span>
      </div>

      <article v-for="row in viewTasks" :key="row.taskId" class="hm-row">
        <div class="hm-strip">
          <template v-if="row.status === 'SUCCESS' && row.urls.length">
            <div v-for="(url, i) in row.urls" :key="i" class="hm-thumb">
              <HmImage :src="url" :alt="row.prompt" />
            </div>
          </template>
          <div v-else-if="row.status === 'PENDING' || row.status === 'RUNNING'" class="hm-strip__state">
            <span class="hm-spin" aria-hidden="true" />
            <span><b>{{ statusLabel(row.status) }}</b> · {{ row.model }}</span>
            <div class="hm-progress">
              <b :style="{ width: (row.progress ?? 8) + '%' }" />
            </div>
          </div>
          <div v-else-if="row.status === 'FAILED'" class="hm-strip__state">
            <span class="hm-badge" data-status="FAILED">{{ statusLabel(row.status) }}</span>
            <span class="hm-strip__error">{{ row.errorMessage || "生成失败" }}</span>
          </div>
          <div v-else class="hm-strip__state">
            <span class="hm-badge" data-status="CANCELED">{{ statusLabel(row.status) }}</span>
            <span v-if="row.status === 'SUCCESS'">本次任务没有返回图片</span>
          </div>
        </div>

        <aside class="hm-info">
          <div class="hm-info__head">
            <span class="hm-badge" :data-status="row.status">{{ statusLabel(row.status) }}</span>
            <span class="hm-info__time">{{ fmtTime(row.createdAt) }}</span>
            <button
              class="hm-icon-btn"
              :class="{ 'is-fav': favIds.has(row.taskId) }"
              type="button"
              :title="favIds.has(row.taskId) ? '取消收藏' : '收藏'"
              @click="toggleFav(row)"
            >
              <el-icon><component :is="favIds.has(row.taskId) ? StarFilled : Star" /></el-icon>
            </button>
            <button
              v-if="row.status === 'PENDING' || row.status === 'RUNNING'"
              class="hm-icon-btn"
              type="button"
              title="取消任务"
              @click="cancelTask(row)"
            >
              <el-icon><Close /></el-icon>
            </button>
            <button
              class="hm-icon-btn"
              type="button"
              title="删除记录"
              @click="removeTask(row)"
            >
              <el-icon><Delete /></el-icon>
            </button>
          </div>
          <p class="hm-info__prompt" :title="row.prompt">{{ row.prompt }}</p>
          <dl class="hm-meta">
            <div>
              <dt>模型</dt>
              <dd>{{ row.model }}</dd>
            </div>
            <div v-if="row.size">
              <dt>尺寸</dt>
              <dd>{{ row.size }}</dd>
            </div>
            <div v-if="row.count">
              <dt>张数</dt>
              <dd>{{ row.count }}</dd>
            </div>
            <div v-if="row.style">
              <dt>风格</dt>
              <dd>{{ styleName(row.style) }}</dd>
            </div>
            <div v-if="row.elapsedMillis !== null && row.elapsedMillis !== undefined">
              <dt>耗时</dt>
              <dd>{{ fmtElapsed(row.elapsedMillis) }}</dd>
            </div>
          </dl>
        </aside>
      </article>

      <div v-if="listLoading" class="hm-feed__note">加载中…</div>
      <div v-else-if="!hasMore && viewTasks.length" class="hm-feed__note">没有更多了</div>
    </main>

    <!-- 底部生成条 -->
    <footer class="hm-composer">
      <div v-if="reference" class="hm-composer__ref">
        <img :src="reference.dataUrl" alt="参考图预览" />
        <button type="button" title="移除参考图" @click="removeReference">
          <el-icon :size="12"><Close /></el-icon>
        </button>
      </div>
      <div class="hm-composer__main">
        <label
          v-if="currentModel ? currentModel.config.referenceImage : true"
          class="hm-composer__upload"
          title="上传参考图"
        >
          <el-icon :size="18"><Picture /></el-icon>
          <input type="file" accept="image/*" @change="onReferenceChange" />
        </label>
        <el-input
          v-model="prompt"
          type="textarea"
          :autosize="{ minRows: 1, maxRows: 4 }"
          resize="none"
          placeholder="描述你所想象的场景..."
          @compositionstart="isComposing = true"
          @compositionend="isComposing = false"
          @keydown.enter.exact.prevent="onComposerKeydown"
        />
        <button
          class="hm-send"
          type="button"
          title="生成"
          :disabled="submitting || !prompt.trim() || !selectedModel"
          @click="submit"
        >
          <el-icon v-if="!submitting" :size="18"><Promotion /></el-icon>
          <span v-else class="hm-spin" />
        </button>
      </div>
      <div class="hm-composer__chips">
        <el-select
          v-model="selectedModel"
          placeholder="选择模型"
          :loading="modelsLoading"
          @change="onModelChange"
        >
          <ReOption
            v-for="m in models"
            :key="m.model"
            :label="m.alias || m.model"
            :value="m.model"
          />
        </el-select>
        <el-select
          v-if="currentModel?.config.sizes?.length"
          v-model="selectedSize"
          class="hm-chip--narrow"
          placeholder="尺寸"
        >
          <ReOption v-for="s in currentModel.config.sizes" :key="s" :label="s" :value="s" />
        </el-select>
        <el-select v-if="currentModel" v-model="selectedCount" class="hm-chip--narrow" placeholder="张数">
          <ReOption v-for="n in countOptions" :key="n" :label="`${n} 张`" :value="n" />
        </el-select>
        <el-select v-if="styleOptions.length" v-model="selectedStyle" placeholder="风格">
          <ReOption v-for="st in styleOptions" :key="st.key" :label="st.name" :value="st.key" />
        </el-select>
        <span class="hm-composer__spacer" />
        <span class="hm-composer__hint">
          {{ activeCount ? `${activeCount} 个任务进行中` : "Enter 发送 · Shift+Enter 换行" }}
        </span>
      </div>
    </footer>
  </div>
</template>
