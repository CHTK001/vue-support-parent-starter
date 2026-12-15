<template>
  <!--
    会话内联 SVG 卡片：助手正文/工具结果里直接出现的完整 <svg>…</svg>，
    或 ```svg 代码块里的完整 SVG，就地渲染成沙箱预览卡。
    与 MessageOutputHtml 同构：无完整 SVG 静默跳过；截断/半成品不渲染，
    流式结束后再尝试一次（见下 watch）。
  -->
  <div v-if="cards.length || hiddenCount" class="output-svg">
    <section v-for="(item, idx) in cards" :key="item.key" class="output-svg__card">
      <header class="output-svg__head">
        <span class="output-svg__badge">SVG</span>
        <span class="output-svg__name" :title="item.name">{{ item.name }}</span>
        <span class="output-svg__spacer"></span>
        <button
          v-if="idx === cards.length - 1 && hiddenCount && !expanded"
          type="button"
          class="output-svg__more"
          :aria-label="`还有 ${hiddenCount} 张未展示，点击展开`"
          @click="expanded = true"
        >还有 {{ hiddenCount }} 张</button>
      </header>
      <ReSvgPreview :svg="item.svg" :download-name="item.name" title="SVG 预览" />
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import ReSvgPreview from "@repo/ui/re-svg-preview";
import type { Message } from "@/utils/messageUtils";

/**
 * 会话内联 SVG 渲染。
 *
 * <p><b>背景。</b>qwen-svg 一类模型直接在回复里产出完整 SVG 文本，
 * 原先只会当纯文本/Markdown 代码块显示，用户看不到图。这里从本轮助手消息里
 * 提取完整 `<svg>…</svg>`（含 ```svg 代码块内的），去重后交给
 * `ReSvgPreview` 沙箱渲染；净化与沙箱仍由组件负责，本组件不拼脚本。</p>
 */
const props = defineProps<{
  /** 本轮的全部助手消息（含历史版本） */
  messages: Message[];
}>();

const MAX_CARDS = 3;
const MAX_EXPANDED = 12;
const MAX_CHARS = 200 * 1024;

const expanded = ref(false);

interface SvgCard {
  key: string;
  name: string;
  svg: string;
}

function extractSvgsFromText(text: string): string[] {
  const out: string[] = [];
  if (!text) return out;
  // 代码块优先：```svg … ``` 或 ```xml … <svg> … ```
  const fenceRe = /```(?:svg|xml)?\s*\n([\s\S]*?)```/gi;
  let m: RegExpExecArray | null;
  while ((m = fenceRe.exec(text)) !== null) {
    const inner = m[1] ?? "";
    const svg = inner.match(/<svg\b[\s\S]*?<\/svg>/i)?.[0];
    if (svg) out.push(svg);
  }
  if (out.length) return out;
  const bareRe = /<svg\b[\s\S]*?<\/svg>/gi;
  while ((m = bareRe.exec(text)) !== null) {
    out.push(m[0]);
  }
  return out;
}

const allCards = computed<SvgCard[]>(() => {
  const seen = new Set<string>();
  const list: SvgCard[] = [];
  for (const msg of props.messages ?? []) {
    for (const c of msg?.contents ?? []) {
      const text = String((c as any)?.content ?? "");
      if (!text.includes("<svg")) continue;
      for (const svg of extractSvgsFromText(text)) {
        if (svg.length > MAX_CHARS) continue;
        const key = svg.replace(/\s+/g, " ").trim().slice(0, 512);
        if (seen.has(key)) continue;
        seen.add(key);
        list.push({ key, name: `生成 SVG ${list.length + 1}`, svg });
      }
    }
  }
  return list;
});

const visibleLimit = computed(() => (expanded.value ? MAX_EXPANDED : MAX_CARDS));
const cards = computed<SvgCard[]>(() => allCards.value.slice(0, visibleLimit.value));
const hiddenCount = computed(() => Math.max(0, allCards.value.length - cards.value.length));
</script>

<style scoped>
.output-svg {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 8px;
}

.output-svg__card {
  overflow: hidden;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  background: var(--el-fill-color-blank);
}

.output-svg__head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px 5px 12px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  background: var(--el-fill-color-light);
}

.output-svg__badge {
  flex: none;
  padding: 0 8px;
  font-size: 12px;
  line-height: 20px;
  color: var(--el-color-primary);
  border: 1px solid currentColor;
  border-radius: 999px;
  opacity: 0.9;
}

.output-svg__name {
  overflow: hidden;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.output-svg__spacer {
  flex: 1 1 auto;
}

.output-svg__more {
  flex: none;
  padding: 0 8px;
  font-size: 12px;
  line-height: 20px;
  color: var(--el-color-primary);
  background: transparent;
  border: 1px solid currentColor;
  border-radius: 999px;
  cursor: pointer;
}

.output-svg__more:hover {
  background: var(--el-fill-color-light);
}
</style>
