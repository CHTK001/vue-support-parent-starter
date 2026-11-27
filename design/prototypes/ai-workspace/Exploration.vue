<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import Icon from './Icon.vue'
import ChatSurface from './surfaces/ChatSurface.vue'
import ManagementSurface from './surfaces/ManagementSurface.vue'
import { capabilityGroups, directions, sessions, surfaces, type Surface } from './content'

const params = new URLSearchParams(location.search)
const direction = ref(directions.find(d => d.id === params.get('style'))?.id || 'clear')
const surface = ref<Surface>(surfaces.find(s => s.id === params.get('page'))?.id || 'chat')
const current = computed(() => directions.find(d => d.id === direction.value)!)
const currentSurface = computed(() => surfaces.find(s => s.id === surface.value)!)
const relatedSurfaces = computed(() => surfaces.filter(s => s.id !== surface.value))
const dark = ref(params.get('theme') === 'dark')
const menuOpen = ref(false)
const historyOpen = ref(false)
const activeSession = ref(sessions[0].title)
const sessionFilter = ref('')
const filteredSessions = computed(() => sessions.filter(s => s.title.includes(sessionFilter.value)))
const overlay = ref<'directions' | 'capabilities' | 'search' | 'info' | ''>('')
const overlayTitle = ref('')
const overlayText = ref('')
const search = ref('')
const searchResults = computed(() => surfaces.filter(s => (s.label + s.description).includes(search.value.trim())))
const dialog = ref<HTMLDialogElement>()
let returnFocus: HTMLElement | null = null
const notice = ref('')
let noticeTimer: ReturnType<typeof setTimeout> | undefined

function notify(text: string) {
  notice.value = text
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => { notice.value = '' }, 3500)
}
function syncUrl() {
  const url = new URL(location.href)
  url.searchParams.set('style', direction.value)
  url.searchParams.set('page', surface.value)
  url.searchParams.set('theme', dark.value ? 'dark' : 'light')
  history.replaceState({}, '', url)
}
function chooseDirection(id: typeof direction.value) { direction.value = id; syncUrl() }
function navigate(id: Surface) { surface.value = id; menuOpen.value = false; syncUrl() }
function toggleTheme() {
  dark.value = !dark.value
  document.documentElement.classList.toggle('dark', dark.value)
  document.documentElement.setAttribute('data-vxe-ui-theme', dark.value ? 'dark' : 'light')
  syncUrl()
}
async function openOverlay(kind: typeof overlay.value) {
  returnFocus = document.activeElement as HTMLElement
  overlay.value = kind
  await nextTick()
  dialog.value?.showModal()
}
function closeOverlay() { dialog.value?.close(); overlay.value = ''; returnFocus?.focus() }
function showInfo(title: string, text: string) { overlayTitle.value = title; overlayText.value = text; void openOverlay('info') }
function newSession() { activeSession.value = ''; surface.value = 'chat'; menuOpen.value = false; syncUrl(); notify('已打开新会话设计视图，内容仅在本页内保存。') }
function chooseSession(title: string) { activeSession.value = title; navigate('chat'); historyOpen.value = false }
function keyboard(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); void openOverlay('search') }
}
onMounted(() => {
  document.documentElement.classList.toggle('dark', dark.value)
  window.addEventListener('keydown', keyboard)
})
onBeforeUnmount(() => { window.removeEventListener('keydown', keyboard); clearTimeout(noticeTimer) })
</script>

<template>
  <div class="exploration" :data-direction="direction">
    <a class="skip-link" href="#workspace-content">跳到工作内容</a>
    <header class="design-bar">
      <div class="design-label"><span class="design-dot"></span><strong>AI 工作台</strong><span class="design-only">独立设计稿 · 示例数据</span></div>
      <nav class="direction-tabs" aria-label="设计方案">
        <button v-for="(d, index) in directions" :key="d.id" :aria-pressed="direction === d.id" @click="chooseDirection(d.id)"><span class="direction-number">{{ index + 1 }}</span>{{ d.short }}</button>
      </nav>
      <div class="design-actions"><button class="icon-button" :aria-label="dark ? '切换浅色' : '切换深色'" @click="toggleTheme"><Icon :name="dark ? 'sun' : 'moon'" /></button><button class="text-button" @click="openOverlay('directions')">方案说明<Icon name="chevron" /></button></div>
    </header>

    <div class="workspace-shell" :class="{ 'mobile-menu-open': menuOpen, 'history-open': historyOpen }">
      <header class="horizon-header">
        <div class="wordmark"><span class="brand-mark">A<small>i</small></span><strong>AI 工作台</strong></div>
        <nav aria-label="顶部导航"><button v-for="s in surfaces" :key="s.id" :aria-current="surface === s.id ? 'page' : undefined" @click="navigate(s.id)">{{ s.label }}</button></nav>
        <div class="horizon-global-actions"><button class="icon-button" aria-label="新建会话" @click="newSession"><Icon name="plus" /></button><button class="icon-button" aria-label="全部能力" @click="openOverlay('capabilities')"><Icon name="grid" /></button></div>
        <button class="icon-button" aria-label="全局搜索" @click="openOverlay('search')"><Icon name="search" /></button>
        <button class="avatar" aria-label="用户资料" @click="showInfo('用户资料', '设计稿中的示例账号：林。真实实现复用框架鉴权、个人资料、退出登录与角色权限，不另建登录链路。')">林</button>
      </header>

      <aside class="primary-nav" aria-label="主导航">
        <div class="sidebar-brand"><span class="brand-mark">A<small>i</small></span><div><strong>AI 工作台</strong><span>把想法变成进展</span></div></div>
        <button class="new-session primary-button" aria-label="新建会话" @click="newSession"><Icon name="plus" /><span>新建会话</span><kbd>↵</kbd></button>
        <button class="sidebar-search" @click="openOverlay('search')"><Icon name="search" /><span>搜索与快速跳转</span><kbd>⌘ K</kbd></button>
        <div class="nav-section-label">工作空间</div>
        <nav class="main-nav">
          <button v-for="s in surfaces" :key="s.id" :aria-current="surface === s.id ? 'page' : undefined" :title="s.label" @click="navigate(s.id)"><Icon :name="s.icon" /><span>{{ s.label }}</span><Icon name="chevron" class="nav-arrow" /></button>
          <button title="全部能力" @click="openOverlay('capabilities')"><Icon name="grid" /><span>全部能力</span><Icon name="chevron" class="nav-arrow" /></button>
        </nav>
        <div class="sidebar-bottom"><div class="workspace-note"><Icon name="shield" /><span>个人空间<small>工作内容由你掌控</small></span></div><button class="account-button" aria-label="个人空间" @click="showInfo('个人空间', '选定方向后保留现有个人中心、账号安全、主题、语言、通知与退出入口；管理功能继续由后端权限裁定。')"><span class="avatar">林</span><span>林的工作空间<small>个人账号</small></span><Icon name="more" /></button></div>
      </aside>

      <aside class="object-nav" :class="{ 'object-nav--history': surface === 'chat' }" aria-label="当前领域对象">
        <template v-if="surface === 'chat'">
          <div class="object-heading"><strong>最近会话</strong><button class="icon-button" aria-label="新建会话分组" @click="showInfo('新建会话分组', '分组创建、重命名、拖动归组、折叠、批量与归档在正式实现中接回原有接口。此设计稿展示入口位置，不写入业务数据。')"><Icon name="plus" /></button></div>
          <label class="search-field"><Icon name="search" /><input v-model="sessionFilter" placeholder="查找会话" aria-label="查找会话" /></label>
          <div class="session-list"><template v-for="(s, i) in filteredSessions" :key="s.title"><div v-if="i === 0 || filteredSessions[i - 1]?.group !== s.group" class="list-label">{{ s.group }}</div><button :class="{ selected: activeSession === s.title }" @click="chooseSession(s.title)"><Icon name="chat" /><span>{{ s.title }}<small>{{ s.time }}</small></span></button></template><p v-if="!filteredSessions.length" class="empty-state">没有匹配的会话，试试其他关键词。</p></div>
          <div class="project-note"><Icon name="folder" /><strong>让上下文跟着工作走</strong><p>文件、待办和执行轨迹放在会话右侧，按需展开。</p><button class="text-button" @click="showInfo('会话工作区', '保留原有文件树、预览、终端、Git、待办、目标、内置浏览器、执行轨迹与子 Agent 面板。右栏按需开启，不挤占默认阅读空间。')">了解工作区 <Icon name="arrow" /></button></div>
        </template>
        <template v-else>
          <div class="object-heading"><strong>{{ currentSurface.label }}</strong></div>
          <p class="object-description">{{ currentSurface.description }}</p>
          <div class="list-label">当前工作</div><button class="object-current" @click="notify('已位于' + currentSurface.label + '设计视图')"><Icon :name="currentSurface.icon" />{{ currentSurface.label }}</button>
          <div class="list-label">相关能力</div><button v-for="s in relatedSurfaces" :key="s.id" class="object-related" @click="navigate(s.id)"><Icon :name="s.icon" />{{ s.label }}</button>
          <div class="object-spacer"></div><span class="prototype-label">布局预览 · 非生产数据</span>
        </template>
      </aside>

      <main id="workspace-content" class="workspace-content" tabindex="-1">
        <header class="workspace-header"><div class="header-title"><button class="icon-button mobile-menu" aria-label="打开导航" :aria-expanded="menuOpen" @click="menuOpen = !menuOpen"><Icon name="menu" /></button><span class="breadcrumb">个人空间</span><Icon name="chevron" /><strong>{{ surface === 'chat' ? (activeSession || '新会话') : currentSurface.label }}</strong></div><div class="header-tools"><button v-if="surface === 'chat'" class="text-button history-toggle" :aria-pressed="historyOpen" @click="historyOpen = !historyOpen"><Icon name="chat" />历史会话</button><span class="example-indicator">示例内容</span><button class="icon-button" aria-label="页面功能说明" @click="showInfo(currentSurface.label + ' · 功能保留', '当前是可交互的独立设计稿，用来比较版式、密度、导航与响应式。正式实现会保留真实业务接口、权限、数据字段、分页、确认框与错误反馈。')"><Icon name="more" /></button></div></header>
        <ChatSurface v-if="surface === 'chat'" :key="activeSession" :direction="direction" :fresh="!activeSession" @notify="notify" @info="showInfo" />
        <ManagementSurface v-else :surface="surface" @notify="notify" @info="showInfo" />
      </main>
      <button v-if="menuOpen" class="mobile-backdrop" aria-label="收起导航" @click="menuOpen = false"></button>
    </div>
    <footer class="direction-footer"><span><b>{{ current.name }}</b><span>{{ current.signature }}</span></span><span class="footer-scope">6 类核心页面 · 明暗主题 · 响应式</span></footer>
    <div v-if="notice" class="toast" role="status"><Icon name="check" />{{ notice }}</div>

    <dialog ref="dialog" class="design-dialog" @cancel.prevent="closeOverlay" @click="(e: MouseEvent) => { if (e.target === dialog) closeOverlay() }">
      <div class="dialog-heading"><h2>{{ overlay === 'directions' ? '选择你的工作方式' : overlay === 'capabilities' ? '全部能力' : overlay === 'search' ? '搜索与快速跳转' : overlayTitle }}</h2><button class="icon-button" aria-label="关闭弹窗" @click="closeOverlay"><Icon name="close" /></button></div>
      <template v-if="overlay === 'directions'"><p class="muted">五套方向共用 Koi 设计令牌，变化发生在结构、层级与空间分配。</p><div class="direction-cards"><button v-for="d in directions" :key="d.id" :aria-pressed="direction === d.id" @click="chooseDirection(d.id)"><span class="direction-card-top"><strong>{{ d.name }}</strong><span class="tag">{{ d.tag }}</span></span><p>{{ d.description }}</p><dl><dt>标志</dt><dd>{{ d.signature }}</dd><dt>排版</dt><dd>{{ d.type }}</dd><dt>色彩</dt><dd>{{ d.color }}</dd><dt>动态</dt><dd>{{ d.motion }}</dd></dl></button></div><p class="muted">图像、音频、底库、酒馆、模拟、路由和服务入口集中于「全部能力」，本轮未重画其细页，原有能力不删减。选型后按功能清单逐页实施。</p></template>
      <template v-else-if="overlay === 'capabilities'"><p class="muted">真实应用中的入口全集。此处仅说明重构范围，不调用业务接口。</p><div class="capability-grid"><section v-for="g in capabilityGroups" :key="g.name"><h3>{{ g.name }}</h3><button v-for="item in g.items" :key="item" @click="showInfo(item, item + '将保留原有路由、权限、模型门禁、业务操作和结果反馈，应用选定布局。当前设计稿尚未展开这一细页。')">{{ item }}<Icon name="chevron" /></button></section></div></template>
      <template v-else-if="overlay === 'search'"><label class="search-field dialog-search"><Icon name="search" /><input v-model="search" placeholder="输入页面名称" aria-label="搜索页面" autofocus /></label><div class="search-results"><button v-for="s in searchResults" :key="s.id" @click="navigate(s.id); closeOverlay()"><Icon :name="s.icon" /><span><strong>{{ s.label }}</strong><small>{{ s.description }}</small></span><Icon name="arrow" /></button><p v-if="!searchResults.length" class="empty-state">没有匹配页面，试试“模型”或“知识”。</p></div></template>
      <p v-else class="info-copy">{{ overlayText }}</p>
    </dialog>
  </div>
</template>
