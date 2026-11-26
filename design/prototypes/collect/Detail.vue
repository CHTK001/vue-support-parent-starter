<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { Specimen } from './content';
import { sampleRecords } from './content';
import FlowCanvas from './FlowCanvas.vue';
import Icon from './Icon.vue';
const props = defineProps<{ item: Specimen; initialTab?: string }>();
defineEmits<{ action: [name: string]; run: [item: Specimen] }>();
const tab = ref(props.initialTab ?? '概览');
const full = ref(false);
const recordQuery = ref('');
watch(() => props.initialTab, value => { tab.value = value ?? '概览'; });
const records = computed(() => props.item.produced && !props.item.source.includes('数据库') ? sampleRecords.filter(item => `${item.id} ${item.name}`.includes(recordQuery.value)) : []);
const fields = computed(() => [
  ['采集器 ID', String(props.item.id)], ['编码', props.item.code], ['分类', props.item.category],
  ['节点 / 连线', `${props.item.nodes} / ${props.item.edges}`], ['并发任务上限', String(props.item.concurrency)], ['流程内线程数', String(props.item.threads)],
  ['累计采集条数', props.item.records.toLocaleString('zh-CN')], ['累计执行次数', props.item.totalRuns.toLocaleString('zh-CN')],
  ['Cron 表达式', props.item.cron || '未配置'], ['下次执行', props.item.next], ['最近执行', props.item.last],
  ['调度状态', props.item.enabled ? '已启用' : '已停用'], ['调度登记', props.item.enabled ? '已登记' : '未启用'],
  ['最近任务号', props.item.task || '尚未运行'], ['任务 ID', props.item.taskId ? String(props.item.taskId) : '—'], ['触发方式', props.item.trigger],
  ['本次请求 / 产出', `${props.item.requests} / ${props.item.produced}`], ['耗时', props.item.cost], ['执行器', 'collect-single:4280'],
  ['创建人', props.item.owner], ['创建时间', props.item.created], ['更新时间', props.item.updated], ['备注', props.item.remark],
]);
</script>
<template>
  <section class="object-detail">
    <header class="detail-heading"><span class="object-icon large" :class="item.tone"><Icon :name="item.source.includes('数据库') ? 'database' : 'globe'" :size="23" /></span><div><h2>{{ item.name }}</h2><p>{{ item.code }} <span class="middot">·</span> {{ item.category }}</p></div><span class="spacer" /><span class="status" :class="item.tone"><i />{{ item.status }}</span></header>
    <div class="detail-tabs" role="tablist" aria-label="采集器详情"><button v-for="name in ['概览', '流程', '运行', '数据', '调度', '版本']" :key="name" role="tab" :aria-selected="tab === name" :class="{ active: tab === name }" @click="tab = name">{{ name }}</button></div>
    <div v-if="tab === '概览'" class="detail-content">
      <div v-if="item.error" class="callout danger"><Icon name="warning" /><div><strong>{{ item.error }}</strong><p>先检查来源响应与重试参数，再按当前配置重新运行。</p><button class="text-button" @click="tab = '运行'">查看失败节点 <Icon name="arrow" :size="14" /></button></div></div>
      <div v-else-if="!item.totalRuns" class="callout warning"><Icon name="warning" /><div><strong>先试跑一次，确认字段与数据去向。</strong><p>试跑不保存采集结果，也不会开启自动调度。</p></div></div>
      <div class="detail-summary"><div><small>累计产出</small><strong>{{ item.records.toLocaleString('zh-CN') }}<em> 条</em></strong></div><div><small>累计运行</small><strong>{{ item.totalRuns.toLocaleString('zh-CN') }}<em> 次</em></strong></div><div><small>调度频率</small><strong class="summary-text">{{ item.schedule }}</strong></div></div>
      <h3 class="section-title">数据流向</h3><div class="data-route"><span><Icon name="globe" />{{ item.source }}</span><Icon name="arrow" :size="16" /><span><Icon name="scan" />{{ item.nodes }} 个节点</span><Icon name="arrow" :size="16" /><span><Icon name="database" />{{ item.destination }}</span></div>
      <div class="detail-fact-grid"><div><small>最近运行</small><span>{{ item.task || '尚未运行' }}</span></div><div><small>下次执行</small><span>{{ item.next }}</span></div><div><small>本次产出</small><span>{{ item.produced.toLocaleString() }} 条</span></div><div><small>本次耗时</small><span>{{ item.cost }}</span></div></div>
      <div class="detail-action-row"><button class="button primary" :disabled="item.status === '运行中'" @click="$emit('run', item)"><Icon name="play" :size="15" />运行一次</button><button class="button" @click="tab = '流程'">编辑流程</button><button class="button" @click="tab = '调度'">配置调度</button></div>
      <button class="disclosure" :aria-expanded="full" @click="full = !full">完整资料 <span>{{ full ? '收起 −' : '展开 +' }}</span></button><dl v-if="full" class="full-facts"><template v-for="field in fields" :key="field[0]"><dt>{{ field[0] }}</dt><dd>{{ field[1] }}</dd></template></dl>
      <div class="detail-secondary-actions"><button class="text-button" @click="$emit('action', '复制采集器')">复制采集器</button><button class="text-button danger-text" @click="$emit('action', '删除采集器')">删除采集器</button></div>
    </div>
    <FlowCanvas v-else-if="tab === '流程'" :item="item" @action="$emit('action', $event)" />
    <div v-else-if="tab === '运行'" class="detail-content">
      <template v-if="item.totalRuns"><div class="section-heading"><div><h3>最近一次运行</h3><p class="mono">{{ item.task }}</p></div><button class="button small" @click="$emit('action', '回放这次运行')"><Icon name="play" :size="14" />回放</button></div><div class="run-overview"><span class="status" :class="item.tone"><i />{{ item.status }}</span><span>{{ item.trigger }}</span><span>{{ item.cost }}</span><span>请求 {{ item.requests }} 次</span><span>产出 {{ item.produced }} 条</span></div><div class="timeline"><div v-for="(name, index) in ['初始化流程与参数', '请求数据来源', '提取与处理字段', '写入目标并汇总']" :key="name" class="timeline-row"><span class="timeline-point" :class="item.error && index === 1 ? 'danger' : 'success'"><Icon :name="item.error && index === 1 ? 'close' : 'check'" :size="12" /></span><div><strong>{{ name }}</strong><p>{{ item.error && index === 1 ? item.error : item.error && index > 1 ? '上游失败，本步骤未执行' : '节点执行成功，详细入参与出参可展开查看' }}</p></div><button class="text-button" @click="$emit('action', `查看${name}日志`)">日志</button></div></div><div class="detail-action-row"><button class="button" :disabled="item.status === '运行中'" @click="$emit('run', item)">按当前配置重新运行</button><button class="button" @click="$emit('action', '查看任务质量报告')">质量报告</button><button v-if="item.status === '运行中'" class="button" @click="$emit('action', '停止本次运行')">停止运行</button></div><p class="field-help">重新运行生成新任务，当前系统不支持从失败节点断点继续。</p></template>
      <div v-else class="empty"><Icon name="clock" :size="30" /><strong>这个采集器尚未运行</strong><span>先到流程页试跑，确认配置正确。</span><button class="button" @click="tab = '流程'">查看流程</button></div>
    </div>
    <div v-else-if="tab === '数据'" class="detail-content"><div class="section-heading"><div><h3>最近运行的产出</h3><p>固定字段与动态字段在同一视图查看。</p></div><button class="button small" @click="$emit('action', '导出当前筛选结果')"><Icon name="download" :size="14" />导出</button></div><label class="search-input"><Icon name="search" :size="16" /><input v-model="recordQuery" aria-label="搜索结果" placeholder="搜索业务主键或字段内容" /></label><div v-if="records.length" class="data-table-wrap"><table class="data-table"><thead><tr><th>商品编码</th><th>商品名称</th><th>价格</th><th>采集时间</th></tr></thead><tbody><tr v-for="record in records" :key="record.id"><td>{{ record.id }}</td><td>{{ record.name }}</td><td>{{ record.price }}</td><td>{{ record.updated }}</td></tr></tbody></table></div><div v-else class="empty"><Icon name="database" :size="30" /><strong>{{ item.source.includes('数据库') ? '数据直接写入目标数据源' : '当前没有匹配结果' }}</strong><span>{{ item.source.includes('数据库') ? '写入量与错误原因在节点日志中查看，采集结果库不重复保存。' : '检查筛选条件，或先完成一次有效运行。' }}</span></div><button class="text-button" @click="$emit('action', '配置结果字段定义')">管理字段定义 <Icon name="arrow" :size="14" /></button></div>
    <form v-else-if="tab === '调度'" class="detail-content form-stack" @submit.prevent="$emit('action', '保存调度配置')"><div class="section-heading"><div><h3>什么时候自动运行</h3><p>手动运行与自动调度独立。</p></div><span class="badge" :class="item.enabled ? 'success' : 'neutral'">{{ item.enabled ? '已开启' : '未开启' }}</span></div><label>调度频率<select :value="item.schedule"><option>手动运行</option><option>每 15 分钟</option><option>每 30 分钟</option><option>每小时</option><option>每天 08:00</option><option>自定义 Cron</option></select></label><label>Cron 表达式<input :value="item.cron" placeholder="留空表示不定时运行" /></label><p class="field-help">正式实现复用 ReCron 的校验与执行时间预览，最终以服务端校验为准。</p><div class="two-fields"><label>并发任务上限<input type="number" min="1" :value="item.concurrency" /></label><label>流程内线程数<input type="number" min="1" max="64" :value="item.threads" /></label></div><p class="field-help">并发任务：同时运行几次；流程内线程：一次运行内同时处理多少个节点。</p><div class="callout neutral"><Icon name="clock" /><span>下一次运行：{{ item.next }}<br />调度归 job-starter，采集侧仅通过排期契约登记。</span></div><div class="detail-action-row"><button class="button primary" type="submit">保存配置</button><button class="button" type="button" @click="$emit('action', item.enabled ? '停用自动调度' : '启用自动调度')">{{ item.enabled ? '停用自动调度' : '启用自动调度' }}</button></div></form>
    <div v-else class="detail-content"><div class="section-heading"><div><h3>版本历史</h3><p>查看图结构变化，或回滚到已保存版本。</p></div><button class="button small" @click="$emit('action', '对比流程版本')">对比版本</button></div><div v-for="(name, index) in ['调整请求与字段映射', '新增去重节点', '首次创建流程']" :key="name" class="version-row"><span class="badge neutral">v{{ 3 - index }}</span><div><strong>{{ name }}</strong><small>{{ item.owner }} · {{ index === 0 ? item.updated : '2026-11-24 10:32:00' }}</small></div><span class="spacer" /><button class="text-button" @click="$emit('action', `回滚到 v${3 - index}`)">回滚</button></div></div>
  </section>
</template>
