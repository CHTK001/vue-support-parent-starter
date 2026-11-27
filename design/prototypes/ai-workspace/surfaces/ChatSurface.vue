<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Icon from '../Icon.vue'

const props = defineProps<{ fresh: boolean; direction: string }>()
const emit = defineEmits<{ notify: [message: string]; info: [title: string, description: string] }>()
const input = ref('')
const panel = ref<'files' | 'tasks' | 'trace'>('tasks')
const workspaceVisible = ref(window.innerWidth > 800 && props.direction !== 'focus')
watch(() => props.direction, value => { workspaceVisible.value = window.innerWidth > 800 && value !== 'focus' })
const sentMessages = ref<string[]>([])
const tasks = ref([{ label: '确认需求与范围', done: true }, { label: '梳理关键变更', done: true }, { label: '整理发布说明', done: false }])
const doneCount = computed(() => tasks.value.filter(t => t.done).length)
const attached = ref('')
const uploadInput = ref<HTMLInputElement>()
const selectedModel = ref('GPT-4.1')
function send() {
  if (!input.value.trim()) return
  sentMessages.value.push(input.value.trim())
  input.value = ''
  emit('notify', '已添加到设计稿会话。本页不调用模型、不生成真实回答。')
}
function attachment(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (file) { attached.value = file.name; emit('notify', '已选择本地文件，仅展示文件名，未上传。') }
}
</script>

<template>
  <div class="chat-workbench" :class="{ 'without-inspector': !workspaceVisible }">
    <section class="conversation">
      <div class="conversation-toolbar"><span class="tag quiet-tag"><Icon name="person" />需求分析助手</span><span class="toolbar-hint">会话上下文独立保存</span><button class="icon-button inspector-toggle" :aria-label="workspaceVisible ? '收起工作区' : '展开工作区'" :aria-pressed="workspaceVisible" @click="workspaceVisible = !workspaceVisible"><Icon name="panel" /></button></div>
      <div class="message-scroll">
        <div v-if="fresh" class="chat-welcome"><div class="welcome-glyph"><Icon name="chat" /></div><span class="eyebrow">从一个清晰的目标开始</span><h1>今天，一起推进什么？</h1><p>写一份文档，读懂一组资料，或把复杂问题拆成下一步。</p><div class="starter-list"><button v-for="s in ['帮我梳理这份需求的重点', '比较两个技术方案的取舍', '根据资料整理一份发布说明']" :key="s" @click="input = s"><Icon name="arrow" />{{ s }}</button></div></div>
        <template v-else>
          <div class="conversation-context"><span class="eyebrow">内容整理 / 发布准备</span><h1>把变更，写成用户看得懂的进展。</h1><p>梳理重点、确认影响，再整理一份可以直接使用的发布说明。</p></div>
          <div class="user-message"><span class="message-avatar avatar">林</span><div><div class="message-meta"><strong>你</strong><span>10:42</span></div><p>帮我整理这一版的发布说明，重点说明知识库检索优化和会话工作区的变化。</p><span class="attachment-chip"><Icon name="file" />产品需求说明.pdf <small>2.4 MB</small></span></div></div>
          <article class="assistant-message"><span class="assistant-avatar"><Icon name="model" /></span><div class="assistant-body"><div class="message-meta"><strong>需求分析助手</strong><span>示例回答</span><span class="tag">已完成</span></div><p>我把这次更新整理成了两个用户能直接感知的变化：</p><h2>资料更好找，过程更清楚</h2><p>知识库中的文档处理状态集中展示。检索结果保留来源，方便回到原文核对；遇到尚未就绪的资料，也能明确知道下一步该做什么。</p><h2>对话与工作，在同一个空间</h2><p>会话右侧聚合文件、待办与执行轨迹。需要时展开，专注阅读时收起，让上下文始终跟着当前任务走。</p><div class="source-reference"><Icon name="book" /><span>参考资料 <strong>产品需求说明.pdf</strong><small>第 3—5 页 · 示例引用</small></span><button class="icon-button" aria-label="查看参考资料" @click="emit('info', '参考资料', '正式实现打开原有文件预览并定位引用。本设计稿仅展示引用结构，没有可下载的业务文件。')"><Icon name="arrow" /></button></div><div class="message-actions"><button class="text-button" @click="emit('info', '复制回答', '正式实现沿用原有消息复制能力，复制 Markdown 正文。当前为示例回答，不复制到系统剪贴板。')"><Icon name="copy" />复制</button><button class="text-button" @click="emit('info', '重新生成', '正式实现保留原有重试、停止、恢复订阅与分支逻辑。此设计稿不会发送请求。')"><Icon name="refresh" />重新生成</button><button class="icon-button" aria-label="更多消息操作" @click="emit('info', '消息操作', '保留编辑、删除确认、导出、上下文、思考过程、工具调用与消息分支等原有入口。')"><Icon name="more" /></button><span>示例 · 1,248 tokens</span></div></div></article>
        </template>
        <div v-for="(text, i) in sentMessages" :key="i" class="prototype-message"><span class="tag">设计交互</span><p>{{ text }}</p><small>内容已添加到本页；未调用 AI 服务。</small></div>
      </div>
      <div class="composer-area"><div class="follow-ups"><button @click="input = '将发布说明改成面向团队的简短版本'">再简短一点<Icon name="arrow" /></button><button @click="input = '为发布说明补充升级注意事项'">补充升级注意事项<Icon name="arrow" /></button></div><form class="composer" @submit.prevent="send"><div v-if="attached" class="selected-file"><Icon name="file" />{{ attached }}<button type="button" class="icon-button" aria-label="移除附件" @click="attached = ''"><Icon name="close" /></button></div><textarea v-model="input" rows="2" placeholder="描述你的问题，或继续推进当前任务…" aria-label="消息内容" @keydown.ctrl.enter.prevent="send"></textarea><div class="composer-bottom"><div><button type="button" class="icon-button" aria-label="添加附件" @click="uploadInput?.click()"><Icon name="attach" /></button><input ref="uploadInput" type="file" hidden @change="attachment" /><label class="model-select"><Icon name="model" /><select v-model="selectedModel" aria-label="选择模型"><option>GPT-4.1</option><option>DeepSeek V3</option><option>Claude Sonnet</option></select></label><button type="button" class="text-button composer-tools" @click="emit('info', '工具与能力', '保留 MCP、技能、角色、联网、知识库、工作目录与附件配置，最终接回原有选择面板。')"><Icon name="grid" />工具</button></div><button class="send-button" aria-label="发送消息" :disabled="!input.trim()"><Icon name="send" /></button></div></form><p class="composer-caption">独立设计稿：发送仅演示界面交互，不产生模型费用。<span>Ctrl + Enter 发送</span></p></div>
    </section>
    <aside v-if="workspaceVisible" class="inspector"><div class="inspector-heading"><div><Icon name="panel" /><strong>工作区</strong></div><button class="icon-button" aria-label="关闭工作区" @click="workspaceVisible = false"><Icon name="close" /></button></div><div class="inspector-tabs" role="tablist" aria-label="工作区内容"><button v-for="tab in [{ id: 'tasks', label: '待办' }, { id: 'files', label: '文件' }, { id: 'trace', label: '轨迹' }] as const" :key="tab.id" role="tab" :aria-selected="panel === tab.id" @click="panel = tab.id">{{ tab.label }}</button></div><template v-if="panel === 'tasks'"><div class="inspector-intro"><span class="eyebrow">当前目标</span><h3>完成本次发布准备</h3><p>每一步都有明确的完成状态。</p></div><div class="task-progress"><span>{{ doneCount }} / {{ tasks.length }} 已完成</span><progress :value="doneCount" :max="tasks.length"></progress></div><div class="task-list"><label v-for="task in tasks" :key="task.label"><input v-model="task.done" type="checkbox" /><span :class="{ done: task.done }">{{ task.label }}</span></label></div><div class="inspector-callout"><Icon name="file" /><span>发布说明.md<small>本次会话的交付物 · 示例</small></span></div><button class="text-button inspector-link" @click="emit('info', '待办与目标', '正式实现使用原有会话待办与目标接口；勾选结果需持久化、刷新后回显，并在验收后还原数据。')">管理目标与待办<Icon name="arrow" /></button></template><template v-else-if="panel === 'files'"><div class="inspector-intro"><h3>当前会话文件</h3><p>文件与会话上下文一起组织。</p></div><button v-for="file in ['产品需求说明.pdf', '发布说明.md', '升级检查清单.md']" :key="file" class="file-row" @click="emit('info', file, '示例文件。正式实现使用原有工作区文件读取与预览接口。')"><Icon name="file" /><span>{{ file }}</span><Icon name="chevron" /></button><button class="text-button inspector-link" @click="emit('info', '更多工作区能力', '保留终端、Git、内置浏览器、文件预览、分区拖动和全屏。')">终端、Git 与浏览器<Icon name="arrow" /></button></template><template v-else><div class="inspector-intro"><h3>执行轨迹</h3><p>示例流程，不代表真实执行。</p></div><ol class="trace-list"><li><Icon name="check" /><span>读取附件<small>产品需求说明.pdf</small></span></li><li><Icon name="check" /><span>梳理关键变化<small>知识库与工作区</small></span></li><li><Icon name="check" /><span>整理回答<small>等待你的下一步指示</small></span></li></ol></template><div class="inspector-footnote"><span class="status-dot"></span>示例工作区 · 当前会话</div></aside>
  </div>
</template>
