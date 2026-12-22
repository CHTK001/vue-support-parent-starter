<script setup lang="ts">
/**
 * Argus 列表页通用「悬停详情」浮层（鼠标经过表格行时出现，不拦截鼠标）：
 * 标题 + 可选标签 + 若干 键:值 字段 + 可选长文本段落（如事件消息 / 任务描述）。
 * 固定定位在光标右下，超出视口时自动翻转到左上并夹在窗口内。
 */
import { computed } from 'vue';

interface HoverPopField {
  label: string;
  value: string;
  mono?: boolean;
  muted?: boolean;
}

const props = withDefaults(defineProps<{
  show?: boolean;
  x?: number;
  y?: number;
  width?: number;
  title?: string;
  tag?: string;
  fields?: HoverPopField[];
  message?: string;
}>(), { show: false, x: 0, y: 0, width: 380, title: '', tag: '', fields: () => [], message: '' });

const W = computed(() => {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  return Math.min(props.width, Math.max(240, vw - 24));
});
const estH = computed(() => {
  const msg = props.message
    ? Math.min(260, Math.max(24, Math.ceil(props.message.length / 40) * 18 + 22))
    : 0;
  return 52 + (props.fields?.length ?? 0) * 21 + msg;
});
const style = computed(() => {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  let left = props.x + 14;
  if (left + W.value > vw - 10) left = Math.max(8, props.x - W.value - 14);
  let top = props.y + 14;
  if (top + estH.value > vh - 10) top = Math.max(8, vh - estH.value - 10);
  return { left: `${left}px`, top: `${top}px`, width: `${W.value}px` };
});
</script>

<template>
  <Teleport to="body">
    <div v-if="show" class="argus-hpop" :style="style" role="tooltip">
      <header class="argus-hpop__head">
        <b :title="title">{{ title }}</b>
        <span v-if="tag" class="argus-hpop__tag" :title="tag">{{ tag }}</span>
      </header>
      <dl v-if="fields && fields.length" class="argus-hpop__list">
        <div v-for="f in fields" :key="f.label" class="argus-hpop__row">
          <dt>{{ f.label }}</dt>
          <dd :class="{ 'is-mono': f.mono, 'is-muted': f.muted }">{{ f.value }}</dd>
        </div>
      </dl>
      <p v-if="message" class="argus-hpop__msg">{{ message }}</p>
    </div>
  </Teleport>
</template>

<style scoped lang="scss">
.argus-hpop {
  position: fixed;
  z-index: 2990;
  box-sizing: border-box;
  padding: 10px 12px;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-lg);
  background: var(--bg-container);
  color: var(--text-primary);
  box-shadow: var(--shadow-lg);
  font-size: 12px;
  pointer-events: none;
}
.argus-hpop__head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin-bottom: 6px;
}
.argus-hpop__head b {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
}
.argus-hpop__tag {
  flex: 0 0 auto;
  max-width: 52%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 0 7px;
  border-radius: 999px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-fill);
  color: var(--text-secondary);
  font-size: 11px;
  line-height: 18px;
}
.argus-hpop__list {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.argus-hpop__row {
  display: flex;
  align-items: baseline;
  gap: 10px;
  line-height: 18px;
}
.argus-hpop__row dt {
  flex: 0 0 66px;
  color: var(--text-tertiary);
  font-size: 11px;
}
.argus-hpop__row dd {
  margin: 0;
  flex: 1 1 auto;
  min-width: 0;
  color: var(--text-primary);
  overflow-wrap: anywhere;
  word-break: break-word;
}
.argus-hpop__row dd.is-mono {
  font-family: var(--font-family-mono, monospace);
  font-size: 11.5px;
}
.argus-hpop__row dd.is-muted {
  color: var(--text-tertiary);
}
.argus-hpop__msg {
  margin: 8px 0 0;
  padding-top: 7px;
  border-top: 1px solid var(--border-subtle);
  max-height: 200px;
  overflow: hidden;
  color: var(--text-secondary);
  line-height: 1.55;
  overflow-wrap: anywhere;
  word-break: break-word;
  white-space: pre-wrap;
}
</style>
