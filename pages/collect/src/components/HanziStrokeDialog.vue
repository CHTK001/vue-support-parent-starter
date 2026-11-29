<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import ReButton from "@repo/ui/re-button";
import ReDialog from "@repo/ui/re-dialog";
import type { HanziStrokeData } from "../utils/strokeData";

const props = withDefaults(
  defineProps<{
    modelValue: boolean;
    character: string;
    /** 真实笔画数据源；返回 null 时显示可重试空态。 */
    loadStrokeData?: (char: string) => Promise<HanziStrokeData | null>;
  }>(),
  {
    character: "",
    loadStrokeData: undefined,
  },
);

const emit = defineEmits<{ (e: "update:modelValue", v: boolean): void }>();

const visible = computed({
  get: () => props.modelValue,
  set: (v: boolean) => emit("update:modelValue", v),
});

const data = ref<HanziStrokeData | null>(null);
const error = ref("");
const loading = ref(false);
const activeTab = ref<"split" | "animate">("split");
const currentStroke = ref(0);
const playing = ref(false);
let timer: ReturnType<typeof setInterval> | null = null;
let loadSeq = 0;

function charOf(): string {
  return (props.character || "").trim().charAt(0);
}

async function load(): Promise<void> {
  const seq = ++loadSeq;
  const ch = charOf();
  stop();
  loading.value = false;
  error.value = "";
  data.value = null;
  currentStroke.value = 0;
  if (!ch) return;
  loading.value = true;
  try {
    const external = props.loadStrokeData ? await props.loadStrokeData(ch) : null;
    if (seq !== loadSeq || !props.modelValue) return;
    if (external?.char === ch && external.strokes.length) {
      data.value = external;
    } else {
      error.value = `暂时无法加载“${ch}”的真实笔顺，请稍后重试。`;
    }
  } catch {
    if (seq === loadSeq && props.modelValue) {
      error.value = `暂时无法加载“${ch}”的真实笔顺，请稍后重试。`;
    }
  } finally {
    if (seq === loadSeq) loading.value = false;
  }
}

watch(
  () => [props.modelValue, props.character] as const,
  ([open]) => {
    activeTab.value = "split";
    if (open) void load();
    else {
      ++loadSeq;
      stop();
      loading.value = false;
      data.value = null;
      error.value = "";
      currentStroke.value = 0;
    }
  },
  { immediate: true },
);

function play(): void {
  if (!data.value || playing.value) return;
  if (currentStroke.value >= data.value.strokes.length) currentStroke.value = 0;
  playing.value = true;
  timer = setInterval(() => {
    if (!data.value) {
      stop();
      return;
    }
    if (currentStroke.value >= data.value.strokes.length) {
      stop();
      return;
    }
    currentStroke.value += 1;
  }, 600);
}

function stop(): void {
  playing.value = false;
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

function togglePlay(): void {
  if (playing.value) stop();
  else play();
}

function reset(): void {
  stop();
  currentStroke.value = 0;
}

onBeforeUnmount(() => {
  ++loadSeq;
  stop();
});
</script>

<template>
  <ReDialog
    :model-value="visible"
    title="汉字笔顺 · 按顺序笔画"
    width="560px"
    top="8vh"
    footer-hidden
    @update:model-value="visible = $event"
  >
    <div v-loading="loading" class="hs">
      <template v-if="data">
        <div class="hs__head">
          <span class="hs__char">{{ data.char }}</span>
          <span class="hs__meta">{{ data.strokes.length }} 画 · 按书写顺序</span>
        </div>

        <div class="hs__tabs">
          <button
            type="button"
            class="hs__tab"
            :class="{ 'is-active': activeTab === 'split' }"
            @click="activeTab = 'split'"
          >
            按顺序分解
          </button>
          <button
            type="button"
            class="hs__tab"
            :class="{ 'is-active': activeTab === 'animate' }"
            @click="activeTab = 'animate'"
          >
            逐笔动画
          </button>
        </div>

        <template v-if="activeTab === 'split'">
          <svg class="hs__svg" viewBox="0 0 100 100" role="img" aria-label="按笔画顺序分解">
            <template v-for="(stroke, idx) in data.strokes" :key="idx">
              <path
                :d="stroke.path"
                class="hs-stroke"
                :class="{ 'is-muted': idx !== currentStroke }"
              />
            </template>
          </svg>
          <div class="hs__steps">
            <button
              v-for="(stroke, idx) in data.strokes"
              :key="idx"
              type="button"
              class="hs__step"
              :class="{ 'is-active': idx === currentStroke }"
              @click="currentStroke = idx"
            >
              {{ idx + 1 }}. {{ stroke.label }}
            </button>
          </div>
        </template>

        <template v-else>
          <svg class="hs__svg" viewBox="0 0 100 100" role="img" aria-label="逐笔书写动画">
            <template v-for="(stroke, idx) in data.strokes" :key="idx">
              <path
                :d="stroke.path"
                class="hs-stroke hs-stroke--ghost"
              />
              <path
                v-if="idx < currentStroke"
                :d="stroke.path"
                class="hs-stroke hs-stroke--done"
              />
            </template>
            <path
              v-if="currentStroke > 0"
              :d="data.strokes[currentStroke - 1].path"
              class="hs-stroke hs-stroke--writing"
            />
          </svg>
          <div class="hs__controls">
            <ReButton :icon="playing ? 'VideoPause' : 'VideoPlay'" @click="togglePlay">
              {{ playing ? "暂停" : "播放" }}
            </ReButton>
            <ReButton icon="RefreshLeft" @click="reset">重播</ReButton>
          </div>
          <div class="hs__meta">第 {{ currentStroke }} / {{ data.strokes.length }} 笔</div>
        </template>
      </template>

      <div v-else-if="error" class="hs__empty" role="alert">
        <p>{{ error }}</p>
        <ReButton icon="Refresh" @click="load">重试</ReButton>
      </div>
    </div>
  </ReDialog>
</template>

<style scoped>
.hs {
  min-height: 300px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.hs__head {
  display: flex;
  align-items: baseline;
  gap: 12px;
}
.hs__char {
  font-size: 44px;
  line-height: 1;
  color: var(--el-text-color-primary);
}
.hs__meta {
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.hs__tabs {
  display: flex;
  gap: 8px;
}
.hs__tab {
  border: 1px solid var(--el-border-color);
  background: var(--el-bg-color);
  color: var(--el-text-color-regular);
  border-radius: var(--radius-sm);
  padding: 5px 12px;
  font-size: 13px;
  cursor: pointer;
  transition: color 0.2s, border-color 0.2s;
}
.hs__tab.is-active {
  color: var(--el-color-primary);
  border-color: var(--el-color-primary);
}
.hs__svg {
  width: 100%;
  height: 300px;
  background: var(--el-fill-color-lighter);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--radius-sm);
}
.hs-stroke {
  fill: none;
  stroke: var(--text-tertiary);
  stroke-width: 5;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition: opacity 0.2s, stroke 0.2s;
}
.hs-stroke.is-muted {
  opacity: 0.28;
}
.hs-stroke--ghost {
  opacity: 0.12;
}
.hs-stroke--done {
  stroke: var(--el-color-info);
  opacity: 0.85;
}
.hs-stroke--writing {
  stroke: var(--el-color-primary);
  stroke-width: 6;
  opacity: 1;
}
.hs__steps {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.hs__step {
  border: 1px solid var(--el-border-color);
  background: var(--el-bg-color);
  border-radius: var(--radius-sm);
  padding: 4px 8px;
  font-size: 12px;
  cursor: pointer;
}
.hs__step.is-active {
  color: var(--text-inverse);
  background: var(--el-color-primary);
  border-color: var(--el-color-primary);
}
.hs__controls {
  display: flex;
  gap: 8px;
}
.hs__empty {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 12px;
  color: var(--el-text-color-secondary);
  padding: 24px 0;
}
.hs__empty p {
  margin: 0;
}
</style>
