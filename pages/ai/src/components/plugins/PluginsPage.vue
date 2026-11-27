<template>
    <div class="h-full overflow-hidden flex flex-col" data-page="plugins">
        <div class="flex-1 flex flex-col overflow-hidden">
            <div class="flex-1 overflow-auto pb-4" style="scrollbar-gutter: stable both-edges;">
                <!-- 内容区：与助手工作台（CharactersPage）同口径，始终吃满剩余宽高（2026-11-21 定版） -->
                <div class="py-3 px-4 w-full min-h-full flex flex-col">
                    <!-- 方案 10 · 双仓工作台：左「我的托盘」+ 渐变轴 + 右「市场」 -->
                    <!-- pm-split flex:1：市场内容不足一屏时整块（含渐变轴）仍吃满可视高度；
                         内容超出一屏时按内容高正常滚动（min-height:auto 兜底），托盘 sticky 吸附不变 -->
                    <div class="pm-split flex-1" :class="{ 'pm-split--rail-hidden': activeSlice.railHidden }"
                        :style="{ '--pm-tray-w': trayWidth + 'px' }">
                        <!-- 索引栏收起后的左缘展开钮 -->
                        <button v-if="activeSlice.railHidden" type="button" class="pm-rail-expand"
                            :title="t('plugins.market.expandRail')"
                            :aria-label="t('plugins.market.expandRail')"
                            @click="activeSlice.railHidden = false">
                            <el-icon><Expand /></el-icon>
                        </button>

                        <!-- 左仓：我的托盘（常驻）+ 类目/状态筛选索引 -->
                        <aside v-show="!activeSlice.railHidden" class="pm-tray">
                            <div class="pm-tray-section">
                                <div class="pm-tray-head">
                                    <span class="pm-tray-title">{{ t('plugins.market.trayTitle') }}</span>
                                    <span class="pm-tray-count">{{ activeTray.length }}</span>
                                </div>
                                <ul v-if="activeTray.length" class="pm-tray-list">
                                    <li v-for="member in activeTray" :key="member.id">
                                        <button type="button" class="pm-tray-item"
                                            :title="member.roleId ? t('plugins.market.trayChat') : t('plugins.market.trayBrowse')"
                                            @click="openTrayItem(member)">
                                            <CardAvatar :src="member.avatar" :name="member.title" size="sm"
                                                class="pm-tray-avatar" />
                                            <span class="pm-tray-meta">
                                                <span class="pm-tray-name">{{ member.title }}</span>
                                                <span class="pm-tray-cat">{{ member.category }}</span>
                                            </span>
                                        </button>
                                    </li>
                                </ul>
                                <div v-else class="pm-tray-empty">
                                    <p>{{ t('plugins.market.trayEmpty') }}</p>
                                    <ReButton link type="primary" size="small" @click="goTrayBrowse">
                                        {{ t('plugins.market.trayGo') }}
                                    </ReButton>
                                </div>
                            </div>

                            <div class="pm-tray-divider"></div>

                            <!-- 筛选索引：类目（随市场切换，真实计数） -->
                            <div class="pm-tray-section">
                                <div class="pm-tray-head">
                                    <span class="pm-tray-title">{{ t('plugins.market.categories') }}</span>
                                    <button type="button" class="pm-rail-toggle"
                                        :title="t('plugins.market.collapseRail')"
                                        :aria-label="t('plugins.market.collapseRail')"
                                        @click="activeSlice.railHidden = true">
                                        <el-icon><Fold /></el-icon>
                                    </button>
                                </div>
                                <button type="button" class="pm-rail-item"
                                    :class="{ 'is-active': activeSlice.category === '' }"
                                    @click="setTrayCategory('')">
                                    <span class="pm-rail-label">{{ t('plugins.market.allCategories') }}</span>
                                    <span class="pm-rail-num">{{ activeSlice.total }}</span>
                                </button>
                                <button v-for="cat in activeSlice.categories" :key="cat" type="button"
                                    class="pm-rail-item" :class="{ 'is-active': activeSlice.category === cat }"
                                    @click="setTrayCategory(cat)">
                                    <span class="pm-rail-label">{{ cat }}</span>
                                    <span class="pm-rail-num">{{ activeSlice.categoryCounts[cat] || 0 }}</span>
                                </button>
                            </div>

                            <div class="pm-tray-divider"></div>

                            <!-- 筛选索引：状态 -->
                            <div class="pm-tray-section">
                                <div class="pm-tray-title">{{ t('plugins.market.status') }}</div>
                                <button type="button" class="pm-rail-item"
                                    :class="{ 'is-active': activeSlice.status === '' }"
                                    @click="setTrayStatus('')">
                                    <span class="pm-rail-label">{{ t('plugins.market.allStatus') }}</span>
                                </button>
                                <button v-for="st in activeSlice.statuses" :key="st.key" type="button"
                                    class="pm-rail-item" :class="{ 'is-active': activeSlice.status === st.key }"
                                    @click="setTrayStatus(st.key)">
                                    <span class="pm-dot" :class="`pm-dot--${st.tone}`"></span>
                                    <span class="pm-rail-label">{{ st.label }}</span>
                                    <span class="pm-rail-num">{{ st.count }}</span>
                                </button>
                            </div>

                            <div class="pm-tray-tip">{{ t('plugins.market.railTip') }}</div>
                        </aside>

                        <!-- 渐变轴：左右仓分界（Re ResizeHandle 承接，拖动调节托盘宽度；收起时一并隐藏） -->
                        <ResizeHandle v-show="!activeSlice.railHidden" direction="horizontal"
                            class="pm-axis pm-axis--handle" :title="t('plugins.market.dragResize')"
                            :aria-label="t('plugins.market.dragResize')" @resize="onTrayResize"
                            @resize-end="onTrayResizeEnd" />

                        <!-- 右仓：市场（胶囊 tabs + 搜索 / 主操作 + 筛选 chips + 四市场） -->
                        <section class="pm-mkt">
                            <div class="pm-mkt-head">
                                <nav class="pm-tabs" role="tablist" :aria-label="t('plugins.page.title')">
                                    <button v-for="card in marketTabs" :key="card.key" type="button" role="tab"
                                        class="pm-tab" :class="{ 'is-active': currentTabValue === card.key }"
                                        :aria-selected="currentTabValue === card.key"
                                        @click="handleTabChange(card.key)">
                                        <span class="pm-tab-ico"><component :is="card.icon" /></span>
                                        <span class="pm-tab-name">{{ card.label }}</span>
                                        <span class="pm-tab-count">{{ card.count }}</span>
                                        <!-- Skills 可更新数角标（点击直达「可更新」状态桶） -->
                                        <span v-if="card.key === 'skills' && updatableCount > 0" class="pm-tab-badge"
                                            :title="t('plugins.market.updatableBadge', { count: updatableCount })"
                                            @click.stop="openUpdatableSkills">{{ updatableCount }}</span>
                                    </button>
                                </nav>
                                <div class="pm-mkt-actions">
                                    <el-input v-model="activeSlice.keyword" class="pm-search" size="default" clearable
                                        :placeholder="activeSearchPlaceholder"
                                        :aria-label="t('plugins.market.searchLabel')"
                                        @keyup.enter="handleSearchEnter" @clear="handleSearchClear">
                                        <template #prefix>
                                            <el-icon><Search /></el-icon>
                                        </template>
                                    </el-input>
                                    <ReButton v-if="activeCta" type="primary" size="default"
                                        @click="handlePrimaryAction">
                                        {{ activeCta }}
                                    </ReButton>
                                </div>
                            </div>

                            <!-- 已生效筛选 chips：单删 + 一键清空 -->
                            <div v-if="activeFilterChips.length" class="pm-chips">
                                <span v-for="chip in activeFilterChips" :key="chip.key" class="pm-chip">
                                    <span class="pm-chip-label">{{ chip.label }}</span>
                                    <button type="button" class="pm-chip-x"
                                        :title="t('plugins.market.removeFilter')"
                                        :aria-label="t('plugins.market.removeFilter')"
                                        @click="clearChip(chip)">×</button>
                                </span>
                                <button type="button" class="pm-chips-clear" @click="clearAllFiltersQuiet">
                                    {{ t('plugins.market.clearAll') }}
                                </button>
                            </div>

                            <!-- 五市场（v-show 全挂载，保证真实计数） -->
                            <CharacterMarket v-show="currentTabValue === 'characters'" ref="charactersRef" />
                            <Skills v-show="currentTabValue === 'skills'" ref="skillsRef" />
                            <MCPServers v-show="currentTabValue === 'mcp'" ref="mcpRef" />
                            <LocalTools v-show="currentTabValue === 'local-tools'" ref="localToolsRef" />
                            <NpmPlugins v-show="currentTabValue === 'npm'" ref="npmRef" />
                        </section>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { ref, onMounted, computed, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { isAdmin } from '@repo/core'
import { Search, Fold, Expand } from '@element-plus/icons-vue'
import MCPServers from './MCPServers.vue'
import LocalTools from './LocalTools.vue'
import NpmPlugins from './NpmPlugins.vue'
import Skills from './Skills.vue'
import CharacterMarket from './CharacterMarket.vue'
import CardAvatar from '@/components/ui/CardAvatar.vue'
import { pluginsMarket, type MarketKey, type MarketTrayItem } from './plugins-market'
import { useSelectedCharacter } from '@/composables/useSelectedCharacter'
import { pauseRouteProgressOnce } from '@/utils/routeProgress'
import { ResizeHandle } from '@repo/ui/re-split-layout'

import {
    Dumbbell16Regular,
    WrenchScrewdriver24Regular,
    Code24Regular,
    ContactCard20Regular,
    Box20Regular
} from '@vicons/fluent'

import { useRouter, useRoute } from 'vue-router'
import ReButton from '@repo/ui/re-button'

const router = useRouter()
const route = useRoute()
const { t } = useI18n()
const { setSelectedCharacter } = useSelectedCharacter()

// MCP / 本地工具 / npm 插件仅对 v-admin 开放
const admin = ref(isAdmin())
const ADMIN_ONLY = new Set(['local-tools', 'mcp', 'npm'])

// 插件设置 Tab 菜单
const sidebarItems = computed(() => [
    {
        label: t('plugins.page.tabCharacters'),
        path: 'characters',
        icon: ContactCard20Regular,
    },
    {
        label: t('plugins.page.tabLocalTools'),
        path: 'local-tools',
        icon: WrenchScrewdriver24Regular,
    },
    {
        label: t('plugins.page.tabSkills'),
        path: 'skills',
        icon: Code24Regular,
    },
    {
        label: t('plugins.page.tabMcp'),
        path: 'mcp',
        icon: Dumbbell16Regular,
    },
    {
        label: t('plugins.page.tabNpm'),
        path: 'npm',
        icon: Box20Regular,
    },
].filter((item) => admin.value || !ADMIN_ONLY.has(item.path)))

// Tab 数据（用于模板渲染）
const tabItems = computed(() => sidebarItems.value)

// 获取默认标签页
const getDefaultTabPath = () => {
    return sidebarItems.value[0]?.path || 'mcp'
}

/** 由路由参数解析目标 tab（非管理员访问受限 tab 回退默认） */
function resolveTabPath(tabParam: unknown): string {
    const raw = Array.isArray(tabParam) ? String(tabParam[0] ?? '') : String(tabParam ?? '')
    if (raw && ADMIN_ONLY.has(raw) && !admin.value) return getDefaultTabPath()
    return raw || getDefaultTabPath()
}

// setup 期即按路由参数初始化，保证带 query 直达非默认 tab 时，回填能落对市场切片
const currentTabValue = ref(resolveTabPath(route.params.tab))

/** 由指定市场的切片构造 URL query（P0 #13：?cat=&status=&q=，空值省略） */
function buildMarketQuery(tabKey: string): Record<string, string> {
    const slice = pluginsMarket[tabKey as MarketKey]
    const query: Record<string, string> = {}
    if (!slice) return query
    if (slice.category) query.cat = slice.category
    if (slice.status) query.status = slice.status
    if (slice.keyword) query.q = slice.keyword
    if (slice.sort !== 'default') query.sort = slice.sort
    return query
}

// Tab 切换处理：切市场时用目标市场切片重建 query（各市场筛选独立，不跨市场携带）
const handleTabChange = (tabName: string | number) => {
    const tabPath = typeof tabName === 'string' ? tabName : String(tabName)
    router.replace({ name: 'Plugins', params: { tab: tabPath }, query: buildMarketQuery(tabPath) })
}

// 监听路由参数变化
watch(() => route.params.tab, (newPath) => {
    const tabPath = resolveTabPath(newPath)
    if (tabPath !== currentTabValue.value) {
        currentTabValue.value = tabPath
    }
})

// URL → 筛选状态回填（刷新 / 分享链接直达；!== 守卫防循环）。
// 声明在 params.tab watcher 之后：回填时 currentTabValue 已切到目标市场。
watch(() => route.query, (query) => {
    const slice = pluginsMarket[currentTabValue.value as MarketKey]
    if (!slice) return
    const cat = typeof query.cat === 'string' ? query.cat : ''
    const status = typeof query.status === 'string' ? query.status : ''
    const kw = typeof query.q === 'string' ? query.q : ''
    const sort = query.sort === 'name' || query.sort === 'pinned' ? query.sort : 'default'
    if (slice.category !== cat) slice.category = cat
    if (slice.status !== status) slice.status = status
    if (slice.keyword !== kw) slice.keyword = kw
    if (slice.sort !== sort) slice.sort = sort
}, { immediate: true })

onMounted(() => {
    // 恢复上次的托盘宽度（夹紧到合法区间，脏数据回落默认值）
    const savedTrayWidth = Number(localStorage.getItem(TRAY_WIDTH_KEY))
    if (Number.isFinite(savedTrayWidth) && savedTrayWidth > 0) {
        trayWidth.value = clampTrayWidth(savedTrayWidth)
    }
    // 如果没有路由参数，则跳转到默认标签页
    if (!route.params.tab) {
        router.replace({ name: 'Plugins', params: { tab: getDefaultTabPath() } })
        return
    }
    // 非管理员直接访问受限 tab：重定向到默认
    const tabParam = Array.isArray(route.params.tab) ? route.params.tab[0] : (route.params.tab as string)
    if (tabParam && ADMIN_ONLY.has(tabParam) && !admin.value) {
        router.replace({ name: 'Plugins', params: { tab: getDefaultTabPath() } })
    }
})

// ── 双仓工作台：共享市场状态（筛选与真实计数由各市场组件回填） ──
const charactersRef = ref<InstanceType<typeof CharacterMarket> | null>(null)
const skillsRef = ref<InstanceType<typeof Skills> | null>(null)
const mcpRef = ref<InstanceType<typeof MCPServers> | null>(null)
const localToolsRef = ref<InstanceType<typeof LocalTools> | null>(null)
const npmRef = ref<InstanceType<typeof NpmPlugins> | null>(null)

/** 当前市场的共享切片（keyword / category / status / counts） */
const activeSlice = computed(() => pluginsMarket[currentTabValue.value as MarketKey])

// ── 双仓宽度拖拽：渐变轴由 Re ResizeHandle 承接，托盘宽度可调并持久化 ──
const TRAY_WIDTH_KEY = 'plugins-market:tray-width'
const TRAY_WIDTH_MIN = 180
const TRAY_WIDTH_MAX = 420
const TRAY_WIDTH_DEFAULT = 232
const clampTrayWidth = (v: number) =>
    Math.min(TRAY_WIDTH_MAX, Math.max(TRAY_WIDTH_MIN, Math.round(v)))
const trayWidth = ref(TRAY_WIDTH_DEFAULT)
/** 拖动分隔条：按位移增量调宽托盘（右移加宽、左移收窄，市场侧 flex:1 自动让位） */
const onTrayResize = (delta: number) => {
    trayWidth.value = clampTrayWidth(trayWidth.value + delta)
}
/** 拖动结束落 localStorage，刷新 / 换 tab 后保持 */
const onTrayResizeEnd = () => {
    try {
        localStorage.setItem(TRAY_WIDTH_KEY, String(trayWidth.value))
    } catch {
        /* 隐私模式等写入失败时静默降级为会话内生效 */
    }
}

// 筛选状态 → URL 写回（P0 #13 + sort；replace 不产生历史记录，空值/默认值省略）
watch(
    () => [currentTabValue.value, activeSlice.value.category, activeSlice.value.status, activeSlice.value.keyword, activeSlice.value.sort] as const,
    () => {
        router.replace({
            name: 'Plugins',
            params: { tab: currentTabValue.value },
            query: buildMarketQuery(currentTabValue.value),
        }).catch(() => {})
    },
)

/** 已生效筛选 chips（P1 #4）：类目 / 状态 / 关键词，支持单删与一键清空 */
const activeFilterChips = computed(() => {
    const slice = activeSlice.value
    const chips: { key: string; label: string; clear: () => void }[] = []
    if (slice.category) {
        chips.push({
            key: 'cat',
            label: t('plugins.market.chipCategory', { value: slice.category }),
            clear: () => { slice.category = '' },
        })
    }
    if (slice.status) {
        const bucket = slice.statuses.find(s => s.key === slice.status)
        if (bucket) {
            chips.push({
                key: 'status',
                label: t('plugins.market.chipStatus', { value: bucket.label }),
                clear: () => { slice.status = '' },
            })
        }
    }
    if (slice.keyword) {
        chips.push({
            key: 'kw',
            label: t('plugins.market.chipKeyword', { value: slice.keyword }),
            clear: () => { slice.keyword = '' },
        })
    }
    return chips
})

/** 一键清空当前市场全部筛选 */
function clearAllFilters() {
    const slice = activeSlice.value
    slice.category = ''
    slice.status = ''
    slice.keyword = ''
}

/** 筛选 chip 单删 / 一键清空：与托盘筛选同口径，站内轻切换不弹顶部加载条 */
function clearChip(chip: { clear: () => void }) {
    pauseRouteProgressOnce()
    chip.clear()
}
function clearAllFiltersQuiet() {
    pauseRouteProgressOnce()
    clearAllFilters()
}

/** Skills 可更新数（胶囊 tab 角标，P1 #5；来自市场组件回填的真实分桶） */
const updatableCount = computed(() =>
    pluginsMarket.skills.statuses.find(s => s.key === 'updatable')?.count ?? 0)

/** 点角标：切到 Skills 市场并选中「可更新」状态桶 */
function openUpdatableSkills() {
    pluginsMarket.skills.status = 'updatable'
    if (currentTabValue.value !== 'skills') handleTabChange('skills')
}

const activeSearchPlaceholder = computed(() => {
    const key = currentTabValue.value
    if (key === 'characters') return t('plugins.market.search.characters')
    if (key === 'skills') return t('plugins.market.search.skills')
    if (key === 'mcp') return t('plugins.market.search.mcp')
    if (key === 'local-tools') return t('plugins.market.search.localTools')
    if (key === 'npm') return t('plugins.market.search.npm')
    return ''
})

/** 胶囊 tabs：市场名 + 真实计数（托盘之外的第二层导航） */
const marketTabs = computed(() => tabItems.value.map((item) => ({
    key: item.path,
    label: item.label,
    icon: item.icon,
    count: pluginsMarket[item.path as MarketKey]?.total ?? 0,
})))

/** 页头主操作文案（各市场的「添加 / 安装」入口） */
const activeCta = computed(() => {
    const key = currentTabValue.value
    if (key === 'characters') return t('plugins.market.cta.characters')
    if (key === 'skills') return t('plugins.market.cta.skills')
    if (key === 'mcp') return t('plugins.market.cta.mcp')
    if (key === 'local-tools') return t('plugins.market.cta.localTools')
    if (key === 'npm') return t('plugins.market.cta.npm')
    return ''
})

function handlePrimaryAction() {
    if (currentTabValue.value === 'characters') charactersRef.value?.openAdd()
    else if (currentTabValue.value === 'skills') skillsRef.value?.openAdd()
    else if (currentTabValue.value === 'mcp') mcpRef.value?.openAdd()
    else if (currentTabValue.value === 'local-tools') localToolsRef.value?.openAdd()
    else if (currentTabValue.value === 'npm') npmRef.value?.openAdd()
}

/** 回车触发 SPI 检索（仅 Skills / MCP 走后端检索，其余市场关键词即时过滤） */
function handleSearchEnter() {
    if (currentTabValue.value === 'skills') skillsRef.value?.runSearch()
    else if (currentTabValue.value === 'mcp') mcpRef.value?.runSearch()
}

function handleSearchClear() {
    if (currentTabValue.value === 'skills') skillsRef.value?.clearSearch()
    else if (currentTabValue.value === 'mcp') mcpRef.value?.clearSearch()
}

// ── 我的托盘：已召唤 / 自建助手常驻清单（目前仅助手市场回填真实数据） ──
const activeTray = computed<MarketTrayItem[]>(() => pluginsMarket.characters.tray ?? [])

/** 托盘点按：自建角色直达对话；其余（内置已召唤）切回助手市场查看 */
function openTrayItem(member: MarketTrayItem) {
    // 站内轻切换不弹顶部加载条（路由级 NProgress，HTTP 的 loading:false 管不到路由）
    pauseRouteProgressOnce()
    if (member.roleId) {
        setSelectedCharacter(member.roleId)
        router.push({ name: 'Chat', params: { sessionId: 'new-session' } })
        return
    }
    handleTabChange('characters')
}

/** 托盘空态「去召唤」入口：同为托盘内轻切换，不弹顶部条 */
function goTrayBrowse() {
    pauseRouteProgressOnce()
    handleTabChange('characters')
}

/** 托盘筛选索引（类目）：先压顶部条再落状态，状态 watcher 的 router.replace 不再弹条 */
function setTrayCategory(value: string) {
    pauseRouteProgressOnce()
    activeSlice.value.category = value
}

/** 托盘筛选索引（状态）：同上 */
function setTrayStatus(value: string) {
    pauseRouteProgressOnce()
    activeSlice.value.status = value
}
</script>

<style src="./plugins-market.css"></style>
