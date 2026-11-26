<script setup lang="ts">
import { ref } from 'vue';
import { existingRuntime, schedulerRuntime, extensions } from './content';
import Icon from './Icon.vue';
defineEmits<{ action: [name: string] }>();
const pane = ref('采集执行');
</script>
<template>
  <div class="capacity-page"><div class="callout warning"><Icon name="warning" /><div><strong>容量可观测性 · 拟扩展</strong><p>速率、积压、P95 和写入确认数当前没有接口；图稿以“待接入”展示，不能用线程数或累计条数推算。</p></div></div>
    <div class="capacity-stages"><div v-for="(stage, index) in [['请求', '请求 / 秒', 'P95 延迟'], ['处理', '节点 / 秒', '排队 / 等待时间'], ['写入', '确认写入 / 秒', '待写 / 失败条数']]" :key="stage[0]" class="capacity-stage"><span class="stage-title"><Icon :name="['globe', 'scan', 'database'][index]" />{{ stage[0] }}</span><strong>—<small>待接入</small></strong><p>{{ stage[1] }}</p><footer>{{ stage[2] }} <span>—</span></footer></div></div>
    <div class="panel"><div class="panel-heading"><h3>当前运行配置</h3><div class="segmented"><button v-for="name in ['采集执行', '调度节点']" :key="name" :class="{ active: pane === name }" @click="pane = name">{{ name }}</button></div></div><p class="panel-note">以下为已有契约字段的设计样本，不代表线上运行状态。</p><dl class="runtime-grid"><div v-for="field in pane === '采集执行' ? existingRuntime : schedulerRuntime" :key="field[0]"><dt>{{ field[0] }}</dt><dd>{{ field[1] }}</dd></div></dl></div>
    <div class="section-heading"><div><h3>按瓶颈扩展，保留资源上限</h3><p>先测量，再调整并发与批次；每项都需要真实链路验收。</p></div></div><div class="extension-list"><article v-for="item in extensions" :key="item.name"><span class="extension-icon"><Icon name="activity" /></span><div><h3>{{ item.name }}<span class="badge neutral">拟扩展</span></h3><p>{{ item.current }}</p><p class="extension-target">{{ item.target }}</p><small>需要观察：{{ item.metric }}</small></div></article></div>
  </div>
</template>
