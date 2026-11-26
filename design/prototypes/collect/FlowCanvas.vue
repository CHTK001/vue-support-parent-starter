<script setup lang="ts">
import { computed, ref } from 'vue';
import { nodes, type Specimen } from './content';
import Icon from './Icon.vue';
const props = defineProps<{ item: Specimen; readonly?: boolean }>();
defineEmits<{ action: [name: string] }>();
const selected = ref('request');
const selectedNode = computed(() => displayedNodes.value.find(node => node.id === selected.value));
const nodeTab = ref('基础配置');
const zoom = ref(100);
const library = ref(false);
const displayedNodes = computed(() => {
  if (props.item.id === 31) return nodes;
  if (props.item.id === 33) return [nodes[0], { ...nodes[1], name: '读取库存快照', note: 'SQL · 库存数据源' }, { ...nodes[2], name: '转换库存字段', note: '映射仓库与物料编码' }, { ...nodes[4], name: '写入库存分析库', note: '数据库批量写入' }, nodes[5]];
  if (props.item.id === 35) return [nodes[0], { ...nodes[1], name: '请求客户资料', note: 'GET · 客户 API' }, { ...nodes[4], name: '写入客户数据源', note: '按客户编码覆盖' }, nodes[5]];
  if (props.item.id === 36) return [nodes[0], { ...nodes[1], name: '渲染新站点', note: '浏览器渲染 · 待配置' }, nodes[5]];
  const source = { ...nodes[1], name: props.item.id === 32 ? '请求公告列表' : '请求资讯列表', note: 'GET · HTML' };
  const extraction = { ...nodes[2], name: '提取标题与链接', note: 'CSS 选择器' };
  const extra = { ...nodes[2], id: 'detail', name: '请求并解析详情', note: '来源详情页' };
  const transform = { ...nodes[2], id: 'transform', name: '规范日期与地区', note: '字段处理' };
  return props.item.id === 32 ? [nodes[0], source, extraction, extra, transform, nodes[3], nodes[4], nodes[5]] : [nodes[0], source, extraction, transform, nodes[3], nodes[4], nodes[5]];
});
</script>
<template>
  <div class="designer">
    <div class="canvas-toolbar"><button class="button small" @click="library = !library"><Icon name="plus" :size="14" />添加节点</button><span class="muted">{{ item.nodes }} 节点 · {{ item.edges }} 连线</span><span class="spacer" /><button class="text-button" @click="$emit('action', '预览流程校验结果')"><Icon name="check" :size="14" />校验</button><button class="icon-button" aria-label="适应画布" @click="zoom = 100"><Icon name="expand" :size="16" /></button></div>
    <div class="designer-body">
      <div class="canvas" :class="{ 'canvas-readonly': readonly, 'canvas-linear': displayedNodes.length !== 6 }">
        <aside v-if="library" class="node-library"><strong>节点库</strong><button v-for="name in ['来源 · HTTP / SQL / 浏览器', '解析 · 提取 / 脚本 / 过滤', '控制 · 条件 / 循环 / 子流程', '输出 · 数据库 / 采集结果', 'AI · 模型 / Agent', '中间件 · Neo4j / InfluxDB']" :key="name" @click="$emit('action', `预览${name}`)">{{ name }}</button></aside>
        <div class="graph-nodes" :style="{ transform: `scale(${zoom / 100})` }">
          <template v-for="(node, index) in displayedNodes" :key="node.id">
            <button class="flow-node" :class="[node.tone, { active: selected === node.id }]" @click="selected = node.id"><span class="node-symbol"><Icon :name="node.icon" /></span><span><strong>{{ node.name }}</strong><small>{{ node.note }}</small></span><span v-if="item.status === '正常'" class="node-check"><Icon name="check" :size="13" /></span></button>
            <div v-if="index < displayedNodes.length - 1" class="node-connector"><span /><Icon name="chevron" :size="12" /></div>
          </template>
        </div>
        <div class="canvas-caption">流程图示例 · 点选节点查看配置</div>
        <div class="zoom-control"><button aria-label="缩小" @click="zoom = Math.max(60, zoom - 10)">−</button><span>{{ zoom }}%</span><button aria-label="放大" @click="zoom = Math.min(130, zoom + 10)">+</button></div>
      </div>
      <aside v-if="!readonly" class="node-properties"><div class="panel-heading"><strong>{{ selectedNode?.name }}</strong><span class="badge neutral">{{ selected }}</span></div><div class="subtabs"><button v-for="tab in ['基础配置', '循环与容错']" :key="tab" :class="{ active: nodeTab === tab }" @click="nodeTab = tab">{{ tab }}</button></div>
        <template v-if="nodeTab === '基础配置'"><label>节点名称<input :value="selectedNode?.name" :key="selected" /></label><template v-if="selected === 'request'"><label>请求方式<select><option>GET</option><option>POST</option></select></label><label>请求地址<input value="https://api.example.com/products" /></label><p class="field-help">支持流程变量与全局变量；凭据通过变量引用。</p><button class="text-button" @click="$emit('action', '预览请求头与 Cookie 配置')">请求头与 Cookie <Icon name="chevron" :size="13" /></button></template><template v-else-if="selected === 'extract'"><label>解析方式<select><option>JSONPath</option><option>CSS 选择器</option><option>XPath</option></select></label><label>记录集合<input value="$.data.items[*]" /></label><button class="button" @click="$emit('action', '预览字段映射配置')">配置 4 个字段</button></template><template v-else><label>节点参数<textarea rows="4">节点参数跟随后端元数据展示</textarea></label><p class="field-help">变量传递、字段映射和子流程仍保留完整配置入口。</p></template></template>
        <template v-else><label>循环方式<select><option>顺序执行</option><option>并行执行</option></select></label><label>失败重试次数<input type="number" min="0" value="2" /></label><label>超时（毫秒）<input type="number" min="0" value="30000" /></label><p class="field-help">并行数与同一流程的并发任务数分别设置。限流与背压属于拟扩展的后端能力。</p></template><div class="property-footer"><Icon name="check" :size="14" />仅编辑图稿，不写入线上流程</div>
      </aside>
    </div>
  </div>
</template>
