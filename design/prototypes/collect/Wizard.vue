<script setup lang="ts">
import { ref } from 'vue';
import Icon from './Icon.vue';
defineEmits<{ design: []; done: [] }>();
const step = ref(0);
const source = ref('HTTP API');
const name = ref('新的商品采集器');
const url = ref('https://api.example.com/products');
const verified = ref(false);
const steps = ['连接来源', '提取字段', '选择去向', '试跑与调度'];
</script>
<template>
  <section class="wizard"><div class="wizard-steps"><button v-for="(label, index) in steps" :key="label" :class="{ active: index === step, complete: index < step }" :aria-current="index === step ? 'step' : undefined" @click="step = index"><span><Icon v-if="index < step" name="check" :size="13" /><template v-else>{{ index + 1 }}</template></span>{{ label }}</button></div>
    <div class="wizard-body"><div class="wizard-main"><template v-if="step === 0"><h2>数据从哪里来？</h2><p>选择来源，先看一份数据样本。</p><div class="source-choices"><button v-for="type in ['HTTP API', '网页抓取', '数据库', '浏览器渲染']" :key="type" :class="{ selected: source === type }" @click="source = type"><Icon :name="type === '数据库' ? 'database' : 'globe'" />{{ type }}</button></div><label>采集器名称<input v-model="name" required /></label><label>{{ source === '数据库' ? '数据源' : '来源地址' }}<input v-model="url" required /></label><button class="button" :disabled="!name.trim() || !url.trim()" @click="verified = true"><Icon name="scan" :size="15" />预览来源样本</button><p v-if="verified" class="inline-success"><Icon name="check" :size="14" />图稿预览：已展示示例响应，不发起实际请求</p></template>
    <template v-else-if="step === 1"><h2>需要哪些字段？</h2><p>从样本映射字段，检查内容和类型。</p><div class="data-table-wrap"><table class="data-table"><thead><tr><th>字段名</th><th>提取表达式</th><th>示例值</th></tr></thead><tbody><tr v-for="field in [['product_id', '$.id', 'P-10240'], ['name', '$.name', '温湿度记录仪'], ['price', '$.price', '268.00'], ['updated_at', '$.updated_at', '2026-11-26']]" :key="field[0]"><td>{{ field[0] }}</td><td><input :value="field[1]" :aria-label="`${field[0]} 表达式`" /></td><td>{{ field[2] }}</td></tr></tbody></table></div><p class="field-help">高级场景仍支持 CSS / XPath / JSONPath、字段映射、脚本与 AI 节点。</p></template>
    <template v-else-if="step === 2"><h2>把结果存到哪里？</h2><p>明确去向，避免采集成功后找不到数据。</p><label>数据去向<select><option>采集结果库</option><option>已登记的数据源</option></select></label><label>业务主键<input value="product_id" /></label><label>重复数据处理<select><option>同键覆盖</option><option>先去重再写入</option></select></label><div class="callout neutral"><Icon name="database" /><span>写入业务数据库时，产出凭证显示在节点日志；不会重复生成采集结果。</span></div></template>
    <template v-else><h2>先试跑，再开启自动运行。</h2><p>检查样本字段、来源响应和写入目标。</p><div class="callout success"><Icon name="check" /><div><strong>示例校验结果：流程结构完整</strong><p>来源 → 提取 4 个字段 → 按业务主键覆盖</p></div></div><label>自动运行<select><option>先不启用，手动运行</option><option>每 15 分钟</option><option>每小时</option></select></label><p class="field-help">这里是设计稿。正式试跑走现有 dry-run 接口，不保存采集结果；保存后再按需开启调度。</p><button class="button" @click="$emit('design')">打开完整流程设计 <Icon name="arrow" :size="15" /></button></template>
    <div class="wizard-footer"><button v-if="step" class="button" @click="step--">上一步</button><span class="spacer" /><button v-if="step < 3" class="button primary" :disabled="!name.trim() || !url.trim()" @click="step++">下一步 <Icon name="arrow" :size="15" /></button><button v-else class="button primary" @click="$emit('done')">完成图稿预览</button></div></div><aside class="wizard-aside"><span class="eyebrow">本次配置</span><h3>{{ name || '未命名采集器' }}</h3><div class="mini-path"><span><Icon name="globe" />{{ source }}</span><i /><span><Icon name="scan" />提取与处理</span><i /><span><Icon name="database" />保存数据</span></div><p>普通采集按步骤完成，复杂规则进入流程设计。</p><button class="text-button" @click="$emit('design')">直接进入流程设计 <Icon name="arrow" :size="14" /></button></aside></div>
  </section>
</template>
