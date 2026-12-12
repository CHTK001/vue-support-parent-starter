<template>
  <el-tooltip placement="bottom" :show-after="200">
    <template #content>
      <div class="koi-codec-badge__tip">
        <div>算法：{{ codec.type }}</div>
        <div>请求加密：{{ codec.requestOpen ? "开启" : "关闭" }}</div>
        <div>响应加密：{{ codec.responseOpen ? "开启" : "关闭" }}</div>
        <div>分片传输：{{ codec.traceOpen ? "开启" : "关闭" }}</div>
        <div>浏览器挑战：{{ codec.sniffOpen ? "开启" : "关闭" }}</div>
        <div class="koi-codec-badge__hint">开关在系统配置页修改，当前值来自前端运行时</div>
      </div>
    </template>
    <span
      class="koi-codec-badge"
      :class="`is-${tone}`"
      :aria-label="`传输加密 ${codec.type}，请求${codec.requestOpen ? '开' : '关'}，响应${codec.responseOpen ? '开' : '关'}，分片${codec.traceOpen ? '开' : '关'}，挑战${codec.sniffOpen ? '开' : '关'}`"
    >
      <span class="koi-codec-badge__dot" aria-hidden="true"></span>
      <span class="koi-codec-badge__text">{{ displayLabel }}</span>
    </span>
  </el-tooltip>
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
import {
  getHttpCodecRuntime,
  subscribeHttpCodecRuntime,
  type HttpCodecRuntime,
} from "@repo/core";

const codec = ref<Readonly<HttpCodecRuntime>>({ ...getHttpCodecRuntime() });
let unsubscribe: (() => void) | null = null;

onMounted(() => {
  unsubscribe = subscribeHttpCodecRuntime((snapshot) => {
    codec.value = { ...snapshot };
  });
});

onBeforeUnmount(() => {
  unsubscribe?.();
  unsubscribe = null;
});

/** 任一方向开启为 success，全关为 info，避免「看起来像没配」与真关闭混淆时给出明确语义 */
const tone = computed<"success" | "info">(() =>
  codec.value.requestOpen || codec.value.responseOpen || codec.value.traceOpen || codec.value.sniffOpen
    ? "success"
    : "info",
);

const displayLabel = computed(() => {
  const c = codec.value;
  const parts: string[] = [c.type];
  parts.push(`请求${c.requestOpen ? "开" : "关"}`);
  parts.push(`响应${c.responseOpen ? "开" : "关"}`);
  if (c.traceOpen) parts.push("分片开");
  if (c.sniffOpen) parts.push("挑战开");
  return parts.join(" · ");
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
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  user-select: none;
  border: 1px solid transparent;
  border-radius: 11px;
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

@media (prefers-reduced-motion: reduce) {
  .koi-codec-badge {
    transition: none;
  }
}
</style>
