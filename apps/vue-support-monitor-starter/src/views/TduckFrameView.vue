<script setup lang="ts">
/**
 * TDUCK 低代码表单平台（iframe 嵌入）。
 *
 * 嵌入约定（与 TDUCK 前端 `utils/embed.js` 对应）：
 * - iframe 地址带 `?embed=1`，TDUCK 隐藏自己的品牌顶栏与左侧菜单，内容区吃满；
 * - 导航由宿主菜单驱动：路由 `meta.tduckPath` 变化时 postMessage `tduck-navigate`；
 * - 令牌与设计令牌都在 iframe load 后注入，目标源写死（不能 `'*'`）。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { getAccessToken } from "@repo/utils";

const TDUCK_URL = (import.meta.env.VITE_TDUCK_URL as string | undefined) || "http://127.0.0.1:8787/";
const TDUCK_ORIGIN = new URL(TDUCK_URL).origin;
const EMBED_SRC = `${TDUCK_URL}${TDUCK_URL.includes("?") ? "&" : "?"}embed=1`;

const route = useRoute();
const frame = ref<HTMLIFrameElement | null>(null);
const loaded = ref(false);
const error = ref("");

const stateText = computed(() => (error.value ? error.value : loaded.value ? "已连接" : "正在载入 TDUCK…"));
const currentPath = computed(() => (route.meta.tduckPath as string | undefined) || "/home");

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

/** 读取平台设计令牌（koi 变量），交给 TDUCK 覆盖自身与 Element UI 的外观 */
function readTheme() {
  const style = getComputedStyle(document.documentElement);
  const pick = (...names: string[]) => {
    for (const name of names) {
      const value = style.getPropertyValue(name).trim();
      if (value) return value;
    }
    return "";
  };
  return {
    brand: pick("--brand-500", "--el-color-primary"),
    brandStrong: pick("--brand-600"),
    brandSoft: pick("--brand-50"),
    bgPage: pick("--bg-page", "--bg-body"),
    bgCard: pick("--bg-container", "--el-bg-color"),
    bgFill: pick("--bg-fill", "--el-fill-color-light"),
    bgHover: pick("--bg-hover"),
    textPrimary: pick("--text-primary", "--el-text-color-primary"),
    textSecondary: pick("--text-secondary"),
    textTertiary: pick("--text-tertiary"),
    textInverse: pick("--text-inverse"),
    border: pick("--border-default", "--el-border-color"),
    borderStrong: pick("--border-strong", "--border-default"),
    borderSubtle: pick("--border-subtle"),
    radiusMd: pick("--radius-md"),
    radiusLg: pick("--radius-lg"),
    shadowCard: pick("--shadow-sm", "--shadow-md"),
    shadowRaised: pick("--shadow-md", "--shadow-lg"),
    shadowBrand: pick("--shadow-brand"),
    focusRing: pick("--focus-ring"),
    statusSuccess: pick("--status-success"),
    statusWarning: pick("--status-warning"),
    statusError: pick("--status-error"),
    statusErrorBg: pick("--status-error-bg"),
    statusErrorText: pick("--status-error-text"),
    selectionBg: pick("--selection-bg"),
    fontFamily: pick("--font-family-base"),
    dark: document.documentElement.classList.contains("dark"),
  };
}

function post(message: Record<string, unknown>): void {
  frame.value?.contentWindow?.postMessage(message, TDUCK_ORIGIN);
}

/** iframe 每次加载后注入令牌、主题与当前路由（刷新/重新挂载都能恢复） */
function syncFrame(): void {
  const token = getAccessToken();
  if (!token) {
    error.value = "未获取到登录令牌，请重新登录后再打开";
    return;
  }
  error.value = "";
  // 先发主题和菜单路由。首帧守卫收到 token 时可能立即 reload，若 token 先发，
  // 紧随其后的 theme/navigate 会落在正在卸载的旧文档中而丢失。
  post({ type: "tduck-theme", tokens: readTheme() });
  post({ type: "tduck-navigate", path: currentPath.value });
  post({ type: "tduck-token", token, name: displayName() });
}

function onLoad(): void {
  loaded.value = true;
  syncFrame();
}

// 宿主菜单切换时驱动 iframe 内路由（组件会被复用，不能只靠 iframe load）
watch(currentPath, (path) => post({ type: "tduck-navigate", path }));
// 明暗主题切换时同步一次设计令牌（class 变化不是响应式的，用 MutationObserver 观察）
let themeObserver: MutationObserver | null = null;
onMounted(() => {
  themeObserver = new MutationObserver(() => post({ type: "tduck-theme", tokens: readTheme() }));
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
});

onBeforeUnmount(() => {
  themeObserver?.disconnect();
  themeObserver = null;
  // 退出宿主页面时通知 TDUCK 丢弃内存令牌
  post({ type: "tduck-logout" });
});
</script>

<template>
  <div class="tduck-frame">
    <p v-if="!loaded || error" class="tduck-frame__state" :class="{ 'is-error': !!error }">{{ stateText }}</p>
    <iframe
      ref="frame"
      class="tduck-frame__iframe"
      :src="EMBED_SRC"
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
