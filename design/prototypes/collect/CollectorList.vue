<script setup lang="ts">
import type { Specimen } from './content';
import Icon from './Icon.vue';
defineProps<{ rows: Specimen[]; selected?: number; compact?: boolean }>();
defineEmits<{ select: [item: Specimen]; run: [item: Specimen]; design: [item: Specimen] }>();
</script>
<template>
  <div class="collector-table" :class="{ compact }">
    <div class="collector-table-head"><span>采集器 / 数据来源</span><span>最近运行</span><span>自动调度</span><span>累计产出</span><span>操作</span></div>
    <article v-for="item in rows" :key="item.id" class="collector-row" :class="{ selected: item.id === selected }">
      <button class="object-name" @click="$emit('select', item)"><span class="object-icon" :class="item.tone"><Icon :name="item.source.includes('数据库') ? 'database' : 'globe'" /></span><span class="object-copy"><strong :title="item.name">{{ item.name }}</strong><small>{{ item.source }}<span class="middot">·</span>{{ item.category }}</small></span></button>
      <button class="row-status" @click="$emit('select', item)"><span class="status" :class="item.tone"><i />{{ item.status }}</span><small>{{ item.last === '—' ? '配置后可试跑' : `${item.last} · ${item.cost}` }}</small></button>
      <div class="row-schedule"><span>{{ item.schedule }}</span><small>{{ item.enabled ? `下次 ${item.next}` : '自动调度未开启' }}</small></div>
      <div class="row-count"><strong>{{ item.records.toLocaleString('zh-CN') }}</strong><small>{{ item.totalRuns.toLocaleString('zh-CN') }} 次运行</small></div>
      <div class="row-actions"><button class="text-button" @click="$emit('design', item)">设计</button><button class="button small" :disabled="item.status === '运行中'" @click="$emit('run', item)"><Icon name="play" :size="13" />运行</button></div>
    </article>
    <div v-if="!rows.length" class="empty"><Icon name="search" :size="28" /><strong>没有匹配的采集器</strong><span>试试其他名称、分类或运行状态。</span></div>
  </div>
</template>
