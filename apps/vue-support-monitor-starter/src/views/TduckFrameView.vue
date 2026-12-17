<script setup lang="ts">
/**
 * TDUCK 低代码表单平台（iframe 嵌入）。
 *
 * 令牌由宿主经 postMessage 注入：TDUCK 侧只认这条通道，不再自行登录。
 * 目标源必须写死（不能 '*'），并由 VITE_TDUCK_URL 指定地址。
 */
import { computed, onBeforeUnmount, ref } from "vue";
import { getAccessToken } from "@repo/utils";

const TDUCK_URL = (import.meta.env.VITE_TDUCK_URL as string | undefined) || "http://127.0.0.1:8787/";
const TDUCK_ORIGIN = new URL(TDUCK_URL).origin;

const frame = ref<HTMLIFrameElement | null>(null);
const loaded = ref(false);
const error = ref("");

const stateText = computed(() => (error.value ? error.value : loaded.value ? "已连接" : "正在载入 TDUCK…"));

/** 从宿主存储里取昵称（取不到就用占位，不伪造身份） */
function displayName(): string {
  try {
    const raw = localStorage.getItem("system:userInfo");
    if (raw) {
      const parsed = JSON.parse(raw) as { sysUserNickname?: string; nickname?: string; username?: string };
      return parsed.sysUserNickname || parsed.nickname || parsed.username || "平台用户";
    }
  } catch {
    /* 忽略解析失败 */
  }
  return "平台用户";
}

/** iframe 每次加载后注入令牌（刷新/重新挂载都能恢复） */
function injectToken(): void {
  const target = frame.value?.contentWindow;
  if (!target) {
    return;
  }
  const token = getAccessToken();
  if (!token) {
    error.value = "未获取到登录令牌，请重新登录后再打开";
    return;
  }
  error.value = "";
  target.postMessage({ type: "tduck-token", token, name: displayName() }, TDUCK_ORIGIN);
}

function onLoad(): void {
  loaded.value = true;
  injectToken();
}

onBeforeUnmount(() => {
  // 退出宿主页面时通知 TDUCK 丢弃内存令牌
  frame.value?.contentWindow?.postMessage({ type: "tduck-logout" }, TDUCK_ORIGIN);
});
</script>

<template>
  <div class="tduck-frame">
    <p class="tduck-frame__state" :class="{ 'is-error': !!error }">{{ stateText }}</p>
    <iframe
      ref="frame"
      class="tduck-frame__iframe"
      :src="TDUCK_URL"
      title="TDUCK 表单平台"
      allow="clipboard-read; clipboard-write"
      @load="onLoad"
    />
  </div>
</template>

<style scoped>
.tduck-frame {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}
.tduck-frame__state {
  margin: 0;
  padding: 4px 8px;
  color: var(--text-tertiary);
  font-size: 12px;
}
.tduck-frame__state.is-error {
  color: var(--status-danger);
}
.tduck-frame__iframe {
  flex: 1 1 auto;
  width: 100%;
  min-height: 0;
  border: 0;
}
</style>
