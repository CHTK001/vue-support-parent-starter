<template>
  <!--
    会话初始化占位（消息还没拉回来 / 正在打开会话时显示）。

    视觉上与「思考中」同一套语言：品牌渐变头像块 + 星芒流光状态词 + 三点气泡，
    取代原先整屏灰条骨架屏。这里不伪造任何消息正文：三点表达「还在加载」，
    下方的浅色占位条只表示「消息区即将出现」。
  -->
  <div class="session-init" role="status">
    <div class="session-init__head">
      <span class="session-init__avatar" aria-hidden="true"><i></i></span>
      <ThinkingLine class="session-init__line" active-text="正在加载会话…" :done="false" aria-hidden="true" />
    </div>

    <div class="session-init__bubble" aria-hidden="true">
      <span class="session-init__dots"><i></i><i></i><i></i></span>
    </div>

    <div class="session-init__ghost" aria-hidden="true">
      <i v-for="n in lineCount" :key="n" :style="{ width: n % 2 === 1 ? '72%' : '46%' }"></i>
    </div>

    <span class="sr-only">正在加载会话</span>
  </div>
</template>

<script setup lang="ts">
/**
 * 会话初始化占位。
 *
 * <p>{@code count} 保留原骨架屏语义：表示「预计出现的消息行数」，这里换算成
 * 浅色占位线条数；真正的活动感由星芒 + 三点承担。</p>
 */
import { computed } from 'vue'
import ThinkingLine from './message-item/ThinkingLine.vue'

const props = withDefaults(
  defineProps<{
    /** 预计消息行数（页面按历史条数传入），换算成占位线条数 */
    count?: number
  }>(),
  { count: 2 },
)

const lineCount = computed(() => Math.max(2, Math.min(8, props.count * 2)))
</script>

<style scoped>
.session-init {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 8px 0;
  animation: session-init-in 0.45s var(--ease-out) backwards;
}

.session-init__head {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 10px;
}

/* 品牌渐变头像块：与消息头像同尺寸档，角上一个菱形标记 */
.session-init__avatar {
  position: relative;
  display: grid;
  width: 30px;
  height: 30px;
  flex: none;
  place-items: center;
  border-radius: 10px;
  background: var(--brand-gradient);
  box-shadow: var(--shadow-sm);
  animation: session-init-glow 1.6s ease-in-out infinite;
}

.session-init__avatar i {
  width: 12px;
  height: 12px;
  border-radius: 3px;
  background: var(--text-inverse);
  transform: rotate(45deg);
}

.session-init__line {
  min-width: 0;
}

/* 三点气泡：AI 侧内容位的“正在来”表达 */
.session-init__bubble {
  display: inline-flex;
  width: fit-content;
  margin-left: 40px;
  padding: 10px 12px;
  border-radius: 14px;
  background: var(--bg-fill);
}

.session-init__dots {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.session-init__dots i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--text-tertiary);
  animation: session-init-bounce 1.1s ease-in-out infinite;
}

.session-init__dots i:nth-child(2) {
  animation-delay: 0.15s;
}

.session-init__dots i:nth-child(3) {
  animation-delay: 0.3s;
}

/* 消息区占位条：低对比，只交代「下面会有内容」 */
.session-init__ghost {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-left: 40px;
  padding-top: 2px;
}

.session-init__ghost i {
  height: 12px;
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--text-primary) 7%, transparent);
  animation: session-init-breathe 2s ease-in-out infinite;
}

@keyframes session-init-bounce {
  0%,
  60%,
  100% {
    transform: none;
    opacity: 0.45;
  }

  30% {
    transform: translateY(-5px);
    opacity: 1;
  }
}

@keyframes session-init-glow {
  50% {
    box-shadow: 0 0 0 5px var(--brand-100);
  }
}

@keyframes session-init-breathe {
  50% {
    opacity: 0.55;
  }
}

@keyframes session-init-in {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
}

@media (prefers-reduced-motion: reduce) {
  .session-init,
  .session-init *,
  .session-init *::before,
  .session-init *::after {
    animation: none !important;
    transition-duration: 0.001ms !important;
  }

  .session-init__ghost i {
    opacity: 0.8;
  }
}
</style>
