<script setup lang="ts">
/** 主机远控会话的紧凑信息栏；连接状态由各协议组件提供。 */
import { Monitor } from '@element-plus/icons-vue';

defineProps<{
  hostName: string;
  protocol: string;
  channel?: string;
  hint?: string;
}>();

/** 保留带 tooltip 图标按钮的 Enter / Space 激活能力。 */
function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button');
  if (!button || button.disabled) return;
  event.preventDefault();
  event.stopPropagation();
  if (!event.repeat) button.click();
}
</script>

<template>
  <div class="remote-session-bar" @keydown.capture="onKeydown">
    <span class="remote-session-bar__icon" aria-hidden="true"><Monitor /></span>
    <strong class="remote-session-bar__host" :title="hostName">{{ hostName }}</strong>
    <span class="remote-session-bar__protocol" :class="`is-${protocol.toLowerCase()}`">{{ protocol.toUpperCase() }}<span>{{ channel || '直连' }}</span></span>
    <div v-if="$slots.status" class="remote-session-bar__status"><slot name="status" /></div>
    <span v-if="hint" class="remote-session-bar__hint">{{ hint }}</span>
    <div v-if="$slots.actions" class="remote-session-bar__actions"><slot name="actions" /></div>
  </div>
</template>

<style scoped>
.remote-session-bar { box-sizing: border-box; display: flex; align-items: center; gap: var(--space-2); flex-shrink: 0; min-width: 0; min-height: var(--control-height-lg); padding: 0 var(--space-3); background: var(--bg-container); color: var(--text-primary); border-bottom: 1px solid var(--border-subtle); }
.remote-session-bar__icon { display: grid; place-items: center; width: 28px; height: 28px; flex-shrink: 0; border-radius: var(--radius-sm); color: var(--brand-500); background: var(--brand-50); }
.remote-session-bar__icon svg { width: 16px; height: 16px; }
.remote-session-bar__host { min-width: 0; max-width: 40%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: var(--font-size-small); }
.remote-session-bar__protocol { display: inline-flex; align-items: center; gap: var(--space-1); flex-shrink: 0; padding: var(--space-1) var(--space-2); border-radius: var(--radius-sm); background: var(--bg-fill); color: var(--brand-500); font: 600 var(--font-size-caption)/1.4 var(--font-family-mono); }
.remote-session-bar__protocol.is-rdp { color: var(--proto-rdp); }
.remote-session-bar__protocol.is-vnc { color: var(--proto-vnc); }
.remote-session-bar__protocol.is-ssh, .remote-session-bar__protocol.is-telnet { color: var(--proto-ssh); }
.remote-session-bar__protocol > span { font-weight: 400; color: var(--text-tertiary); }
.remote-session-bar__status { display: flex; align-items: center; min-width: 0; font-size: var(--font-size-caption); }
.remote-session-bar__hint { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: var(--text-tertiary); font-size: var(--font-size-caption); }
.remote-session-bar__actions { display: flex; align-items: center; gap: var(--space-1); flex-shrink: 0; margin-left: auto; }
@media (max-width: 900px) { .remote-session-bar__hint { display: none; } }
@media (max-width: 480px) { .remote-session-bar { gap: var(--space-1); padding-inline: var(--space-2); } .remote-session-bar__icon { display: none; } }
</style>
