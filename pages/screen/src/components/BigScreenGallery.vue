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
  activeId,
  async (id) => {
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
        loadError.value = error instanceof Error ? error.message : String(error);
      }
    } finally {
      if (token === loadToken) loading.value = false;
    }
  },
  { immediate: true },
);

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
const stageEl = ref<HTMLElement | null>(null);
const fullscreen = ref(false);

function toggleFullscreen(): void {
  const el = stageEl.value;
  if (!el) return;
  if (document.fullscreenElement) {
    void document.exitFullscreen();
  } else {
    void el.requestFullscreen?.();
  }
}

function syncFullscreen(): void {
  fullscreen.value = Boolean(document.fullscreenElement);
}

onMounted(() => document.addEventListener("fullscreenchange", syncFullscreen));
onBeforeUnmount(() => document.removeEventListener("fullscreenchange", syncFullscreen));
</script>

<template>
  <div class="bs-gallery">
    <header class="bs-gallery__head">
      <div class="bs-gallery__heading">
        <h2 class="bs-gallery__title">可视化大屏展厅</h2>
        <p class="bs-gallery__sub">
          three-screen-lab 七屏 · 观测台舞台原样呈现
          <span v-if="active" class="bs-gallery__meta">
            {{ active.width }}×{{ active.height }} · {{ CATEGORY_LABELS[active.category] ?? active.category }}
          </span>
        </p>
      </div>
      <button
        type="button"
        class="bs-gallery__fullscreen"
        :aria-pressed="fullscreen"
        @click="toggleFullscreen"
      >
        {{ fullscreen ? "退出全屏" : "全屏" }}
      </button>
    </header>

    <div class="bs-gallery__body">
      <nav class="bs-gallery__rail" aria-label="大屏目录">
        <div role="tablist" aria-label="大屏" aria-orientation="vertical" @keydown="onRailKeydown($event, screens.findIndex((s) => s.id === activeId))">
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
          >
            <span v-if="previewFailed[screen.id]" class="bs-gallery__thumb bs-gallery__thumb--fallback" aria-hidden="true">
              {{ screen.title.slice(0, 1) }}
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
              <span class="bs-gallery__card-label">{{ screen.label }}</span>
              <span class="bs-gallery__card-tags">
                <i v-for="tag in screen.tags" :key="tag">{{ tag }}</i>
              </span>
            </span>
          </button>
        </div>
      </nav>

      <section
        ref="stageEl"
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
          />
          <p v-if="loadError" class="bs-gallery__error" role="alert">大屏装载失败：{{ loadError }}</p>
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
  border-radius: 16px;
  background:
    radial-gradient(1200px 500px at 20% -10%, rgba(56, 189, 248, 0.08), transparent 60%),
    radial-gradient(900px 420px at 90% 0%, rgba(129, 140, 248, 0.07), transparent 55%),
    #070b14;
  color: #e2e8f0;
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
  color: #94a3b8;
}

.bs-gallery__meta {
  margin-left: 0.75rem;
  padding-left: 0.75rem;
  border-left: 1px solid rgba(148, 163, 184, 0.25);
}

.bs-gallery__fullscreen {
  padding: 0.45rem 1rem;
  border: 1px solid rgba(56, 189, 248, 0.35);
  border-radius: 8px;
  background: rgba(56, 189, 248, 0.08);
  color: #7dd3fc;
  font-size: 0.8rem;
  cursor: pointer;
  transition: background 0.2s ease;
}

.bs-gallery__fullscreen:hover {
  background: rgba(56, 189, 248, 0.16);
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
  border: 1px solid rgba(148, 163, 184, 0.14);
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.55);
  color: inherit;
  cursor: pointer;
  transition: border-color 0.2s ease, background 0.2s ease;
}

.bs-gallery__card:hover {
  border-color: rgba(56, 189, 248, 0.4);
}

.bs-gallery__card.is-active {
  border-color: rgba(56, 189, 248, 0.65);
  background: rgba(56, 189, 248, 0.1);
}

.bs-gallery__thumb {
  width: 3.4rem;
  height: 2.4rem;
  object-fit: cover;
  border-radius: 6px;
  flex-shrink: 0;
  background: #0b1220;
}

.bs-gallery__thumb--fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.1rem;
  font-weight: 600;
  color: #7dd3fc;
  border: 1px solid rgba(125, 211, 252, 0.35);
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

.bs-gallery__card-label {
  font-size: 0.62rem;
  letter-spacing: 0.12em;
  color: #64748b;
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
  border-radius: 4px;
  background: rgba(148, 163, 184, 0.12);
  color: #94a3b8;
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
  border: 1px solid rgba(148, 163, 184, 0.16);
  border-radius: 12px;
  overflow: hidden;
  box-shadow: 0 24px 60px rgba(2, 6, 23, 0.55);
  background: #0b0f1a;
}

.bs-gallery__comp-stage > :deep(*) {
  width: 100%;
  height: 100%;
}

.bs-gallery__error {
  margin: 0.75rem 0 0;
  font-size: 0.8rem;
  color: #fca5a5;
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
