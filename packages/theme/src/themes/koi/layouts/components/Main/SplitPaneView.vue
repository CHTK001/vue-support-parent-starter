<template>
  <div class="split-pane-view">
    <div v-if="error" class="split-pane-view__error" role="alert">
      <span>{{ error }}</span>
      <button type="button" class="split-pane-view__retry" @click="retry">重新加载</button>
    </div>
    <div v-else-if="loading" class="split-pane-view__loading" aria-busy="true">
      <span class="split-pane-view__spin" aria-hidden="true" />
      <span>正在加载页面…</span>
    </div>
    <component v-else-if="resolved" :is="resolved" />
  </div>
</template>

<script setup lang="ts">
import { defineAsyncComponent, ref, watch } from "vue";
import type { Component } from "vue";
import { useRouter } from "vue-router";

const props = defineProps<{ path: string }>();
const router = useRouter();
const loading = ref(false);
const error = ref<string | null>(null);
const resolved = ref<Component | null>(null);
let loadSeq = 0;

function unwrap(mod: unknown): Component {
  const m = mod as { default?: Component } | null;
  if (m && m.default) return m.default;
  return mod as Component;
}

function resolveRaw(): unknown {
  try {
    const route = router.resolve(props.path);
      const lastMatched = route.matched[route.matched.length - 1];
      return lastMatched?.components?.default ?? null;
  } catch {
    return null;
  }
}

async function load() {
  const seq = ++loadSeq;
  error.value = null;
  resolved.value = null;
  const raw = resolveRaw();
  if (raw == null) {
    loading.value = false;
    error.value = "无法打开该页签";
    return;
  }
  if (typeof raw === "function") {
    loading.value = true;
    try {
      const comp = defineAsyncComponent({
        loader: () => (raw as () => Promise<unknown>)().then(unwrap),
        delay: 0,
      });
      if (seq !== loadSeq) return;
      resolved.value = comp as unknown as Component;
    } catch {
      if (seq !== loadSeq) return;
      error.value = "页面加载失败，请重试";
    } finally {
      if (seq === loadSeq) loading.value = false;
    }
    return;
  }
  const obj = raw as Record<string, unknown>;
  const asyncResolved = obj.__asyncResolved as Component | undefined;
  resolved.value = (asyncResolved ?? (raw as Component)) as Component;
  loading.value = false;
}

function retry() {
  void load();
}

watch(() => props.path, () => { void load(); }, { immediate: true });
</script>

<style scoped>
.split-pane-view {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
}
.split-pane-view__loading,
.split-pane-view__error {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  flex: 1;
  min-height: 160px;
  color: var(--text-secondary);
  font-size: var(--font-size-small);
}
.split-pane-view__spin {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 2px solid var(--border-default);
  border-top-color: var(--brand-500);
  animation: split-pane-spin 0.8s linear infinite;
}
.split-pane-view__retry {
  border: 1px solid var(--border-default);
  background: var(--bg-container);
  color: var(--brand-600);
  border-radius: var(--radius-sm);
  padding: 4px 12px;
  font-size: var(--font-size-small);
  cursor: pointer;
}
.split-pane-view__retry:hover { border-color: var(--brand-500); }
@keyframes split-pane-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) {
  .split-pane-view__spin { animation: none; }
}
</style>
