<!--
  BigScreenGallery —— 可视化大屏展厅

  <p>左侧屏目录（注册表驱动，内置七屏 + 模块贡献屏），右侧观测台舞台。
  屏幕文档按需拼装并缓存（Promise 级去重），切换屏即换 srcdoc。
  舞台支持一键全屏（requestFullscreen）。</p>

  @since 4.0.0.52
-->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import type { Component } from "vue";
import { FullScreen, Refresh } from "@element-plus/icons-vue";
// 内置七屏自注册：本组件是注册表的唯一消费方，深导入（宿主只引 src/routes）
// 不会经过包根 index.ts，必须在这里显式求值 builtin，否则目录为空。
import "../builtin";
// scifi 示例屏自注册：排在内置七屏之后，不抢默认激活屏。
import "../scifi";
// 自定义大屏自注册：懒加载 component 工厂，不拖 scifi 重核心进首屏。
import "../custom";
import { getBigScreenRegistrations } from "../registry";
import type { BigScreenRegistration } from "../types";
import BigScreenFrame from "./BigScreenFrame.vue";

/** 分类中文名（与 three-screen-lab buildlib 的 CATEGORIES 一致） */
const CATEGORY_LABELS: Record<string, string> = {
  "3d": "3D 数字孪生",
  geo: "地理可视化",
  operations: "运营监测",
};

/** 注册表响应式（registry 内部 version 计数驱动），目录随注册变化自动更新 */
const screens = computed(() => getBigScreenRegistrations());
const activeId = ref(screens.value[0]?.id ?? "");
const active = computed(
  () => screens.value.find((screen) => screen.id === activeId.value) ?? screens.value[0],
);

/** 当前屏的渲染载荷：document 屏为 srcdoc，component 屏为已解析组件 */
const doc = shallowRef<string | null>(null);
const resolvedComponent = shallowRef<Component | null>(null);
const loading = ref(false);
const loadError = ref("");
let loadToken = 0;

/** 载荷缓存：每屏只解析一次（Promise 级去重，并发切换安全） */
const docCache = new Map<string, Promise<string>>();
const componentCache = new Map<string, Promise<Component>>();
/** 递增世代：重试时绕过已失败的缓存 Promise，旧世代回写会被丢弃 */
const loadGeneration = ref(0);

function invalidateScreenCache(id: string): void {
  docCache.delete(id);
  componentCache.delete(id);
}

function documentOf(screen: BigScreenRegistration): Promise<string> {
  if (!screen.document) {
    return Promise.reject(new Error(`[bigscreen] 屏 "${screen.id}" 未提供 document 工厂`));
  }
  let cached = docCache.get(screen.id);
  if (!cached) {
    cached = Promise.resolve(screen.document());
    docCache.set(screen.id, cached);
  }
  return cached;
}

/** 组件工厂归一：支持 Component / { default } / Promise 形态（与 monitor-cards 同规则） */
function componentOf(screen: BigScreenRegistration): Promise<Component> {
  if (!screen.component) {
    return Promise.reject(new Error(`[bigscreen] 屏 "${screen.id}" 未提供 component 工厂`));
  }
  let cached = componentCache.get(screen.id);
  if (!cached) {
    cached = Promise.resolve(screen.component()).then((resolved) => {
      const withDefault = resolved as { default?: Component };
      return withDefault?.default ?? (resolved as Component);
    });
    componentCache.set(screen.id, cached);
  }
  return cached;
}

watch(
  [activeId, loadGeneration],
  async ([id]) => {
    const screen = screens.value.find((item) => item.id === id);
    if (!screen) return;
    const token = ++loadToken;
    loading.value = true;
    loadError.value = "";
    try {
      if (screen.component) {
        const component = await componentOf(screen);
        if (token === loadToken) {
          doc.value = null;
          resolvedComponent.value = component;
        }
      } else {
        const html = await documentOf(screen);
        if (token === loadToken) {
          resolvedComponent.value = null;
          doc.value = html;
        }
      }
    } catch (error) {
      console.error("[bigscreen] 大屏装载失败：", error);
      if (token === loadToken) {
        doc.value = null;
        resolvedComponent.value = null;
        // 只向用户展示可读摘要；原始异常留在控制台，不把内部路径/堆栈压到舞台上。
        loadError.value = "当前大屏暂时无法装载，请稍后重试。";
      }
    } finally {
      if (token === loadToken) loading.value = false;
    }
  },
  { immediate: true },
);

function retryActiveScreen(): void {
  const id = active.value?.id;
  if (!id || loading.value) return;
  invalidateScreenCache(id);
  loadGeneration.value += 1;
}

/** 目录条目 DOM 引用（方向键切换时把焦点跟随到新选中项，与 tablist 惯例一致） */
const railButtons = ref<HTMLButtonElement[]>([]);
const previewFailed = ref<Record<string, boolean>>({});

function selectScreen(id: string, focus = false): void {
  activeId.value = id;
  if (!focus) return;
  void nextTick(() => {
    const button = railButtons.value[screens.value.findIndex((screen) => screen.id === id)];
    button?.focus();
  });
}

/** tablist 键盘导航：左右/上下在目录内切换（窄屏横排用左右，宽屏竖排用上下，两组都支持） */
function onRailKeydown(event: KeyboardEvent, currentIndex: number): void {
  const forward = event.key === "ArrowDown" || event.key === "ArrowRight";
  const backward = event.key === "ArrowUp" || event.key === "ArrowLeft";
  if (!forward && !backward && event.key !== "Home" && event.key !== "End") return;
  event.preventDefault();
  const count = screens.value.length;
  if (count === 0) return;
  let nextIndex = currentIndex;
  if (forward) nextIndex = (currentIndex + 1) % count;
  else if (backward) nextIndex = (currentIndex - 1 + count) % count;
  else if (event.key === "Home") nextIndex = 0;
  else if (event.key === "End") nextIndex = count - 1;
  const next = screens.value[nextIndex];
  if (next) selectScreen(next.id, true);
}

function onPreviewError(id: string): void {
  previewFailed.value = { ...previewFailed.value, [id]: true };
}

// ── 全屏 ──────────────────────────────────────────────────────────
/**
 * 全屏作用在展厅根节点而不是舞台 section：舞台全屏会把 header（含退出按钮）
 * 一起排除在 fullscreen 元素之外，用户只能靠 ESC 退出。根节点全屏后
 * header/目录/退出按钮仍在视野内，退出路径始终可见。
 */
const rootEl = ref<HTMLElement | null>(null);
const fullscreen = ref(false);
const fullscreenError = ref("");

async function toggleFullscreen(): Promise<void> {
  const el = rootEl.value;
  if (!el) return;
  fullscreenError.value = "";
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      if (!el.requestFullscreen) {
        fullscreenError.value = "当前浏览器不支持全屏展示。";
        return;
      }
      await el.requestFullscreen();
    }
  } catch {
    fullscreenError.value = "全屏请求被浏览器拒绝，请重试。";
  }
}

function syncFullscreen(): void {
  fullscreen.value = Boolean(document.fullscreenElement);
}

onMounted(() => document.addEventListener("fullscreenchange", syncFullscreen));
onBeforeUnmount(() => document.removeEventListener("fullscreenchange", syncFullscreen));
</script>

<template>
  <div ref="rootEl" class="bs-gallery">
    <header class="bs-gallery__head">
      <div class="bs-gallery__heading">
        <h2 class="bs-gallery__title">可视化大屏展厅</h2>
        <p class="bs-gallery__sub">
          共 {{ screens.length }} 屏 · 观测台舞台原样呈现
          <span v-if="active" class="bs-gallery__meta">
            {{ active.width }}×{{ active.height }} · {{ CATEGORY_LABELS[active.category] ?? active.category }}
          </span>
        </p>
        <p v-if="active?.description" class="bs-gallery__active-desc">{{ active.description }}</p>
      </div>
      <div class="bs-gallery__head-actions">
        <button
          type="button"
          class="bs-gallery__fullscreen"
          :aria-pressed="fullscreen"
          :aria-label="fullscreen ? '退出大屏全屏' : '进入大屏全屏'"
          @click="toggleFullscreen"
        >
          <el-icon class="bs-gallery__fullscreen-icon" aria-hidden="true"><FullScreen /></el-icon>
          {{ fullscreen ? "退出全屏" : "全屏" }}
        </button>
      </div>
    </header>
    <p v-if="fullscreenError" class="bs-gallery__notice" role="alert">{{ fullscreenError }}</p>

    <div class="bs-gallery__body">
      <nav class="bs-gallery__rail" aria-label="大屏目录">
        <div role="tablist" aria-label="大屏" aria-orientation="vertical">
          <button
            v-for="(screen, index) in screens"
            :key="screen.id"
            ref="railButtons"
            type="button"
            role="tab"
            class="bs-gallery__card"
            :class="{ 'is-active': screen.id === activeId }"
            :aria-selected="screen.id === activeId"
            :aria-controls="'bs-gallery-panel'"
            :id="'bs-gallery-tab-' + screen.id"
            :tabindex="screen.id === activeId ? 0 : -1"
            @click="selectScreen(screen.id)"
            @keydown="onRailKeydown($event, index)"
          >
            <span v-if="previewFailed[screen.id]" class="bs-gallery__thumb bs-gallery__thumb--fallback" aria-hidden="true">
              {{ screen.title.slice(0, 2) }}
            </span>
            <img
              v-else
              class="bs-gallery__thumb"
              :src="screen.preview"
              :alt="screen.title"
              loading="lazy"
              @error="onPreviewError(screen.id)"
            />
            <span class="bs-gallery__card-body">
              <span class="bs-gallery__card-title">{{ screen.title }}</span>
              <span v-if="screen.description" class="bs-gallery__card-desc" :title="screen.description">{{ screen.description }}</span>
              <span class="bs-gallery__card-label">{{ screen.label }}</span>
              <span class="bs-gallery__card-tags">
                <i v-for="tag in screen.tags" :key="tag">{{ tag }}</i>
              </span>
            </span>
          </button>
        </div>
      </nav>

      <section
        id="bs-gallery-panel"
        role="tabpanel"
        :aria-labelledby="'bs-gallery-tab-' + (active?.id ?? '')"
        class="bs-gallery__stage"
      >
        <template v-if="active">
          <!-- component 屏：Vue 组件直接上舞台，按设计宽高比约束（内部缩放由组件自理） -->
          <div
            v-if="resolvedComponent"
            class="bs-gallery__comp-stage"
            :style="{ aspectRatio: `${active.width} / ${active.height}` }"
          >
            <component :is="resolvedComponent" />
          </div>
          <BigScreenFrame
            v-else
            :doc="doc"
            :width="active.width"
            :height="active.height"
            :loading="loading"
            :title="active.title"
          />
          <div v-if="loadError" class="bs-gallery__error" role="alert">
            <span>{{ loadError }}</span>
            <button
              type="button"
              class="bs-gallery__error-retry"
              :disabled="loading"
              aria-label="重新装载当前大屏"
              @click="retryActiveScreen"
            >
              <el-icon aria-hidden="true"><Refresh /></el-icon>
              重试
            </button>
          </div>
          <div v-else class="bs-gallery__stage-actions">
            <button
              type="button"
              class="bs-gallery__reload"
              :disabled="loading"
              aria-label="重新装载当前大屏"
              @click="retryActiveScreen"
            >
              <el-icon aria-hidden="true"><Refresh /></el-icon>
              重新装载
            </button>
          </div>
        </template>
      </section>
    </div>
  </div>
</template>

<style scoped>
.bs-gallery {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  min-height: 42rem;
  padding: 1.25rem;
  border-radius: var(--radius-xl);
  background:
    radial-gradient(1200px 500px at 20% -10%, var(--screen-glow-a), transparent 60%),
    radial-gradient(900px 420px at 90% 0%, var(--screen-glow-b), transparent 55%),
    var(--screen-bg);
  color: var(--screen-text);
}

/* 根节点全屏：铺满视口、去圆角、内层滚动，header 与退出按钮保持可见 */
.bs-gallery:fullscreen {
  width: 100vw;
  height: 100vh;
  min-height: 0;
  border-radius: 0;
  overflow: auto;
}

.bs-gallery__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
}

.bs-gallery__title {
  margin: 0;
  font-size: 1.15rem;
  font-weight: 600;
  letter-spacing: 0.04em;
}

.bs-gallery__sub {
  margin: 0.25rem 0 0;
  font-size: 0.8rem;
  color: var(--screen-text-secondary);
}

.bs-gallery__active-desc {
  margin: 0.45rem 0 0;
  max-width: 52rem;
  font-size: 0.82rem;
  line-height: 1.55;
  color: var(--screen-text-secondary);
}

.bs-gallery__meta {
  margin-left: 0.75rem;
  padding-left: 0.75rem;
  border-left: 1px solid var(--screen-border-strong);
}

.bs-gallery__head-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-shrink: 0;
}

.bs-gallery__fullscreen {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.45rem 1rem;
  border: 1px solid var(--screen-fullscreen-border);
  border-radius: var(--radius-md);
  background: var(--screen-fullscreen-bg);
  color: var(--screen-accent-soft);
  font-size: 0.8rem;
  cursor: pointer;
  transition: background 0.2s ease;
}

.bs-gallery__fullscreen-icon {
  font-size: 0.9rem;
}

.bs-gallery__fullscreen:hover {
  background: var(--screen-fullscreen-hover-bg);
}

.bs-gallery__notice {
  margin: 0;
  padding: 0.55rem 0.8rem;
  border: 1px solid var(--screen-border-strong);
  border-radius: var(--radius-md);
  background: var(--screen-card);
  color: var(--screen-error-text);
  font-size: 0.8rem;
}

.bs-gallery__body {
  display: flex;
  gap: 1rem;
  flex: 1;
  min-height: 0;
  align-items: stretch;
}

.bs-gallery__rail {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
  width: 15rem;
  flex-shrink: 0;
  max-height: 46rem;
  overflow-y: auto;
  padding-right: 0.25rem;
}

.bs-gallery__card {
  display: flex;
  gap: 0.65rem;
  padding: 0.55rem;
  text-align: left;
  border: 1px solid var(--screen-border);
  border-radius: var(--radius-lg);
  background: var(--screen-card);
  color: inherit;
  cursor: pointer;
  transition: border-color 0.2s ease, background 0.2s ease;
}

.bs-gallery__card:hover {
  border-color: var(--screen-card-hover-border);
}

.bs-gallery__card.is-active {
  border-color: var(--screen-card-active-border);
  background: var(--screen-card-active-bg);
}

.bs-gallery__thumb {
  width: 3.4rem;
  height: 2.4rem;
  object-fit: cover;
  border-radius: var(--radius-sm);
  flex-shrink: 0;
  background: var(--screen-thumb);
}

.bs-gallery__thumb--fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.1rem;
  font-weight: 600;
  color: var(--screen-accent-soft);
  border: 1px solid var(--screen-fullscreen-border);
}

.bs-gallery__card-body {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  min-width: 0;
}

.bs-gallery__card-title {
  font-size: 0.8rem;
  font-weight: 600;
  line-height: 1.3;
}

.bs-gallery__card-desc {
  display: -webkit-box;
  overflow: hidden;
  font-size: 0.72rem;
  line-height: 1.45;
  color: var(--screen-text-secondary);
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.bs-gallery__card-label {
  font-size: 0.62rem;
  letter-spacing: 0.12em;
  color: var(--screen-text-muted);
}

.bs-gallery__card-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
}

.bs-gallery__card-tags i {
  font-style: normal;
  font-size: 0.62rem;
  padding: 0.05rem 0.35rem;
  border-radius: var(--radius-sm);
  background: var(--screen-chip-bg);
  color: var(--screen-text-secondary);
}

.bs-gallery__stage {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
}

.bs-gallery__comp-stage {
  position: relative;
  width: 100%;
  max-width: 100%;
  margin: 0 auto;
  border: 1px solid var(--screen-border);
  border-radius: var(--radius-lg);
  overflow: hidden;
  box-shadow: var(--screen-shadow);
  background: var(--screen-stage);
}

.bs-gallery__comp-stage > :deep(*) {
  width: 100%;
  height: 100%;
}

.bs-gallery__error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin: 0.75rem 0 0;
  padding: 0.6rem 0.8rem;
  border: 1px solid var(--screen-border-strong);
  border-radius: var(--radius-md);
  background: var(--screen-card);
  font-size: 0.8rem;
  color: var(--screen-error-text);
}

.bs-gallery__error-retry,
.bs-gallery__reload {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  flex-shrink: 0;
  padding: 0.4rem 0.75rem;
  border: 1px solid var(--screen-fullscreen-border);
  border-radius: var(--radius-md);
  background: var(--screen-fullscreen-bg);
  color: var(--screen-accent-soft);
  font-size: 0.8rem;
  cursor: pointer;
}

.bs-gallery__error-retry:hover:not(:disabled),
.bs-gallery__reload:hover:not(:disabled) {
  background: var(--screen-fullscreen-hover-bg);
}

.bs-gallery__error-retry:disabled,
.bs-gallery__reload:disabled {
  cursor: wait;
  opacity: 0.6;
}

.bs-gallery__stage-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 0.75rem;
}

@media (prefers-reduced-motion: reduce) {
  .bs-gallery__card,
  .bs-gallery__fullscreen {
    transition: none;
  }
}

@media (max-width: 960px) {
  .bs-gallery__body {
    flex-direction: column;
  }

  .bs-gallery__rail {
    width: 100%;
    flex-direction: row;
    overflow-x: auto;
    max-height: none;
  }

  .bs-gallery__card {
    min-width: 14rem;
  }
}
</style>
