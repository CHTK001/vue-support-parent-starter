<template>
  <section class="sub-agent-run" aria-label="子Agent执行结果">
    <div class="sub-agent-run__tabs" role="tablist" aria-label="会话线程">
      <ReButton v-for="tab in tabs" :key="tab.id" :type="tab.id === activeId ? 'primary' : 'default'"
        role="tab" :aria-selected="tab.id === activeId" @click="$emit('switch', tab.id)">
        {{ tab.name }}
      </ReButton>
    </div>
    <ReDescriptions :column="1" border>
      <ReDescriptionsItem label="子Agent">{{ run?.title || run?.agentName }}</ReDescriptionsItem>
      <ReDescriptionsItem label="状态">{{ statusLabel }}</ReDescriptionsItem>
      <ReDescriptionsItem label="输入"><pre>{{ run?.input || '暂无输入' }}</pre></ReDescriptionsItem>
      <ReDescriptionsItem label="输出"><pre>{{ run?.output || (run?.status === 'RUNNING' ? '执行中，等待结果…' : '暂无输出') }}</pre></ReDescriptionsItem>
    </ReDescriptions>
    <ReAlert v-if="run?.error" :title="run.error" type="error" :closable="false" />
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { ReDescriptions, ReDescriptionsItem, ReAlert } from '@repo/ui/re-kit';
import ReButton from '@repo/ui/re-button';
export interface SubAgentRun {
  id: string;
  sessionId?: string;
  title?: string;
  agentName?: string;
  status?: string;
  input?: string;
  output?: string;
  error?: string;
}
const props = defineProps<{ run: SubAgentRun | null; activeId: string; tabs: Array<{ id: string; name: string }> }>();
defineEmits<{ switch: [id: string] }>();
const statusLabel = computed(() => ({ RUNNING: '执行中', COMPLETED: '已完成', FAILED: '执行失败', CLOSED: '已关闭' })[
  props.run?.status as 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CLOSED'] || props.run?.status || '未知');
</script>

<style scoped>
.sub-agent-run { display: flex; flex-direction: column; gap: 12px; overflow: auto; min-height: 0; }
.sub-agent-run__tabs { display: flex; flex-wrap: wrap; gap: 8px; }
pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-family: inherit; }
</style>
