<script setup lang="ts">
import type { Specimen } from './content';
import MetricStrip from './MetricStrip.vue';
defineProps<{ item: Specimen; compact?: boolean }>();
defineEmits<{ action: [name: string, item: Specimen] }>();
</script>

<template>
  <section class="object-detail" :class="{ 'object-detail--compact': compact }" :key="item.id">
    <div class="detail-identity">
      <span class="status" :class="`tone-${item.tone}`"><i></i>{{ item.status }}</span>
      <span class="mono quiet">{{ item.id }}</span>
    </div>
    <div class="detail-name"><h2>{{ item.name }}</h2><p class="mono">{{ item.subtitle }}</p></div>
    <div class="tagline"><span v-for="tag in item.tags" :key="tag" class="tag">{{ tag }}</span></div>
    <MetricStrip :item="item" :large="!compact" />
    <div class="context-message" :class="`tone-${item.tone}`"><span class="context-dot"></span><p>{{ item.message }}</p></div>
    <div class="object-actions"><button v-for="(action, index) in item.actions" :key="action" :class="{ primary: index === 0, 'danger-text': action === '删除' }" @click="$emit('action', action, item)">{{ action }}<span v-if="index === 0" aria-hidden="true">↗</span></button></div>
    <div class="section-label">完整资料 <span>{{ item.fields.length }} 项</span></div>
    <dl class="field-list"><div v-for="field in item.fields" :key="field.label"><dt>{{ field.label }}</dt><dd :class="{ mono: /ID|地址|时间|Logger|MDC|堆栈/.test(field.label) }">{{ field.value }}</dd></div></dl>
  </section>
</template>
