<template>
  <el-popover v-model:visible="popoverVisible" placement="bottom" :width="280" trigger="click" :show-after="0">
    <template #reference>
      <button
        type="button"
        class="koi-codec-badge"
        :class="`is-${tone}`"
        :aria-label="ariaLabel"
        :aria-expanded="popoverVisible"
        :title="ariaLabel"
        @click="popoverVisible = !popoverVisible"
      >
        <span class="koi-codec-badge__dot" aria-hidden="true"></span>
        <span class="koi-codec-badge__text">{{ displayLabel }}</span>
      </button>
    </template>
    <div class="koi-codec-badge__tip" role="dialog" :aria-label="ariaLabel">
      <div>{{ t("header.codecBadge.sync") }}：{{ syncLabel }}</div>
      <div v-if="lastSyncedText">{{ t("header.codecBadge.lastSynced") }}：{{ lastSyncedText }}</div>
      <div v-if="codec.lastSyncError" class="koi-codec-badge__error">{{ codec.lastSyncError }}</div>
      <div>{{ t("header.codecBadge.algorithm") }}：{{ codec.type }}</div>
      <div>{{ t("header.codecBadge.request") }}：{{ codec.requestOpen ? t("header.codecBadge.on") : t("header.codecBadge.off") }}</div>
      <div>{{ t("header.codecBadge.response") }}：{{ codec.responseOpen ? t("header.codecBadge.on") : t("header.codecBadge.off") }}</div>
      <div>{{ t("header.codecBadge.trace") }}：{{ codec.traceOpen ? t("header.codecBadge.on") : t("header.codecBadge.off") }}</div>
      <div>{{ t("header.codecBadge.sniff") }}：{{ codec.sniffOpen ? t("header.codecBadge.on") : t("header.codecBadge.off") }}</div>
      <div class="koi-codec-badge__hint">{{ t("header.codecBadge.hint") }}</div>
      <div class="koi-codec-badge__actions">
        <ReButton type="primary" plain icon="Refresh" :loading="resyncing" @click="resync">
          {{ t("header.codecBadge.resync") }}
        </ReButton>
        <ReButton plain icon="Setting" @click="goSystemConfig">
          {{ t("header.codecBadge.goConfig") }}
        </ReButton>
      </div>
    </div>
  </el-popover>
</template>

<script setup lang="ts">
/**
 * 顶栏传输加密状态徽标（算法 + 请求/响应/分片/挑战四态）。
 *
 * <p>状态只读前端 codec 运行时（{@code @repo/core} 的 httpCodecRuntime），
 * 不额外发请求：运行时由设置拉取填充，开关在系统配置页保存后下一次
 * 设置刷新即更新。仅在 app.yaml `other.toolbar.items` 显式列出
 * `codecBadge` 时渲染（见 headerItems.ts 的 HEADER_EXTRA_ITEMS），存量应用不受影响。</p>
 */
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useRouter } from "vue-router";
import {
  getHttpCodecRuntime,
  subscribeHttpCodecRuntime,
  refreshHttpCodecSetting,
  type HttpCodecRuntime,
  type HttpCodecSyncState,
} from "@repo/core";
import ReButton from "@repo/ui/re-button";

const { t } = useI18n();
const router = useRouter();

const codec = ref<Readonly<HttpCodecRuntime>>({ ...getHttpCodecRuntime() });
const popoverVisible = ref(false);
const resyncing = ref(false);
let unsubscribe: (() => void) | null = null;

async function resync(): Promise<void> {
  if (resyncing.value) return;
  resyncing.value = true;
  try {
    await refreshHttpCodecSetting();
  } finally {
    resyncing.value = false;
  }
}

function goSystemConfig(): void {
  popoverVisible.value = false;
  void router.push("/system/config").catch(() => {
    window.location.hash = "#/system/config";
  });
}

onMounted(() => {
  unsubscribe = subscribeHttpCodecRuntime((snapshot) => {
    codec.value = { ...snapshot };
  });
});

onBeforeUnmount(() => {
  unsubscribe?.();
  unsubscribe = null;
});

const SYNC_I18N_KEY: Record<HttpCodecSyncState, string> = {
  never: "header.codecBadge.syncNever",
  syncing: "header.codecBadge.syncing",
  synced: "header.codecBadge.synced",
  stale: "header.codecBadge.stale",
  error: "header.codecBadge.syncError",
};
const syncLabel = computed(() => t(SYNC_I18N_KEY[codec.value.syncState] ?? "header.codecBadge.syncNever"));
const lastSyncedText = computed(() => {
  const at = codec.value.lastSyncedAt;
  if (!at) return "";
  return new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
});

/** 未同步/失败优先 warning，避免把默认快照误读成后端真值；已同步且有任一开启为 success，全关为 info */
const tone = computed<"success" | "info" | "warning">(() => {
  if (codec.value.syncState === "never" || codec.value.syncState === "error") return "warning";
  if (codec.value.syncState === "stale") return "warning";
  return codec.value.requestOpen || codec.value.responseOpen || codec.value.traceOpen || codec.value.sniffOpen
    ? "success"
    : "info";
});

const stateWord = (on: boolean) => (on ? t("header.codecBadge.open") : t("header.codecBadge.close"));

const ariaLabel = computed(() =>
  t("header.codecBadge.aria", {
    type: codec.value.type,
    request: stateWord(codec.value.requestOpen),
    response: stateWord(codec.value.responseOpen),
    trace: stateWord(codec.value.traceOpen),
    sniff: stateWord(codec.value.sniffOpen),
  }) + `，${t("header.codecBadge.sync")}：${syncLabel.value}`,
);

const displayLabel = computed(() => {
  const c = codec.value;
  if (c.syncState === "never" || c.syncState === "error") return t("header.codecBadge.unsynced");
  if (c.syncState === "syncing" && !c.lastSyncedAt) return t("header.codecBadge.syncingShort");
  const syncSuffix = c.syncState === "stale" ? ` · ${t("header.codecBadge.staleShort")}` : "";
  const parts: string[] = [c.type];
  parts.push(`${t("header.codecBadge.request")}${stateWord(c.requestOpen)}`);
  parts.push(`${t("header.codecBadge.response")}${stateWord(c.responseOpen)}`);
  if (c.traceOpen) parts.push(`${t("header.codecBadge.trace")}${stateWord(true)}`);
  if (c.sniffOpen) parts.push(`${t("header.codecBadge.sniff")}${stateWord(true)}`);
  return parts.join(" · ") + syncSuffix;
});
</script>

<style lang="scss" scoped>
.koi-codec-badge {
  display: inline-flex;
  flex-shrink: 0;
  gap: 5px;
  align-items: center;
  height: 22px;
  padding: 0 8px;
  font: inherit;
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  user-select: none;
  cursor: pointer;
  border: 1px solid transparent;
  border-radius: 11px;
  background: transparent;
}

.koi-codec-badge__dot {
  width: 6px;
  height: 6px;
  background: currentcolor;
  border-radius: 50%;
}

.koi-codec-badge__text {
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.koi-codec-badge.is-success {
  color: var(--el-color-success);
  background: color-mix(in srgb, var(--el-color-success) 12%, transparent);
  border-color: color-mix(in srgb, var(--el-color-success) 32%, transparent);
}

.koi-codec-badge.is-info {
  color: var(--el-color-info);
  background: color-mix(in srgb, var(--el-color-info) 12%, transparent);
  border-color: color-mix(in srgb, var(--el-color-info) 32%, transparent);
}

.koi-codec-badge.is-warning {
  color: var(--el-color-warning);
  background: color-mix(in srgb, var(--el-color-warning) 12%, transparent);
  border-color: color-mix(in srgb, var(--el-color-warning) 32%, transparent);
}

.koi-codec-badge__tip {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 12px;
  line-height: 1.5;
}

.koi-codec-badge__hint {
  margin-top: 4px;
  color: var(--el-text-color-secondary);
  font-size: 11px;
}

.koi-codec-badge__error {
  color: var(--el-color-warning);
  word-break: break-all;
}

.koi-codec-badge__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 10px;
}

@media (prefers-reduced-motion: reduce) {
  .koi-codec-badge {
    transition: none;
  }
}
</style>
