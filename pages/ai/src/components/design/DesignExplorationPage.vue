<template>
  <RePage title="AI 工作台设计探索" subtitle="仅开发预览 · 演示数据，不代表生产验收" fill>
    <div class="design-exploration" :data-variant="activeVariant.id">
      <section class="de-switcher" aria-label="设计方案切换">
        <div>
          <span class="de-eyebrow">CONTENT EXPLORATION</span>
          <h2>{{ activeVariant.name }}</h2>
          <p>{{ activeVariant.description }}</p>
        </div>
        <div class="de-variant-tabs" role="tablist" aria-label="五套内容布局">
          <button v-for="variant in variants" :key="variant.id" type="button" role="tab"
            :aria-selected="activeVariant.id === variant.id" :class="{ active: activeVariant.id === variant.id }"
            @click="activeVariantId = variant.id">
            {{ variant.name }}
          </button>
        </div>
      </section>

      <section class="de-toolbar" aria-label="演示控制">
        <div class="de-page-tabs" role="tablist" aria-label="业务页面">
          <button v-for="page in pages" :key="page.id" type="button" role="tab"
            :aria-selected="activePage === page.id" :class="{ active: activePage === page.id }"
            @click="activePage = page.id">{{ page.label }}</button>
        </div>
        <label class="de-state">状态
          <select v-model="viewState" aria-label="切换演示状态">
            <option value="normal">正常</option><option value="loading">载入中</option>
            <option value="empty">空态</option><option value="error">错误</option>
          </select>
        </label>
      </section>

      <div v-if="viewState === 'loading'" class="de-state-panel" aria-live="polite">正在读取演示数据…</div>
      <div v-else-if="viewState === 'empty'" class="de-state-panel"><strong>还没有{{ currentPage.label }}数据</strong><span>切回正常状态继续体验本地演示。</span></div>
      <div v-else-if="viewState === 'error'" class="de-state-panel de-state-panel--error"><strong>演示数据读取失败</strong><button type="button" @click="viewState = 'normal'">重试</button></div>
      <template v-else>
        <section v-if="activePage === 'chat'" class="de-content de-chat" aria-label="聊天工作区">
          <aside class="de-rail"><span class="de-eyebrow">SESSIONS</span><button v-for="session in sessions" :key="session.id" type="button" :class="{ selected: selectedSession === session.id }" @click="selectedSession = session.id">{{ session.title }}<small>{{ session.meta }}</small></button><button type="button" class="de-link" @click="newSession">＋ 新建会话</button></aside>
          <div class="de-chat-main"><div class="de-chat-head"><div><span class="de-eyebrow">{{ selectedSessionTitle }}</span><h3>和 Atlas 一起整理研究结论</h3></div><button type="button" class="de-icon" aria-label="打开会话详情" @click="detailOpen = true">⋯</button></div><div class="de-messages"><article class="de-message"><b>Atlas</b><p>我已将三个来源归并为一份可执行摘要，保留了出处和待确认项。</p><small>工具调用 · 知识库检索 · 2.4s</small></article><article v-for="message in chatMessages" :key="message.id" class="de-message de-message--user"><b>你</b><p>{{ message.text }}</p></article></div><div class="de-composer"><textarea v-model="draft" aria-label="输入消息" placeholder="输入消息，Shift + Enter 换行" @keydown.enter.exact.prevent="sendMessage"></textarea><div class="de-composer-actions"><button type="button" @click="attachMock">{{ attachment ? '已附 '+attachment : '＋ 附件（模拟）' }}</button><button type="button" class="de-primary" :disabled="!draft.trim() || sending" @click="sendMessage">{{ sending ? '生成中…' : '发送' }}</button><button v-if="sending" type="button" @click="stopSending">停止</button></div></div></div>
          <aside class="de-context"><span class="de-eyebrow">RUN CONTEXT</span><strong>研究助理</strong><dl><dt>模型</dt><dd>GPT-4o mini</dd><dt>知识库</dt><dd>产品规范 · 42 篇</dd><dt>温度</dt><dd>0.2</dd></dl><button type="button" @click="detailOpen = true">查看运行记录</button></aside>
        </section>

        <section v-else-if="activePage === 'agents'" class="de-content de-agents" aria-label="Agent 管理">
          <div class="de-section-head"><div><span class="de-eyebrow">AGENT CATALOG</span><h3>可组合的工作角色</h3></div><div class="de-actions"><input v-model="search" aria-label="搜索 Agent" placeholder="搜索名称或模型" /><button type="button" class="de-primary" @click="openForm('新增 Agent')">新增 Agent</button></div></div>
          <div class="de-agent-layout"><nav class="de-index"><button v-for="group in ['全部', '研究', '生产', '已停用']" :key="group" type="button" :class="{ selected: agentGroup === group }" @click="agentGroup = group">{{ group }}<span>{{ groupCount(group) }}</span></button></nav><div class="de-agent-list"><article v-for="agent in filteredAgents" :key="agent.id" class="de-agent-card"><div class="de-avatar">{{ agent.name.slice(0, 1) }}</div><div class="de-agent-copy"><h4>{{ agent.name }} <span :class="['de-status', agent.enabled ? 'on' : 'off']">{{ agent.enabled ? '启用' : '停用' }}</span></h4><p>{{ agent.description }}</p><small>{{ agent.model }} · {{ agent.tools }} 个工具 · 最近运行 {{ agent.lastRun }}</small></div><button type="button" class="de-icon" :aria-label="'编辑 '+agent.name" @click="openForm('编辑 '+agent.name)">✎</button></article><div v-if="!filteredAgents.length" class="de-inline-empty">没有匹配的 Agent</div></div></div>
        </section>

        <section v-else class="de-content de-table-page" :class="'de-' + activePage" :aria-label="currentPage.label">
          <div class="de-section-head"><div><span class="de-eyebrow">{{ currentPage.kicker }}</span><h3>{{ currentPage.label }}</h3><p>{{ currentPage.description }}</p></div><div class="de-actions"><input v-if="activePage === 'models' || activePage === 'runs' || activePage === 'knowledge'" v-model="search" aria-label="搜索列表" placeholder="搜索…" /><button type="button" @click="exportMock">导出模拟数据</button><button v-if="activePage === 'knowledge'" type="button" @click="openForm('上传文档（模拟）')">上传文档</button></div></div>
          <div v-if="activePage === 'settings'" class="de-settings-layout"><nav class="de-settings-nav"><button v-for="item in ['通用', '模型默认值', '权限与安全', '通知']" :key="item" type="button" :class="{ selected: settingTab === item }" @click="settingTab = item">{{ item }}</button></nav><div class="de-form-card"><h4>{{ settingTab }}</h4><label>工作区名称<input v-model="settings.workspace" aria-label="工作区名称" /></label><label class="de-switch-row">自动保存<span role="switch" tabindex="0" :aria-checked="settings.autosave" :class="['de-switch', { on: settings.autosave }]" @click="settings.autosave = !settings.autosave" @keydown.space.prevent="settings.autosave = !settings.autosave"><i></i></span></label><label>默认模型<select v-model="settings.model" aria-label="默认模型"><option>GPT-4o mini</option><option>Claude 3.5 Sonnet</option><option>Qwen 2.5</option></select></label><button type="button" class="de-primary" @click="saveSettings">保存配置</button><span v-if="saved" class="de-saved">已保存到本地演示状态</span></div></div>
          <template v-else><div class="de-metrics"><div v-for="metric in metricsForPage" :key="metric.label"><small>{{ metric.label }}</small><strong>{{ metric.value }}</strong><span>{{ metric.note }}</span></div></div><div class="de-table-wrap"><table><thead><tr><th v-for="head in tableHeaders" :key="head"><button v-if="head === '名称' || head === '更新时间'" type="button" @click="sortAsc = !sortAsc">{{ head }} {{ sortAsc ? '↑' : '↓' }}</button><span v-else>{{ head }}</span></th></tr></thead><tbody><tr v-for="row in visibleRows" :key="row.name"><td><strong>{{ row.name }}</strong><small>{{ row.sub }}</small></td><td>{{ row.status }}</td><td>{{ row.model }}</td><td>{{ row.updated }}</td><td><button type="button" class="de-row-action" @click="openForm('查看 '+row.name)">查看</button></td></tr></tbody></table><div class="de-pagination"><span>显示 {{ visibleRows.length }} / {{ rows.length }} 条</span><button type="button" :disabled="page === 1" @click="page--">上一页</button><button type="button" :disabled="page * pageSize >= filteredRows.length" @click="page++">下一页</button></div></div></template>
        </section>
      </template>

      <div v-if="detailOpen" class="de-modal-backdrop" role="presentation" @click.self="detailOpen = false"><section class="de-modal" role="dialog" aria-modal="true" aria-label="本地演示详情"><button type="button" class="de-modal-close" aria-label="关闭详情" @click="detailOpen = false">×</button><span class="de-eyebrow">LOCAL MOCK RESULT</span><h3>运行记录已展开</h3><p>这里展示具体操作结果、工具调用和耗时。没有请求真实 API。</p><button type="button" class="de-primary" @click="detailOpen = false">完成</button></section></div>
      <div v-if="formTitle" class="de-modal-backdrop" role="presentation" @click.self="formTitle = ''"><form class="de-modal" @submit.prevent="saveForm"><button type="button" class="de-modal-close" aria-label="关闭表单" @click="formTitle = ''">×</button><span class="de-eyebrow">LOCAL MOCK FORM</span><h3>{{ formTitle }}</h3><label>名称<input v-model="formName" required aria-label="名称" /></label><label>说明<textarea v-model="formDescription" required aria-label="说明"></textarea></label><p v-if="formError" class="de-form-error">{{ formError }}</p><button type="submit" class="de-primary">保存并返回列表</button></form></div>
    </div>
  </RePage>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import RePage from '@/components/ui/RePage.vue'

type PageId = 'chat' | 'agents' | 'models' | 'knowledge' | 'runs' | 'settings' | 'usage'
const pages: Array<{ id: PageId; label: string; kicker: string; description: string }> = [
  { id: 'chat', label: '聊天工作区', kicker: 'CHAT WORKSPACE', description: '会话、上下文与生成过程同屏可见。' },
  { id: 'agents', label: 'Agent', kicker: 'AGENT CATALOG', description: '按角色组织工具和运行模型。' },
  { id: 'models', label: '模型供应商', kicker: 'MODEL ROUTING', description: '渠道、能力与健康状态的清晰台账。' },
  { id: 'knowledge', label: '知识库', kicker: 'KNOWLEDGE BASE', description: '文档、索引状态和检索范围。' },
  { id: 'runs', label: '运行记录', kicker: 'RUN HISTORY', description: '可回溯每次任务的输入与输出。' },
  { id: 'settings', label: '系统配置', kicker: 'SYSTEM SETTINGS', description: '工作区偏好和安全策略。' },
  { id: 'usage', label: '用量分析', kicker: 'USAGE ANALYTICS', description: '成本、调用量与趋势概览。' },
]
const variants = [
  { id: 'atlas', name: 'Atlas', description: '分层导航与上下文并列，适合研究型工作流。' },
  { id: 'studio', name: 'Studio', description: '编辑台式画布把主任务置于中央，辅助信息按需出现。' },
  { id: 'signal', name: 'Signal', description: '状态优先的队列与时间线，适合运维和高频回溯。' },
  { id: 'canvas', name: 'Canvas', description: '模块化卡片与自由编排，适合多来源知识工作。' },
  { id: 'console', name: 'Console', description: '紧凑表格与键盘导向，适合管理员批量处理。' },
]
const activeVariantId = ref('atlas'); const activePage = ref<PageId>('chat'); const viewState = ref('normal'); const search = ref(''); const sortAsc = ref(true); const page = ref(1); const pageSize = 4
const activeVariant = computed(() => variants.find(item => item.id === activeVariantId.value) || variants[0]); const currentPage = computed(() => pages.find(item => item.id === activePage.value) || pages[0])
const sessions = [{ id: 's1', title: '季度研究摘要', meta: '刚刚 · 12 条消息' }, { id: 's2', title: '供应商比较', meta: '昨天 · 8 条消息' }, { id: 's3', title: '发布清单', meta: '周一 · 21 条消息' }]; const selectedSession = ref('s1'); const selectedSessionTitle = computed(() => sessions.find(item => item.id === selectedSession.value)?.title || '新会话'); const draft = ref(''); const sending = ref(false); const attachment = ref(''); const chatMessages = ref<Array<{ id: number; text: string }>>([])
const agents = ref([{ id: 1, name: 'Atlas Researcher', description: '整理来源并生成带出处的研究摘要', model: 'GPT-4o mini', tools: 6, lastRun: '2 分钟前', enabled: true, group: '研究' }, { id: 2, name: 'Release Planner', description: '从需求拆解发布计划与风险项', model: 'Claude 3.5 Sonnet', tools: 4, lastRun: '昨天', enabled: true, group: '生产' }, { id: 3, name: 'Legacy Reviewer', description: '复核旧文档中的兼容性约束', model: 'Qwen 2.5', tools: 3, lastRun: '从未', enabled: false, group: '已停用' }]); const agentGroup = ref('全部'); const filteredAgents = computed(() => agents.value.filter(agent => (agentGroup.value === '全部' || agent.group === agentGroup.value) && `${agent.name} ${agent.model}`.toLowerCase().includes(search.value.toLowerCase()))); const groupCount = (group: string) => group === '全部' ? agents.value.length : agents.value.filter(agent => agent.group === group).length
const rows = computed(() => { const base = activePage.value === 'knowledge' ? [['产品规范库', '就绪', 'text-embedding-3-small', '今天 09:42'], ['API 参考', '处理中', 'bge-m3', '昨天 18:11'], ['设计决策', '就绪', 'text-embedding-3-small', '周一 16:20']] : activePage.value === 'runs' ? [['run-20261210-092', '成功', 'Atlas Researcher', '今天 09:42'], ['run-20261210-087', '失败', 'Release Planner', '今天 08:16'], ['run-20261209-221', '成功', 'Atlas Researcher', '昨天 18:20']] : activePage.value === 'models' ? [['OpenAI', '健康', 'GPT-4o mini', '今天 09:42'], ['Anthropic', '健康', 'Claude 3.5 Sonnet', '昨天 20:10'], ['Qwen', '需检查', 'Qwen 2.5', '周一 16:20']] : [['Token 统计', '正常', '本月 2.4M', '今天 09:42'], ['调用成本', '正常', '¥186.40', '昨天 20:10'], ['错误率', '关注', '1.8%', '周一 16:20']]; return base.map(item => ({ name: item[0], status: item[1], model: item[2], updated: item[3], sub: activePage.value === 'knowledge' ? '文档与索引' : '演示记录' })) })
const filteredRows = computed(() => rows.value.filter(row => `${row.name} ${row.model}`.toLowerCase().includes(search.value.toLowerCase()))); const visibleRows = computed(() => { const result = [...filteredRows.value].sort((a, b) => sortAsc.value ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name)); return result.slice((page.value - 1) * pageSize, page.value * pageSize) }); const tableHeaders = ['名称', '状态', '模型/数值', '更新时间', '操作']; const metricsForPage = computed(() => [{ label: '总条目', value: activePage.value === 'usage' ? '2.4M' : '42', note: '较上周 +12%' }, { label: '健康状态', value: '98.2%', note: '最近 24 小时' }, { label: '待处理', value: activePage.value === 'runs' ? '2' : '6', note: '需要关注' }])
const detailOpen = ref(false); const formTitle = ref(''); const formName = ref(''); const formDescription = ref(''); const formError = ref(''); const settingTab = ref('通用'); const settings = ref({ workspace: 'AI 研究工作区', model: 'GPT-4o mini', autosave: true }); const saved = ref(false)
function newSession() { selectedSession.value = `new-${Date.now()}`; sessions.push({ id: selectedSession.value, title: '新会话', meta: '刚刚 · 0 条消息' }) }
function sendMessage() { if (!draft.value.trim()) return; const text = draft.value.trim(); chatMessages.value.push({ id: Date.now(), text }); draft.value = ''; sending.value = true; window.setTimeout(() => { if (sending.value) { sending.value = false; chatMessages.value.push({ id: Date.now(), text: '已收到，我会基于当前上下文继续处理。' }) } }, 700) }
function stopSending() { sending.value = false }
function attachMock() { attachment.value = attachment.value ? '' : 'brief.pdf' }
function openForm(title: string) { formTitle.value = title; formName.value = ''; formDescription.value = '' ; formError.value = '' }
function saveForm() { if (!formName.value.trim() || !formDescription.value.trim()) { formError.value = '名称和说明均为必填项'; return }; formTitle.value = '' }
function saveSettings() { saved.value = true; window.setTimeout(() => { saved.value = false }, 1800) }
function exportMock() { window.alert('已生成演示导出文件（mock.csv），未写入真实服务') }
</script>

<style scoped>
.design-exploration { display:flex; flex-direction:column; gap:16px; min-height:0; color:var(--text-primary); }
.de-switcher,.de-toolbar,.de-content,.de-state-panel,.de-modal { background:var(--bg-container); border:1px solid var(--border-default); border-radius:var(--radius-card, 12px); box-shadow:var(--shadow-sm); }
.de-switcher { display:flex; align-items:flex-start; justify-content:space-between; gap:20px; padding:18px 20px; }
.de-eyebrow { color:var(--text-tertiary); font-size:11px; font-weight:700; letter-spacing:.1em; }
h2,h3,h4,p { margin:0; } h2 { margin-top:5px; font-size:22px; } h3 { margin-top:4px; font-size:18px; } h4 { font-size:15px; } p { color:var(--text-secondary); line-height:1.55; }
.de-variant-tabs,.de-page-tabs,.de-actions,.de-composer-actions { display:flex; flex-wrap:wrap; gap:6px; }
button,input,select,textarea { font:inherit; } button { border:0; cursor:pointer; color:var(--text-secondary); background:transparent; } button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible { outline:var(--focus-ring); outline-offset:2px; }
.de-variant-tabs button,.de-page-tabs button,.de-toolbar select,.de-actions input,.de-actions button,.de-composer-actions button,.de-form-card button,.de-modal button { padding:8px 11px; border:1px solid var(--border-default); border-radius:var(--radius-sm, 6px); background:var(--bg-elevated); }
.de-variant-tabs button.active,.de-page-tabs button.active,.de-index button.selected,.de-settings-nav button.selected { color:var(--brand-700); background:var(--brand-50); border-color:var(--brand-200); font-weight:700; }
.de-toolbar { display:flex; justify-content:space-between; align-items:center; gap:12px; padding:10px 14px; } .de-state { display:flex; gap:8px; align-items:center; color:var(--text-secondary); font-size:12px; } .de-state select { border:1px solid var(--border-default); border-radius:var(--radius-sm, 6px); padding:7px 9px; background:var(--bg-elevated); color:var(--text-primary); }
.de-state-panel { display:flex; justify-content:center; align-items:center; gap:12px; min-height:180px; flex-direction:column; } .de-state-panel--error { color:var(--status-danger); }
.de-content { min-height:460px; overflow:hidden; } .de-chat { display:grid; grid-template-columns:190px minmax(0,1fr) 190px; } .de-rail,.de-context { padding:18px 14px; background:var(--bg-elevated); display:flex; flex-direction:column; gap:8px; } .de-rail button { text-align:left; padding:10px; border-radius:var(--radius-sm, 6px); } .de-rail button.selected { background:var(--bg-container); color:var(--text-primary); } .de-rail small,.de-agent-copy small,td small { display:block; color:var(--text-tertiary); margin-top:4px; } .de-link { color:var(--brand-600); } .de-context dl { display:grid; grid-template-columns:1fr auto; gap:10px; font-size:12px; } dt { color:var(--text-tertiary); } dd { margin:0; text-align:right; }
.design-exploration[data-variant="studio"] .de-chat { grid-template-columns:minmax(0,1fr) 230px; }
.design-exploration[data-variant="studio"] .de-rail { grid-column:1 / -1; flex-direction:row; border-bottom:1px solid var(--border-subtle); }
.design-exploration[data-variant="studio"] .de-rail button { min-width:160px; }
.design-exploration[data-variant="signal"] .de-chat { grid-template-columns:240px minmax(0,1fr); }
.design-exploration[data-variant="signal"] .de-context { grid-column:1 / -1; flex-direction:row; align-items:center; border-top:1px solid var(--border-subtle); }
.design-exploration[data-variant="signal"] .de-context dl { display:flex; gap:18px; margin:0 0 0 auto; }
.design-exploration[data-variant="canvas"] .de-chat { grid-template-columns:minmax(0,1fr); }
.design-exploration[data-variant="canvas"] .de-rail { grid-row:2; flex-direction:row; border-top:1px solid var(--border-subtle); }
.design-exploration[data-variant="canvas"] .de-context { position:absolute; margin:16px; right:0; width:180px; border:1px solid var(--border-default); border-radius:var(--radius-md, 8px); }
.design-exploration[data-variant="console"] .de-chat { grid-template-columns:210px minmax(0,1fr) 220px; }
.design-exploration[data-variant="console"] .de-message { border-radius:var(--radius-sm, 6px); }
.de-chat-main { display:flex; flex-direction:column; min-width:0; } .de-chat-head,.de-section-head { display:flex; justify-content:space-between; gap:14px; padding:18px 20px; border-bottom:1px solid var(--border-subtle); } .de-messages { flex:1; display:flex; flex-direction:column; gap:12px; padding:20px; overflow:auto; } .de-message { max-width:78%; padding:12px 14px; border-radius:var(--radius-md, 8px); background:var(--bg-elevated); } .de-message--user { align-self:flex-end; background:var(--brand-50); } .de-message p { margin:5px 0; } .de-message small { color:var(--text-tertiary); } .de-composer { padding:14px; border-top:1px solid var(--border-subtle); } textarea { width:100%; min-height:62px; resize:vertical; border:1px solid var(--border-default); border-radius:var(--radius-sm, 6px); padding:10px; color:var(--text-primary); background:var(--bg-elevated); } .de-composer-actions { margin-top:8px; justify-content:flex-end; }
.de-primary { color:var(--text-inverse)!important; background:var(--brand-600)!important; border-color:var(--brand-600)!important; } button:disabled { opacity:.5; cursor:not-allowed; }
.de-section-head { align-items:center; } .de-actions { align-items:center; } input,select { min-width:160px; border:1px solid var(--border-default); border-radius:var(--radius-sm, 6px); padding:8px 10px; color:var(--text-primary); background:var(--bg-elevated); } .de-agent-layout { display:grid; grid-template-columns:170px minmax(0,1fr); gap:16px; padding:18px; } .de-index { display:flex; flex-direction:column; gap:4px; } .de-index button,.de-settings-nav button { display:flex; justify-content:space-between; padding:9px 10px; border-radius:var(--radius-sm, 6px); text-align:left; } .de-agent-list { display:grid; grid-template-columns:repeat(auto-fit,minmax(240px,1fr)); gap:10px; } .de-agent-card { display:flex; gap:10px; align-items:flex-start; padding:14px; border:1px solid var(--border-subtle); border-radius:var(--radius-md, 8px); } .de-avatar { display:grid; place-items:center; width:34px; height:34px; border-radius:50%; color:var(--text-inverse); background:var(--brand-600); font-weight:700; flex:none; } .de-agent-copy { flex:1; min-width:0; } .de-agent-copy p { margin:6px 0; font-size:13px; } .de-status { font-size:10px; padding:2px 6px; border-radius:10px; background:var(--status-success-bg); color:var(--status-success); } .de-status.off { background:var(--bg-fill); color:var(--text-tertiary); }
.de-table-page { padding-bottom:12px; } .de-table-page > .de-section-head { padding-bottom:16px; } .de-metrics { display:grid; grid-template-columns:repeat(3,1fr); gap:10px; padding:16px 20px; } .de-metrics div { padding:12px; border-radius:var(--radius-md, 8px); background:var(--bg-elevated); } .de-metrics small,.de-metrics span { display:block; color:var(--text-tertiary); font-size:12px; } .de-metrics strong { display:block; margin:4px 0; font-size:22px; } .de-table-wrap { padding:0 20px; overflow:auto; } table { width:100%; border-collapse:collapse; text-align:left; } th,td { padding:12px 10px; border-bottom:1px solid var(--border-subtle); white-space:nowrap; } th { color:var(--text-tertiary); font-size:12px; font-weight:600; } td { font-size:13px; } th button { color:inherit; } .de-row-action { color:var(--brand-600); } .de-pagination { display:flex; justify-content:flex-end; align-items:center; gap:8px; padding-top:12px; color:var(--text-tertiary); font-size:12px; } .de-pagination button { border:1px solid var(--border-default); padding:6px 9px; border-radius:var(--radius-sm, 6px); }
.de-settings-layout { display:grid; grid-template-columns:180px minmax(0,1fr); gap:18px; padding:20px; } .de-settings-nav { display:flex; flex-direction:column; gap:4px; } .de-form-card { max-width:560px; display:flex; flex-direction:column; gap:14px; padding:18px; border:1px solid var(--border-subtle); border-radius:var(--radius-md, 8px); } .de-form-card label,.de-modal label { display:flex; flex-direction:column; gap:6px; color:var(--text-secondary); font-size:13px; } .de-switch-row { flex-direction:row!important; justify-content:space-between; align-items:center; } .de-switch { width:38px; height:22px; border-radius:20px; padding:2px; background:var(--border-strong); } .de-switch i { display:block; width:18px; height:18px; border-radius:50%; background:var(--bg-container); transition:transform .2s var(--ease-out); } .de-switch.on { background:var(--brand-600); } .de-switch.on i { transform:translateX(16px); } .de-saved { color:var(--status-success); font-size:12px; }
.de-modal-backdrop { position:fixed; inset:0; z-index:1000; display:grid; place-items:center; padding:20px; background:color-mix(in srgb,var(--text-primary) 30%,transparent); } .de-modal { width:min(460px,100%); display:flex; flex-direction:column; gap:14px; padding:22px; position:relative; } .de-modal-close { position:absolute; top:10px; right:12px; font-size:22px; } .de-form-error { color:var(--status-danger); font-size:12px; } .de-inline-empty { grid-column:1/-1; padding:40px; text-align:center; color:var(--text-tertiary); }
@media (max-width:1000px) { .de-chat { grid-template-columns:160px minmax(0,1fr); } .de-context { display:none; } }
@media (max-width:720px) { .de-switcher,.de-toolbar,.de-section-head { flex-direction:column; align-items:stretch; } .de-chat { display:flex; flex-direction:column; } .de-rail { flex-direction:row; overflow:auto; } .de-rail button { min-width:150px; } .de-agent-layout,.de-settings-layout { grid-template-columns:1fr; } .de-index,.de-settings-nav { flex-direction:row; overflow:auto; } .de-index button,.de-settings-nav button { white-space:nowrap; } .de-metrics { grid-template-columns:1fr; } .de-actions input { flex:1; min-width:0; } .de-content { min-height:0; } }
@media (prefers-reduced-motion:reduce) { * { transition-duration:0.01ms!important; scroll-behavior:auto!important; } }
</style>
