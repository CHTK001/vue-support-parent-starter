<template>
  <div class="h-full overflow-hidden flex flex-col models-page" data-page="models">
    <!--
      页头：独立路由（/models）渲染完整 PageHeader；嵌入到配置中心时（embedded=true）
      交出标题与窗口控制，只保留供应商批量删除这排操作 —— 外层已经有页头，
      再来一个就是同一条标题栏画两遍。
    -->
    <PageHeader v-if="!embedded" :title="t('settings.models.title')">
      <template #actions>
        <button type="button" class="models-directory-toggle" :aria-expanded="mobileProvidersOpen"
          aria-controls="models-provider-directory" @click="mobileProvidersOpen = !mobileProvidersOpen">供应商目录</button>
        <!-- 供应商批量删除：勾选左侧供应商行后自动出现（不再有「多选」入口）。
             canWrite=false（非管理员）时整排不渲染：批量删除是 admin-only 接口。 -->
        <ModelsBatchActions
          v-if="canWrite"
          :selected-count="selectedProviders.length"
          :deleting="batchDeleting"
          @cancel="clearProviderSelection"
          @remove="batchDeleteProviders"
        />
      </template>
    </PageHeader>
    <!-- 内嵌模式（配置中心 → 模型管理）：外层已有页头，这里只保留那排操作；
         未选供应商时整条不渲染，避免留一条空操作条 -->
    <div v-else-if="canWrite && selectedProviders.length > 0" class="mw-toolbar">
      <ModelsBatchActions
        :selected-count="selectedProviders.length"
        :deleting="batchDeleting"
        @cancel="clearProviderSelection"
        @remove="batchDeleteProviders"
      />
    </div>
    <div class="flex-1 min-h-0">
      <div class="models-workspace h-full flex" :class="{ 'is-directory-open': mobileProvidersOpen }">
        <button v-if="embedded" type="button" class="models-directory-toggle models-directory-toggle--embedded"
          :aria-expanded="mobileProvidersOpen" aria-controls="models-provider-directory"
          @click="mobileProvidersOpen = !mobileProvidersOpen">供应商目录</button>
        <button v-if="mobileProvidersOpen" type="button" class="models-directory-backdrop" aria-label="关闭供应商目录"
          @click="mobileProvidersOpen = false"></button>
        <!-- 左侧：供应商导航 -->
        <aside id="models-provider-directory" class="mw-aside">
          <div class="mw-aside-head">
            <span class="mw-aside-title">{{ t('settings.models.providers') }}</span>
            <div class="mw-aside-actions">
              <!-- 能力排行：固定六维综合分 TOP 榜（只读入口，不限管理员） -->
              <button class="mw-round" title="能力排行" @click="openCapabilityRanking">
                <el-icon :size="18"><DataAnalysis /></el-icon>
              </button>
              <!-- 模型统计：智能/成本/价格/能力/性能/上下文/用量/版本对比图表 -->
              <button class="mw-round" title="模型统计" @click="openStats">
                <el-icon :size="18"><TrendCharts /></el-icon>
              </button>
              <template v-if="canWrite">
                <button class="mw-round" title="从配置导入" @click="openImport">
                  <el-icon :size="18"><UploadOutlined /></el-icon>
                </button>
                <button class="mw-round" :title="t('settings.models.addCustom')" @click="handleCreate">
                  <el-icon :size="18"><AddOutlined /></el-icon>
                </button>
              </template>
            </div>
          </div>

          <!--
            供应商搜索：供应商一多靠滚动找太慢。
            匹配名称 / 标识 / 平台三处——用户可能记得的是「doubao」而不是中文名。
          -->
          <div class="mw-aside-search">
            <el-input
              v-model="providerSearch"
              size="small"
              clearable
              placeholder="搜索名称 / 标识 / 平台"
            >
              <template #prefix>
                <el-icon :size="13"><SearchOutlined /></el-icon>
              </template>
            </el-input>
          </div>
          <div class="mw-aside-filter">
            <ReSegmented
              v-model="providerStatusFilter"
              :options="providerStatusOptions"
              size="small"
              aria-label="筛选供应商状态"
            />
            <el-select
              v-model="providerSortMode"
              size="small"
              class="mw-aside-sort"
              title="供应商排序"
              aria-label="供应商排序"
            >
              <ReOption label="默认排序" value="default" />
              <ReOption label="名称 A→Z" value="name-asc" />
              <ReOption label="启用占比高" value="enabled-desc" />
              <ReOption label="模型数多" value="models-desc" />
              <ReOption label="余额高" value="balance-desc" />
            </el-select>
          </div>

          <div v-if="providersError" class="mw-runtime-alert is-error" role="alert">
            <span class="mw-runtime-alert-text">
              {{ providersError }}<template v-if="providers.length">（显示上次列表）</template>
            </span>
            <button type="button" class="mw-runtime-retry" :disabled="providersLoading" @click="reload">重试</button>
          </div>
          <div v-else-if="providersLoading && !providers.length" class="mw-skeleton-rows" role="status" aria-label="读取供应商列表">
            <ReSkeleton :rows="5" animated />
          </div>

          <!-- 运行态：首次读取占位；刷新失败保留旧读数并提示重试 -->
          <div v-if="concurrencyError" class="mw-runtime-alert" role="status">
            <span class="mw-runtime-alert-text">
              {{ concurrencyError }}<template v-if="concurrencyStale">（显示上次读数）</template>
            </span>
            <button type="button" class="mw-runtime-retry" @click="refreshConcurrency">重试</button>
          </div>
          <div v-else-if="concurrencyLoading && !concurrencyHasData" class="mw-runtime-alert is-loading" role="status">
            读取并发状态…
          </div>
          <ul class="mw-list">
            <template v-for="group in visibleProviderGroups" :key="group.vendor">
            <!-- 多渠道厂商：先给一行厂商组头（可折叠），组内子菜单列各接入点；
                 单渠道供应商不生成组头，保持原样平铺，避免列表行数凭空翻倍 -->
            <li
              v-if="group.multi"
              class="mw-group-head"
              :class="{ open: isGroupOpen(group.vendor) }"
              tabindex="0"
              role="button"
              :aria-expanded="isGroupOpen(group.vendor)"
              :title="`展开/收起「${group.vendor}」的 ${group.providers.length} 个接入点`"
              @click="toggleGroup(group.vendor)"
              @keydown.enter.prevent="toggleGroup(group.vendor)"
            >
              <el-icon class="mw-group-caret" :size="14"><ExpandMoreOutlined /></el-icon>
              <span class="mw-group-name">{{ group.vendor }}</span>
              <span class="mw-group-count">{{ group.providers.length }}</span>
            </li>
            <template v-if="!group.multi || isGroupOpen(group.vendor)">
            <li
              v-for="(p, pi) in group.providers"
              :key="p.id"
              class="mw-item"
              :class="{ 'is-child': group.multi, active: p.id === currentProviderId, selected: isSelected(p) }"
              tabindex="0"
              role="button"
              :data-provider-id="p.id"
              @click="selectProvider(p)"
              @keydown.enter.prevent="selectProvider(p)"
              @keydown.down.prevent="focusProviderRow(group, pi, 1)"
              @keydown.up.prevent="focusProviderRow(group, pi, -1)"
            >
              <div class="mw-item-row">
                <!-- 供应商勾选框：平时隐形（保留占位，避免悬停时整行左右跳），
                     悬停或已选中时显形；勾中任何一个后页头那排批删操作自动出现。 -->
                <span v-if="canWrite" class="mw-item-check" @click.stop>
                  <el-checkbox
                    :model-value="isSelected(p)"
                    :title="isSelected(p) ? '取消选择' : '选择该供应商'"
                    @change="toggleSelectProvider(p)"
                  />
                </span>
                <ProviderLogo :logo="p.logo" :pid="getProviderIcon(p)" :name="p.name" size="md" />
                <div class="mw-item-text">
                  <span class="mw-item-name" :title="p.name">{{ p.name }}</span>
                  <!-- 一条模型都没有：提示独占一行，不跟计数挤在一起；
                       右侧空状态里还有「从上游获取」入口。 -->
                  <span v-if="(p.models?.length || 0) === 0" class="mw-item-hint">待获取</span>
                  <!-- 有模型：一行模型名摘要（超出省略，title 给全量）。
                       启用数量与进度不再挤在这里 —— 挪到卡片右侧的竖向汇总，
                       与「余额」共用同一块位置，一屏只读一处结论。 -->
                  <span
                    v-else
                    class="mw-item-models"
                    :title="modelNamesOf(p).join('、')"
                  >
                    {{ modelNamesOf(p).join(' · ') }}
                  </span>
                  <!--
                    能力构成：这个供应商到底能干什么，一眼可见（文/图/视/音 + 各自条数）。
                    渠道覆盖 chat + image 之后，用户不用点进去才知道有没有出图模型。
                  -->
                  <span v-if="capsOf(p).length" class="mw-item-caps">
                    <span
                      v-for="c in capsOf(p)"
                      :key="c.key"
                      class="mw-cap"
                      :class="'kind-' + c.key"
                      :title="`${c.label} ${c.n} 个`"
                    >
                      <el-icon :size="11"><component :is="c.icon" /></el-icon>
                      <span class="mw-cap-n">{{ c.n }}</span>
                    </span>
                  </span>
                  <!--
                    运行态：并发占用 / 生效上限 / 排队数。数据只在管理员可见，
                    计数是本进程口径；刷新失败时保留最后一次读数并显式标「过期」。
                  -->
                  <span
                    v-if="runtimeVisible(p)"
                    class="mw-item-runtime"
                    :class="{ 'is-busy': waitingOf(p.id), 'is-stale': concurrencyStale }"
                    :title="runtimeTitle(p.id)"
                  >{{ runtimeText(p.id) }}</span>
                </div>
                <!--
                  卡片右侧汇总：标签/数值两行 + 竖向细条，贴在状态点左边。
                  有余额报余额与剩余占比（主色条），没有余额报启用模型数
                  与启用占比（绿色条）；一屏只读一处结论，卡片高度也不再变。
                -->
                <span
                  class="mw-item-stat"
                  :class="{ 'is-credit': cardStat(p).credit }"
                  :title="cardStat(p).title"
                >
                  <span class="mw-item-stat-text">
                    <span class="mw-item-stat-k">{{ cardStat(p).label }}</span>
                    <span class="mw-item-stat-v">{{ cardStat(p).value }}</span>
                  </span>
                  <span class="mw-item-stat-gauge" aria-hidden="true">
                    <i :style="{ height: cardStat(p).percent + '%' }"></i>
                  </span>
                </span>
                <!-- 余额低量告警：后端按 extra.credit_warn_threshold 判定，触发时行内透出；
                     阈值与当前余额的精确值在悬浮提示里，明细看右侧余额面板 -->
                <span
                  v-if="creditOf(p).warn?.triggered"
                  class="mw-item-warn"
                  :title="creditWarnTitle(p)"
                >低于阈值</span>
                <span class="mw-item-tail">
                  <span class="mw-item-status" :class="enabledOf(p) > 0 ? 'on' : 'off'"></span>
                  <!-- 行级启停前置：只发 enabled，其余字段后端按 containsKey 保留；更新后回读列表确认 -->
                  <button
                    v-if="canWrite && p.id !== 'agent' && !isKeylessChannelProvider(p)"
                    class="mw-item-toggle"
                    type="button"
                    :disabled="togglingProviderId === p.id"
                    :title="p.enabled === false ? '启用供应商' : '停用供应商'"
                    :aria-label="`${p.enabled === false ? '启用' : '停用'}供应商：${p.name}`"
                    :aria-pressed="p.enabled !== false"
                    @click.stop="toggleProviderEnabled(p)"
                  >
                    <el-icon :size="15">
                      <component :is="p.enabled === false ? PlayCircleOutlined : PauseCircleOutlined" />
                    </el-icon>
                  </button>
                  <!-- 克隆：连同模型与连接复制一份，用于快速搭一个同款渠道调参数 -->
                  <button
                    v-if="canWrite && p.id !== 'agent'"
                    class="mw-item-clone"
                    type="button"
                    :title="t('settings.providerDetail.cloneProvider')"
                    :aria-label="`${t('settings.providerDetail.cloneProvider')}：${p.name}`"
                    @click.stop="handleCloneProvider(p)"
                  >
                    <el-icon :size="15"><ContentCopyOutlined /></el-icon>
                  </button>
                  <button
                    v-if="canWrite && p.id !== 'agent'"
                    class="mw-item-del"
                    type="button"
                    title="删除供应商"
                    :aria-label="`删除供应商：${p.name}`"
                    @click.stop="handleDeleteProvider(p)"
                  >
                    <el-icon :size="15"><DeleteOutlined /></el-icon>
                  </button>
                </span>
              </div>
            </li>
            </template>
            </template>
            <li v-if="providers.length === 0 && !providersError" class="mw-list-empty">
              暂无供应商，请从模板库添加
            </li>
            <li v-else-if="providers.length === 0 && providersError" class="mw-list-empty">
              供应商列表加载失败，请点上方「重试」
            </li>
            <li v-else-if="visibleProviders.length === 0" class="mw-list-empty">
              没有匹配「{{ providerSearch }}」的供应商
            </li>
          </ul>

          <button v-if="canWrite" class="mw-store" @click="openCatalog">
            <el-icon :size="17"><StorefrontOutlined /></el-icon>
            <span class="mw-store-label">模板库</span>
            <span class="mw-store-count">{{ availableTemplates.length }}</span>
          </button>
        </aside>

        <!-- 右侧：工作区 -->
        <main class="mw-main">
          <ModelsProviderDetail
            v-if="currentProviderId && currentProvider"
            :provider="currentProvider"
            :models="currentModels"
            :model-presets="modelPresets"
            :can-write="canWrite"
            :refresh-tick="creditRefreshTick"
            :concurrency="statusOf(currentProvider.id)"
            :concurrency-loading="concurrencyLoading"
            :concurrency-error="concurrencyError"
            :concurrency-stale="concurrencyStale"
            :concurrency-updated-at="concurrencyUpdatedAt"
            @refresh-concurrency="refreshConcurrency"
            @changed="reload"
            @edit-provider="handleEditProvider"
            @delete-provider="handleDeleteProvider(currentProvider)"
          />
          <div v-else class="mw-main-empty">
            <div class="mw-empty-icon">
              <el-icon :size="30"><CloudOutlined /></el-icon>
            </div>
            <!-- 空状态文案按权限分岔：非管理员没有「添加」这条路可走，
                 继续提示「从模板库一键添加」只会让人找不到入口 -->
            <template v-if="canWrite">
              <p class="mw-empty-title">选择或添加一个供应商开始</p>
              <p class="mw-empty-desc">在左侧选择供应商，或从模板库一键添加</p>
              <div class="flex gap-3 mt-5 justify-center">
                <ReButton type="primary" round @click="openCatalog">
                  <template #icon><StorefrontOutlined /></template>
                  打开模板库
                </ReButton>
                <ReButton round @click="handleCreate">
                  <template #icon><AddOutlined /></template>
                  自定义添加
                </ReButton>
                <ReButton round @click="openImport">
                  <template #icon><UploadOutlined /></template>
                  从配置导入
                </ReButton>
              </div>
            </template>
            <template v-else>
              <p class="mw-empty-title">暂无供应商</p>
              <p class="mw-empty-desc">供应商由管理员配置，配置好后会出现在这里</p>
            </template>
          </div>
        </main>

        <!-- 右侧：AIHOT 精选资讯（无资讯、或当前选中的不是真实外部厂商时整列不渲染）。
             资讯按当前选中供应商/模型过滤（标题+摘要关键词匹配），无命中显示空态；
             免费渠道/免登录渠道/路由组/本地推理不是真实厂商，不展示资讯；
             整列可折叠：收起后缩成一条竖列（标题竖排 + 展开按钮），
             给模型工作区腾出 300px；折叠态用 localStorage 记住。 -->
        <aside
          v-if="showAiNews"
          class="mw-news"
          :class="{ 'is-collapsed': newsEffectivelyCollapsed }"
          data-testid="ai-news-panel"
        >
          <div class="mw-news-head">
            <span class="mw-news-title">AI 资讯</span>
            <div class="mw-news-head-side">
              <span
                class="mw-news-src"
                title="已按当前模型过滤，只展示与其相关的资讯（来源：AIHOT）"
              >{{ currentProvider?.name || 'AIHOT' }}</span>
              <button
                type="button"
                class="mw-news-toggle"
                :class="{ 'is-open': !newsEffectivelyCollapsed }"
                :title="newsEffectivelyCollapsed ? '展开资讯' : '收起资讯'"
                :aria-expanded="!newsEffectivelyCollapsed"
                aria-controls="ai-news-list"
                @click="toggleNewsCollapsed()"
              >
                <el-icon :size="14"><ExpandMoreOutlined /></el-icon>
              </button>
            </div>
          </div>
          <ul id="ai-news-list" class="mw-news-list">
            <li v-for="item in relatedNews" :key="item.link" class="mw-news-item">
              <div class="mw-news-meta">
                <span v-if="item.category" class="mw-news-cat">{{ item.category }}</span>
                <span v-if="item.publishedAt" class="mw-news-date">{{ formatNewsTime(item.publishedAt) }}</span>
              </div>
              <a class="mw-news-link" :href="item.originUrl || item.link" target="_blank" rel="noopener" :title="item.title">{{ item.title }}</a>
              <p v-if="item.summary" class="mw-news-summary">{{ item.summary }}</p>
            </li>
            <li v-if="!relatedNews.length" class="mw-news-empty">
              暂无「{{ currentProvider?.name || '当前模型' }}」相关资讯
            </li>
          </ul>
          <!-- 收起态：整列缩成一条竖排标题条，点竖排标题或按钮都可重新展开 -->
          <button
            type="button"
            class="mw-news-collapsed"
            :title="`展开 AI 资讯（${relatedNews.length} 条）`"
            :aria-expanded="false"
            @click="toggleNewsCollapsed(false)"
          >
            <span class="mw-news-collapsed-title">AI 资讯</span>
            <span class="mw-news-collapsed-count">{{ relatedNews.length }}</span>
            <el-icon :size="14" class="mw-news-collapsed-open"><ExpandMoreOutlined /></el-icon>
          </button>
        </aside>
      </div>
    </div>

    <!-- 弹窗 -->
    <ProviderFormDialog ref="formRef" @saved="handleSaved" @back="openCatalog" @goToChannelManagement="handleGoToChannelManagement" />
    <TemplateCatalogDialog ref="catalogRef" :templates="availableTemplates" :added-ids="addedTemplateIds" @select="handleTemplateClick" />
    <ConfigImportDialog ref="importRef" @imported="handleSaved" />
    <!-- 能力评估：TOP 榜抽屉 + 单模型六维雷达弹窗 + 模型统计 -->
    <ModelCapabilityRankingDrawer ref="capabilityRef" @radar="openRadarFromRow" />
    <ModelRadarDialog ref="radarRef" />
    <ModelStatsDrawer ref="statsRef" />
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, computed, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { AddOutlined, CloudOutlined, StorefrontOutlined, DeleteOutlined, ContentCopyOutlined, SearchOutlined, ExpandMoreOutlined, UploadOutlined, PlayCircleOutlined, PauseCircleOutlined } from '@vicons/material'
import {
  TextT24Regular, Image24Regular, Video24Regular, Speaker224Regular,
} from '@vicons/fluent'
import PageHeader from '@/components/PageHeader.vue'
import CardAvatar from '@/components/ui/CardAvatar.vue'
import ModelsProviderDetail from './ModelsProviderDetail.vue'
import ModelsBatchActions from './ModelsBatchActions.vue'
import ProviderFormDialog from './ProviderFormDialog.vue'
import TemplateCatalogDialog from './TemplateCatalogDialog.vue'
import ConfigImportDialog from './ConfigImportDialog.vue'
import ModelRadarDialog from './ModelRadarDialog.vue'
import ModelCapabilityRankingDrawer from './ModelCapabilityRankingDrawer.vue'
import ModelStatsDrawer from './ModelStatsDrawer.vue'
import { DataAnalysis, TrendCharts } from '@element-plus/icons-vue'
import { apiService } from '../../services/ApiService'
import { aiNewsApi, modelApi } from '../../services/javaApi'
import { adminApi } from '@/framework/context'
import { message, isAdmin } from '@repo/core'
import { usePopup } from '../../composables/usePopup'
import { useProviderConcurrency } from '../../composables/useProviderConcurrency'
import ReSegmented from '@repo/ui/re-segmented'
import { ReOption } from '@repo/ui/re-kit'
import ReSkeleton from '@repo/ui/re-skeleton'
import { PROVIDER_TEMPLATES, sortTemplatesByHot, resolveVendorName, isKeylessChannelProvider } from './model.constants'
import ProviderLogo from './ProviderLogo.vue'
import { mapProvider, mapModel, inferModelType } from './model.utils'
import ReButton from '@repo/ui/re-button'

const { t } = useI18n()
const router = useRouter()
const { confirm } = usePopup()

/**
 * 是否作为「配置中心 → 模型管理」的内嵌块渲染。
 *
 * <p>true 时交出页头（外层 SystemSettings 已有 PageHeader 与标题），
 * 只保留「多选 / 删除供应商」这排操作，成为一个纯工作区。
 * 两个入口因此共用**同一份实现**：主页 /models 是 embedded=false 的整页，
 * 配置中心里是 embedded=true 的工作区，不各写一套。</p>
 */
withDefaults(defineProps<{ embedded?: boolean }>(), { embedded: false })

const providers = ref<any[]>([])
const models = ref<any[]>([])
const modelPresets = ref<any[]>([])
const currentProviderId = ref<string | null>(null)
const mobileProvidersOpen = ref(false)
watch(currentProviderId, () => { mobileProvidersOpen.value = false })
const formRef = ref<any>(null)
const catalogRef = ref<any>(null)
/** 能力 TOP 榜抽屉（固定六维综合分降序） */
const capabilityRef = ref<any>(null)
/** 单模型六维能力雷达弹窗 */
const radarRef = ref<any>(null)
/** 模型统计抽屉（智能/成本/价格/能力/性能/上下文/用量/版本对比） */
const statsRef = ref<any>(null)

/** 打开能力 TOP 榜（默认 20 条，上限 100） */
const openCapabilityRanking = () => capabilityRef.value?.open()
/** 打开模型统计（默认每图 20 条，上限 200） */
const openStats = () => statsRef.value?.open()
/** 榜单行点「雷达」：按该行模型打开能力雷达弹窗 */
const openRadarFromRow = (row: any) => radarRef.value?.open(row?.modelKey, row?.modelName)
const importRef = ref<any>(null)

/** 供应商批量删除（勾选供应商行后，页头那排批删操作自动出现） */
const selectedProviders = ref<any[]>([])
const batchDeleting = ref(false)

/**
 * 写操作是否可用（新增 / 编辑 / 删除供应商与模型、拉模型、同步价格）。
 *
 * <p>模型管理对所有登录用户开放（读供应商与模型目录），但写接口在服务端逐条
 * {@code @Permission("admin")}。此前这两种口径打架：普通用户能进页面，看到一排
 * 按钮，点了必然 403 —— 用户只会认为「功能坏了」，看不出是没有权限。</p>
 *
 * <p>所以在页面上按真实权限渲染：非管理员进入后是**只读**视图（看不见写按钮），
 * 不再提供「点了就报错」的入口。服务端的权限判断保持不变 —— 前端这一层只是
 * 提前把不可能成功的操作从界面上撤掉，不承担任何安全职责。</p>
 *
 * <p>用 ref 而不是常量：登录后角色是异步写入用户信息的（见 stores/auth.ts），
 * setup 时读一次可能还是空角色，管理员会看到只读视图；onMounted 再取一次。</p>
 */
const canWrite = ref(isAdmin())

// 供应商并发运行态（仅管理员可读；非管理员不轮询、不占位）
const {
  statusOf,
  loading: concurrencyLoading,
  error: concurrencyError,
  stale: concurrencyStale,
  updatedAt: concurrencyUpdatedAt,
  hasData: concurrencyHasData,
  refresh: refreshConcurrency,
} = useProviderConcurrency(() => canWrite.value)

/** 路由组本身不持有调用（成员各自计数），只在真实渠道行展示运行态 */
const runtimeVisible = (p: any) =>
  !!statusOf(p?.id)
  && !String(p?.rawPlatform || p?.provider || '').toLowerCase().includes('router-group')

/** 该供应商当前是否有调用在客户端边界排队 */
const waitingOf = (providerId: string) => (statusOf(providerId)?.waiting ?? 0) > 0

/** 左栏运行态文案：占用 / 生效上限 / 排队 */
const runtimeText = (providerId: string) => {
  const status = statusOf(providerId)
  if (!status) return ''
  const usage = status.unlimited ? `运行 ${status.active} · 不限` : `运行 ${status.active}/${status.limit}`
  return status.waiting > 0 ? `${usage} · 排队 ${status.waiting}` : usage
}

/** 运行态悬浮说明：口径 + 最近刷新时间 */
const runtimeTitle = (providerId: string) => {
  const status = statusOf(providerId)
  if (!status) return ''
  const lines = [
    `本进程正在执行 ${status.active} 个调用`,
    status.unlimited ? '当前未配置并发上限' : `当前生效上限 ${status.limit}`,
    status.waiting > 0 ? `${status.waiting} 个调用正在排队等待名额` : '当前没有调用排队',
    '计数覆盖本进程，不跨实例聚合',
  ]
  if (concurrencyStale.value) lines.push('刷新失败，显示的是上次成功读数')
  else if (concurrencyUpdatedAt.value) {
    lines.push(`更新于 ${new Date(concurrencyUpdatedAt.value).toLocaleTimeString()}`)
  }
  return lines.join('\n')
}

const isSelected = (p: any) => selectedProviders.value.some((x: any) => x.id === p.id)

const toggleSelectProvider = (p: any) => {
  const idx = selectedProviders.value.findIndex((x: any) => x.id === p.id)
  if (idx > -1) selectedProviders.value.splice(idx, 1)
  else selectedProviders.value.push(p)
}

const clearProviderSelection = () => {
  selectedProviders.value = []
}

// 删除供应商（后端级联删除模型与连接）
// ONNX 供应商由用户自己添加（platform=onnx），因此和其它供应商一样可删；
// 只有内置的 Agent 供应商不能删。
const handleDeleteProvider = async (p: any) => {
  if (!p || p.id === 'agent') return
  const modelCount = Array.isArray(p.models) ? p.models.length : 0
  const ok = await confirm(
    '删除供应商',
    `确定删除供应商「${p.name}」吗？其下 ${modelCount} 个模型及连接配置将一并删除，删除后不可恢复。`,
    { type: 'error', confirmText: '删除' },
  )
  if (!ok) return
  try {
    await apiService.deleteProvider(p.id)
    message.success(`供应商「${p.name}」已删除`)
    if (currentProviderId.value === p.id) currentProviderId.value = null
    await reload()
  } catch (e: any) {
    console.error('删除供应商失败:', e)
    message.error(e?.message || '请稍后重试')
  }
}

// 克隆供应商：后端连同模型与连接一起复制，成功后切到新渠道行。
// 与删除相同：内置 Agent 供应商不可克隆。
const handleCloneProvider = async (p: any) => {
  if (!p || p.id === 'agent') return
  const ok = await confirm(
    t('settings.providerDetail.cloneProvider'),
    t('settings.providerDetail.cloneConfirm', { name: p.name }),
    { type: 'info', confirmText: t('settings.providerDetail.cloneProvider') },
  )
  if (!ok) return
  try {
    const res: any = await modelApi.cloneProvider(p.id)
    // javaApi 的 apiHttp 不拆信封：ApiResult{success,data,...}，失败走 success=false
    const body = res?.data ?? res
    if (body?.success === false) throw new Error(body?.error || body?.msg || '克隆失败')
    const data = body?.data ?? body
    const newId = data?.provider_id ?? data?.providerId
    if (!newId) throw new Error(data?.error || data?.msg || '克隆失败')
    message.success(t('settings.providerDetail.cloneSuccess', { name: data?.name || p.name }))
    currentProviderId.value = String(newId)
    await reload()
  } catch (e: any) {
    console.error('克隆供应商失败:', e)
    message.error(e?.message || '克隆失败，请稍后重试')
  }
}

// 批量删除供应商（级联删除其模型与连接，后端整批拦截）
const batchDeleteProviders = async () => {
  const ids = selectedProviders.value.map((p: any) => p.id).filter((s: any) => s)
  if (!ids.length) return
  const ok = await confirm(
    '批量删除供应商',
    `确定删除所选 ${ids.length} 个供应商吗？它们每个下的模型与连接配置将一并删除，删除后不可恢复。`,
    { type: 'error', confirmText: '删除' },
  )
  if (!ok) return
  batchDeleting.value = true
  try {
    const res: any = await apiService.batchDeleteProviders(ids)
    const deleted = res?.deletedCount ?? res?.data?.deletedCount ?? ids.length
    if (deleted > 0) message.success(`已删除 ${deleted} 个供应商`)
    else message.error(res?.data?.msg || '删除失败')
    await reload()
    clearProviderSelection()
  } catch (e: any) {
    console.error('批量删除供应商失败:', e)
    message.error(e?.message || '删除失败')
  } finally {
    batchDeleting.value = false
  }
}

const getProviderIcon = (item: any) => item.provider || item.id

/** 行级启停防重复：同一供应商切换中禁用按钮 */
const togglingProviderId = ref<string | null>(null)

/**
 * 行级启停：只发送 enabled（后端按 containsKey 增量更新，不冲其它字段），
 * 成功后回读整表确认落库，未变则回滚文案——不说「已切换」假话。
 */
const toggleProviderEnabled = async (p: any) => {
  const id = String(p?.id || '')
  if (!id || togglingProviderId.value === id || !canWrite.value) return
  const next = p.enabled === false
  togglingProviderId.value = id
  try {
    const body: any = await apiService.updateProvider(id, { enabled: next })
    const row = body?.data ?? body
    if (row && typeof row === 'object' && 'enabled' in row && Boolean(row.enabled) !== next) {
      message.error(`「${p.name}」${next ? '启用' : '停用'}未生效，请重试`)
      return
    }
    message.success(next ? `已启用「${p.name}」` : `已停用「${p.name}」`)
    await reload()
  } catch (e: any) {
    message.error(e?.message || '供应商启停失败')
  } finally {
    togglingProviderId.value = null
  }
}

/**
 * 左栏键盘漫游（↑/↓）：在当前厂商组内上下移动焦点；到组界跨到相邻组首/末行。
 * 折叠组的行不在 DOM 里，跨组时取下一个可见同厂商行——用 data-provider-id 定位更稳。
 */
const focusProviderRow = (group: ProviderGroup, index: number, delta: 1 | -1) => {
  const list = visibleProviderGroups.value.flatMap((g) => g.providers)
  const cur = group.providers[index]
  const at = cur ? list.findIndex((p: any) => p.id === cur.id) : -1
  if (at < 0) return
  const target = list[at + delta]
  if (!target) return
  const el = document.querySelector(`[data-provider-id="${CSS.escape(String(target.id))}"]`) as HTMLElement | null
  el?.focus()
}

const enabledOf = (p: any) =>
  (Array.isArray(p.models) ? p.models : []).filter((m: any) => m.enabled !== false).length

/**
 * 供应商的模型名清单（左栏摘要用）。
 *
 * <p>只做展示：一行放不下由 CSS 省略，完整清单在 title 里；
 * 因此这里返回全量，不做截断。</p>
 *
 * @param p 供应商对象
 * @returns 模型名数组；无模型返回空数组
 */
const modelNamesOf = (p: any): string[] =>
  (Array.isArray(p?.models) ? p.models : [])
    .map((m: any) => String(m?.modelName || m?.model || '').trim())
    .filter(Boolean)

/**
 * 启用占比（0-100）：左栏进度条的长度。
 *
 * <p>分母是该供应商的全部模型（含停用），分子是已启用数——
 * 「开启了总量的多少」是用户在这里唯一想知道的结论。</p>
 *
 * @param p 供应商对象
 * @returns 百分比整数；无模型时为 0
 */
const enablePercentOf = (p: any): number => {
  const total = Array.isArray(p?.models) ? p.models.length : 0
  return total > 0 ? Math.round((enabledOf(p) / total) * 100) : 0
}

/** 左栏供应商筛选：全部 / 可用的 / 有模型 / 停用（只做本地过滤，不再请求目录） */
type ProviderStatusFilter = 'all' | 'ready' | 'hasModels' | 'disabled'
const PROVIDER_STATUS_FILTER_KEY = 'ai.models.providerStatusFilter'
const PROVIDER_STATUS_FILTERS: ProviderStatusFilter[] = ['all', 'ready', 'hasModels', 'disabled']
const readProviderStatusFilter = (): ProviderStatusFilter => {
  try {
    const v = localStorage.getItem(PROVIDER_STATUS_FILTER_KEY)
    if (v && (PROVIDER_STATUS_FILTERS as string[]).includes(v)) return v as ProviderStatusFilter
  } catch { /* 脏数据回默认 */ }
  return 'all'
}
const providerStatusFilter = ref<ProviderStatusFilter>(readProviderStatusFilter())
const providerStatusOptions = [
  { label: '全部', value: 'all' },
  { label: '可用的', value: 'ready' },
  { label: '有模型', value: 'hasModels' },
  { label: '停用', value: 'disabled' },
]
watch(providerStatusFilter, (v) => {
  try { localStorage.setItem(PROVIDER_STATUS_FILTER_KEY, v) } catch { /* 记不住偏好不提示 */ }
})

/** 左栏排序：默认（后端序）/ 名称 / 启用占比 / 模型数 / 余额；余额取已查读数，查不到排最后 */
type ProviderSortMode = 'default' | 'name-asc' | 'enabled-desc' | 'models-desc' | 'balance-desc'
const PROVIDER_SORT_KEY = 'ai.models.providerSort'
const PROVIDER_SORT_VALUES: ProviderSortMode[] = ['default', 'name-asc', 'enabled-desc', 'models-desc', 'balance-desc']
const readProviderSortMode = (): ProviderSortMode => {
  try {
    const v = localStorage.getItem(PROVIDER_SORT_KEY)
    if (v && (PROVIDER_SORT_VALUES as string[]).includes(v)) return v as ProviderSortMode
  } catch { /* 脏数据回默认 */ }
  return 'default'
}
const providerSortMode = ref<ProviderSortMode>(readProviderSortMode())
watch(providerSortMode, (v) => {
  try { localStorage.setItem(PROVIDER_SORT_KEY, v) } catch { /* 记不住偏好不提示 */ }
})

/** 左栏供应商搜索词（匹配名称 / 标识 / 平台） */
const providerSearch = ref('')

/**
 * 当前搜索命中的供应商。
 *
 * <p>没有搜索词时原样返回，保持后端给的顺序；搜索只做本地过滤，
 * 不重新请求 `/api/providers`（供应商数量是一屏级别，本地过滤足够）。</p>
 */
const providerBalanceOf = (p: any): number | null => {
  const key = String(p?.providerId || p?.id || '')
  const row = key ? creditMap.value[key] : null
  return row ? numOrNull(row.remain) : null
}

const visibleProviders = computed(() => {
  const keyword = providerSearch.value.trim().toLowerCase()
  let list = providers.value
  // 状态筛选：可用的 = 已开启且至少有 1 个启用模型；有模型 = 模型数 > 0；停用 = 渠道未启用
  const f = providerStatusFilter.value
  if (f === 'ready') list = list.filter((p: any) => p.enabled !== false && enabledOf(p) > 0)
  else if (f === 'hasModels') list = list.filter((p: any) => (Array.isArray(p.models) ? p.models.length : 0) > 0)
  else if (f === 'disabled') list = list.filter((p: any) => p.enabled === false)
  if (keyword) {
    list = list.filter((p: any) => [p.name, p.id, p.provider, p.rawPlatform]
      .some((field) => String(field ?? '').toLowerCase().includes(keyword)))
  }
  const mode = providerSortMode.value
  if (mode === 'default') return list
  const sorted = [...list]
  if (mode === 'name-asc') sorted.sort((a: any, b: any) => String(a.name || '').localeCompare(String(b.name || ''), 'zh-Hans-CN'))
  else if (mode === 'enabled-desc') sorted.sort((a: any, b: any) => enablePercentOf(b) - enablePercentOf(a))
  else if (mode === 'models-desc') sorted.sort((a: any, b: any) => ((b.models?.length || 0) - (a.models?.length || 0)))
  else if (mode === 'balance-desc') {
    sorted.sort((a: any, b: any) => {
      const va = providerBalanceOf(a)
      const vb = providerBalanceOf(b)
      if (va == null && vb == null) return 0
      if (va == null) return 1
      if (vb == null) return -1
      return vb - va
    })
  }
  return sorted
})

/**
 * 左栏厂商分组：同一厂商的多个接入点/套餐合并为一个可折叠条目。
 *
 * <p>只对「多渠道」厂商生成组头（单渠道供应商保持原样平铺，避免列表凭空多一倍行数）；
 * 分组只是展示组织 —— 勾选、删除、选中仍按供应商行逐条操作，不改任何数据口径。
 * 组的顺序沿用供应商列表的原有顺序（后端返回序 + 热门序），不做二次重排。</p>
 */
interface ProviderGroup {
  vendor: string
  providers: any[]
  multi: boolean
}

/** 收起的厂商组（整组折叠，只藏组内接入点，组头仍在） */
const collapsedVendors = ref<Set<string>>(new Set())

const visibleProviderGroups = computed<ProviderGroup[]>(() => {
  const groups: ProviderGroup[] = []
  const index = new Map<string, ProviderGroup>()
  for (const p of visibleProviders.value) {
    const vendor = resolveVendorName(p)
    let group = index.get(vendor)
    if (!group) {
      group = { vendor, providers: [], multi: false }
      index.set(vendor, group)
      groups.push(group)
    }
    group.providers.push(p)
  }
  for (const group of groups) group.multi = group.providers.length > 1
  return groups
})

const isGroupOpen = (vendor: string) => !collapsedVendors.value.has(vendor)

const toggleGroup = (vendor: string) => {
  const next = new Set(collapsedVendors.value)
  if (next.has(vendor)) next.delete(vendor)
  else next.add(vendor)
  collapsedVendors.value = next
}

// 搜索时自动展开全部厂商组：过滤后的结果本来就少，再折叠会让人以为丢了内容
watch(providerSearch, (keyword) => {
  if (keyword.trim()) collapsedVendors.value = new Set()
})

/** 能力徽标定义：顺序即展示顺序（文本 → 图片 → 视频 → 音频） */
const CAP_DEFS = [
  { key: 'text', label: '文本', icon: TextT24Regular },
  { key: 'image', label: '图片', icon: Image24Regular },
  { key: 'video', label: '视频', icon: Video24Regular },
  { key: 'audio', label: '音频', icon: Speaker224Regular },
]
/** 归到「音频」的模型类型（前端类型表里语音识别/合成是分开的） */
const AUDIO_TYPES = new Set(['audio', 'speech', 'tts', 'asr', 'voice', 'music'])
/** 不参与能力统计的类型：向量检索类模型对「这个渠道能干什么」没有解释力 */
const NON_CAP_TYPES = new Set(['embedding', 'rerank', 'vector'])

/**
 * 把模型类型折叠成四类能力之一。
 *
 * @param modelType 规范模型类型
 * @returns 能力 key；不参与统计时返回空串
 */
const capKeyOf = (modelType: string): string => {
  const type = String(modelType || '').toLowerCase()
  if (!type) return 'text'
  if (NON_CAP_TYPES.has(type)) return ''
  if (AUDIO_TYPES.has(type)) return 'audio'
  if (type === 'video') return 'video'
  if (type === 'image' || type === 'image_cv' || type === 'ocr' || type === 'detection' || type === 'face' || type === 'layout') {
    return 'image'
  }
  return 'text'
}

/**
 * 供应商的能力构成（每类模型各有多少条）。
 *
 * <p>渠道管理把 chat 与 image 模型放在同一个供应商下，只看「N 模型」无法回答
 * 「这个渠道能不能出图」；这里按模型类型折叠成文/图/视/音四类计数，
 * 左栏一行就能看出供应商覆盖了几种能力。</p>
 *
 * @param p 供应商对象
 * @returns 有模型的能力项（含条数），按固定顺序排列
 */
/**
 * 模型行声明的任务类型（顶层 tasks 或渠道落库的 metrics.tasks）。
 *
 * @param m 模型行
 * @returns 小写任务类型列表
 */
const tasksOf = (m: any): string[] => {
  const out: string[] = []
  for (const source of [m?.tasks, m?.metrics?.tasks]) {
    if (!Array.isArray(source)) continue
    for (const t of source) {
      const key = String(t ?? '').trim().toLowerCase()
      if (key && !out.includes(key)) out.push(key)
    }
  }
  return out
}

const capsOf = (p: any) => {
  const counts = new Map<string, number>()
  for (const m of (Array.isArray(p?.models) ? p.models : [])) {
    // 3D 模型（model_3d）在四类能力里没有位置，类型表也认不出它；
    // 硬算会把 Forge 这类图生 3D 渠道标成「文本」渠道，宁可不计入。
    if (tasksOf(m).includes('model_3d')) continue
    const key = capKeyOf(inferModelType(m))
    if (!key) continue
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  return CAP_DEFS
    .filter((def) => counts.get(def.key))
    .map((def) => ({ ...def, n: counts.get(def.key) ?? 0 }))
}

/** 供应商列表加载状态：失败时保留旧列表并明确提示，避免把接口失败误读成真空库 */
const providersLoading = ref(false)
const providersError = ref('')

const providerLoadErrorText = (e: any): string => {
  const status = Number(e?.response?.status || e?.status || 0)
  if (status === 401 || status === 403) return '无权读取供应商列表（登录可能已过期）'
  if (/timeout|网络|Network/i.test(String(e?.message || ''))) return '供应商列表加载失败，请检查后端后重试'
  return String(e?.message || '供应商列表加载失败').slice(0, 80)
}

// 加载供应商与模型
const reload = async () => {
  providersLoading.value = true
  try {
    // 与 model.api.ts fetchModels 同口径：显式 enabled_only=0 取全量，
    // 模型管理页要看到停用行才能重新开启（接口缺省只返回已开启的模型）
    const body = await adminApi.get('/api/providers?enabled_only=0')
    const rawList = Array.isArray(body) ? body : body?.data || []
    const list = rawList.map(mapProvider)
    providers.value = list
    providersError.value = ''

    const allModels: any[] = []
    list.forEach((p: any) => {
      if (Array.isArray(p.models)) {
        p.models.forEach((m: any) => allModels.push(mapModel(m, p.id)))
      }
    })
    models.value = allModels

    // 自动选中第一个 / 保持当前选中
    if (!currentProviderId.value && list.length > 0) {
      currentProviderId.value = list[0].id
    } else if (currentProviderId.value && !list.some((p: any) => p.id === currentProviderId.value)) {
      currentProviderId.value = list.length > 0 ? list[0].id : null
    }
  } catch (e) {
    console.warn('加载供应商列表失败:', e)
    providersError.value = providerLoadErrorText(e)
  } finally {
    providersLoading.value = false
  }
}

const currentProvider = computed(
  () => providers.value.find((p) => p.id === currentProviderId.value) || null,
)

const currentModels = computed(() =>
  models.value.filter((m) => m.providerId === currentProviderId.value),
)

/**
 * 卡片底部汇总是否该查余额：与详情页余额条同一判定。
 *
 * <p>本地推理（ONNX / ollama / web 浏览器推理）、路由组没有可查的上游余额；非管理员调
 * /credit 会 403。其余只要配了上游地址（或显式 credit_url）才查。</p>
 *
 * @param p 供应商对象
 * @returns 需要查余额时为 true
 */
const creditQueryable = (p: any): boolean => {
  if (!p || !canWrite.value) return false
  const plat = String(p.rawPlatform || '').toLowerCase()
  if (plat === 'router-group' || plat === 'onnx' || plat === 'ollama' || plat === 'agent' || plat === 'web') return false
  return !!(String(p.apiUrl || '').trim() || String(p.extra?.credit_url || '').trim())
}

/** 一个供应商的原始余额读数（remain=null 表示没有可展示的余额） */
type CreditReading = {
  remain: number | null
  total: number | null
  currency: string
  /** 余额低量告警判定（后端按 extra.credit_warn_threshold 在实时回源路径返回） */
  warn?: { threshold?: number | string; remain?: number | string; triggered?: boolean } | null
}

/** 币种码 -> 符号；未收录的币种原样带码显示，不猜符号 */
const CURRENCY_SYMBOLS: Record<string, string> = {
  CNY: '¥', RMB: '¥', USD: '$', EUR: '€', GBP: '£', JPY: '¥', HKD: 'HK$',
}

/** 空值安全的数字转换：'12.3' / 12.3 都收，'' / null / 非数字返回 null */
const numOrNull = (v: any): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/** 余额读数按供应商 id 存放：每张卡片各报各的，不共用「当前选中」那一份 */
const creditMap = ref<Record<string, CreditReading>>({})

/**
 * 把余额读数转成展示文案 / 剩余占比 / 悬浮说明。
 *
 * <p>后端 total 可能是空（上游只给余额不给额度），此时只报金额、不画占比条，
 * 避免用「余额 / 0」算出假的 100%。金额格式与详情页余额条一致。</p>
 */
function toCreditView(st: CreditReading) {
  if (st.remain === null) {
    return {
      remain: null as number | null,
      text: '',
      short: '',
      percent: null as number | null,
      title: '',
      warn: null as CreditReading['warn'],
    }
  }
  const code = String(st.currency || '').toUpperCase()
  const symbol = CURRENCY_SYMBOLS[code]
  const abs = Math.abs(st.remain)
  const amount = abs >= 1000
    ? Math.round(abs).toLocaleString('zh-CN')
    : (Math.round(abs * 100) / 100).toFixed(2)
  // 已知币种写成 -¥0.10；上游自定义单位（如「墨点」）写成 56,259 墨点，
  // 不硬造符号，也不把单位塞到数字前面；负数把负号提到最前。
  const body = symbol ? `${symbol}${amount}` : code ? `${amount} ${code}` : amount
  const text = `${st.remain < 0 ? '-' : ''}${body}`
  // 卡片左侧那个窄列放不下 4 位以上金额：大额压成「5.6万 / 1亿」。
  // 单位不能丢 —— 已知币种仍用符号前缀（$1亿），上游自定义单位跟在
  // 数字后面（5.6万墨点）；精确金额与占比留在悬浮提示里。
  const compact = compactAmount(abs)
  const shortBody = symbol
    ? `${symbol}${compact}`
    : !code
      ? compact
      : /^[\u4e00-\u9fa5]+$/.test(code)
        ? `${compact}${code}`
        : `${compact} ${code}`
  const short = `${st.remain < 0 ? '-' : ''}${shortBody}`
  const percent = st.total && st.total > 0
    ? Math.max(0, Math.min(100, Math.round((st.remain / st.total) * 100)))
    : null
  return {
    remain: st.remain,
    text,
    short,
    percent,
    warn: st.warn ?? null,
    title: percent === null
      ? `剩余余额 ${text}（上游未给额度，无法算占比）`
      : `剩余 ${text}，占总额度 ${percent}%`,
  }
}

/**
 * 万 / 亿 级金额压缩成短标签。
 *
 * @param abs 金额绝对值
 * @returns 如 5.6万、1亿、100万、999、12.34
 */
function compactAmount(abs: number): string {
  /** 最多一位小数，整数不带 .0 */
  const trim1 = (n: number): string => {
    const s = n.toFixed(1)
    return s.endsWith('.0') ? s.slice(0, -2) : s
  }
  if (abs >= 1e8) return `${trim1(abs / 1e8)}亿`
  if (abs >= 1e4) {
    // 9999.6万 这种会被四舍五入成 1 万万的写法，直接进位到「亿」
    if (abs >= 9999.5e4) return `${trim1(abs / 1e8)}亿`
    return `${trim1(abs / 1e4)}万`
  }
  if (abs >= 100) return Math.round(abs).toLocaleString('zh-CN')
  return (Math.round(abs * 100) / 100).toFixed(2)
}

/** 没有读数时的统一空值（同一引用，避免每张卡片各建一个） */
const NO_CREDIT = Object.freeze(toCreditView({ remain: null, total: null, currency: '' }))

/** 渲染用的余额视图表：卡片按 id 取，不在模板里反复格式化数字 */
const creditViews = computed(() => {
  const out: Record<string, ReturnType<typeof toCreditView>> = {}
  for (const [key, st] of Object.entries(creditMap.value)) out[key] = toCreditView(st)
  return out
})

/**
 * 取某个供应商的余额视图。
 *
 * @param p 供应商对象
 * @returns 余额视图；没有读数时为 {@link NO_CREDIT}
 */
const creditOf = (p: any) => creditViews.value[String(p?.providerId || p?.id || '')] || NO_CREDIT

/**
 * 行内「低于阈值」徽标的悬浮说明：给全量数字，避免窄列省略号误读。
 *
 * @param p 供应商对象
 * @returns 告警说明文案
 */
const creditWarnTitle = (p: any): string => {
  const warn: any = creditOf(p).warn || {}
  return `当前余额 ${warn.remain ?? '—'} 已低于告警阈值 ${warn.threshold ?? '—'}，请及时充值或调整阈值`
}

/**
 * 卡片左侧汇总的读数：查到余额报余额，没有余额报启用模型数。
 *
 * @param p 供应商对象
 * @returns 标签 / 数值 / 竖向条高度（0~100）/ 悬浮说明
 */
/** 已请求过余额但没有可展示读数的供应商：区分「待查/失败」与「本就不支持余额」 */
const creditMissed = ref<Record<string, boolean>>({})

const cardStat = (p: any) => {
  const c = creditOf(p)
  if (c.remain !== null) {
    return {
      credit: true,
      label: '余额',
      value: c.short,
      percent: c.percent ?? 0,
      title: c.title,
    }
  }
  const total = p?.models?.length || 0
  const key = String(p?.providerId || p?.id || '')
  if (key && creditQueryable(p) && creditMissed.value[key]) {
    return {
      credit: false,
      label: '余额待查',
      value: '—',
      percent: 0,
      title: '该供应商可查余额，但本次未读到读数（上游未返回或查询失败），不把启用数冒充余额',
    }
  }
  return {
    credit: false,
    label: '启用',
    value: `${enabledOf(p)}/${total}`,
    percent: enablePercentOf(p),
    title: `已启用 ${enabledOf(p)} / ${total}`,
  }
}

/** 已排队 / 正在查的供应商 id：重复 reload 不重复出网 */
const creditPending = new Set<string>()
const creditQueue: any[] = []
let creditActive = 0
/** 并发上限：/credit 会真出网探测上游计费页（后端 5 分钟内命中缓存），一次最多 3 个 */
const CREDIT_CONCURRENCY = 3

/**
 * 查一个供应商的余额并写入读数表。
 *
 * <p>查不到（ok=false / 上游 302 / 没有余额字段）就不写 —— 卡片继续显示
 * 启用模型汇总，绝不把占位 0 当成「余额 0.00」。</p>
 *
 * @param p 供应商对象
 */
async function loadCredit(p: any) {
  const key = String(p?.providerId || p?.id || '')
  if (!key || !creditQueryable(p)) return
  try {
    const res: any = await adminApi.get(`/api/providers/${encodeURIComponent(key)}/credit`)
    const data = res?.data ?? res
    // 后端 ok=false 表示这次没查成（上游 302 / 计费页解析失败 / 超时），
    // total 里那对 0 只是占位，不能当「余额 0.00」展示。
    const queried = data?.ok !== false
    let remain = queried ? numOrNull(data?.total?.remain) : null
    let total = queried ? numOrNull(data?.total?.total) : null
    let currency = String(data?.currency || '')
    if (remain === null && Array.isArray(data?.keys)) {
      // 单个 Key 的读数（多 Key 渠道汇总）：只合计查成功且有余额的行
      const okRows = data.keys.filter((k: any) => k && k.ok === true && numOrNull(k?.remain) !== null)
      if (okRows.length) {
        remain = okRows.reduce((sum: number, k: any) => sum + (numOrNull(k.remain) as number), 0)
        currency = currency || String(okRows[0]?.currency || '')
        if (total === null) total = numOrNull(okRows[0]?.total)
      }
    }
    if (remain === null) {
      creditMissed.value = { ...creditMissed.value, [key]: true }
      return
    }
    creditMap.value = { ...creditMap.value, [key]: { remain, total, currency, warn: data?.warn ?? null } }
    if (creditMissed.value[key]) {
      const next = { ...creditMissed.value }
      delete next[key]
      creditMissed.value = next
    }
  } catch {
    // 单张卡片查不到余额不是页面错误：标为待查并保留启用汇总，不显示假余额
    creditMissed.value = { ...creditMissed.value, [key]: true }
  }
}

/** 排队 + 限流：避免一屏十几张卡片同时向上游发起计费查询 */
function queueCredit(p: any) {
  const key = String(p?.providerId || p?.id || '')
  if (!key || creditMap.value[key] || creditPending.has(key)) return
  creditPending.add(key)
  creditQueue.push(p)
  pumpCreditQueue()
}

/** 维持最多 {@link CREDIT_CONCURRENCY} 个余额请求在飞 */
function pumpCreditQueue() {
  while (creditActive < CREDIT_CONCURRENCY && creditQueue.length > 0) {
    const p = creditQueue.shift()
    creditActive += 1
    void loadCredit(p).finally(() => {
      creditActive -= 1
      creditPending.delete(String(p?.providerId || p?.id || ''))
      pumpCreditQueue()
    })
  }
}

// 供应商列表就绪 / 刷新后，给每张卡片补一次余额读数（后端 5 分钟内命中缓存）
watch(() => providers.value, (list) => {
  for (const p of list) if (creditQueryable(p)) queueCredit(p)
}, { immediate: true })

// 已添加平台清单（与 availableTemplates 过滤同源）：模板库据此把已添加卡片显式标灰，
// 不再静默消失，用户能分清「模板库未收录」与「已经建过」。
const addedTemplateIds = computed(() => providers.value.map((p: any) => String(p.provider || '')).filter(Boolean))

// 可添加模板：过滤已添加类型，热门供应商置顶（顺序见 HOT_PROVIDER_IDS）。
// 路由组例外：同一平台允许建多个不同策略的组（后端对 router-group 不做平台+名称判重），
// 因此不按品牌去重，始终保留，用户可创建「主力组 / 备用组」等多个路由组。
const availableTemplates = computed(() => {
  const added = new Set(providers.value.map((p) => p.provider))
  return sortTemplatesByHot(PROVIDER_TEMPLATES.filter((tpl) => tpl.id === 'router-group' || !added.has(tpl.id)))
})

const selectProvider = (p: any) => {
  mobileProvidersOpen.value = false
  currentProviderId.value = p.id
}
const handleCreate = () => formRef.value.openCreate()
const openCatalog = () => catalogRef.value.open()
const openImport = () => importRef.value.open()

const handleEditProvider = (opts?: { focusSection?: 'balance' }) => {
  if (currentProvider.value) formRef.value.openEdit(currentProvider.value, opts)
}

const handleTemplateClick = (template: any) => formRef.value.openFromTemplate(template)

// 供应商保存成功后递增，驱动余额面板强制重拉（改了密钥/口径/告警阈值后立即生效）
const creditRefreshTick = ref(0)

const handleSaved = async () => {
  await reload()
  creditRefreshTick.value++
  // 渠道配置可能改了并发上限：立即重取运行态，不等下一个轮询周期
  void refreshConcurrency()
}

// 账号渠道 provider 表单内「前往渠道管理页绑定账号」的跳转入口
const handleGoToChannelManagement = () => {
  router.push({ name: 'SystemSettings', params: { tab: 'channels' } })
}

// ==================== AIHOT 资讯面板 ====================
// 右侧资讯列数据源：后端 sys_ai_news（AIHOT RSS 同步）；
// 无数据时 aiNews 为空数组，整个面板 v-if 不渲染，不占布局。
interface AiNewsItem {
  id: number
  title: string
  link: string
  originUrl?: string | null
  summary?: string | null
  category?: string | null
  publishedAt?: number | null
}
const aiNews = ref<AiNewsItem[]>([])

/**
 * 资讯列折叠态：收起后整列缩成一条竖排标题条，给模型工作区腾出 300px。
 * 折叠偏好用 localStorage 记住，刷新 / 换页后保持，不随每次进入页面回弹。
 */
const NEWS_COLLAPSE_KEY = 'ai.news.collapsed'
/** 手动折叠意图：'1' 收起 / '0' 展开 / 未设置为自动（无命中时收起）。自动态不写存储，
 *  这样手动展开一次后不会被自动收起顶回去，切换供应商再按新命中情况重新判定。 */
const newsCollapsedPref = ref<string>(localStorage.getItem(NEWS_COLLAPSE_KEY) || '')

const toggleNewsCollapsed = (target?: boolean) => {
  const next = target !== undefined ? target : !newsEffectivelyCollapsed.value
  newsCollapsedPref.value = next ? '1' : '0'
  localStorage.setItem(NEWS_COLLAPSE_KEY, newsCollapsedPref.value)
}

/**
 * 当前供应商是否为「有资讯可看」的真实外部厂商。
 * 免费渠道（free-channel/free）、免登录渠道（duckduckgo 等）、路由组、
 * 本地推理（ONNX / ollama / web 浏览器推理 / agent）都不是真实上游厂商，
 * AI 资讯不跟随它们展示（2026-11-23 用户反馈）。口径与 ModelFetchDialog 的
 * freeChannelProvider / keylessProvider、creditQueryable 的本地平台集合一致。
 */
const providerHasNews = (p: any): boolean => {
  if (!p) return false
  const raw = String(p.rawPlatform || '').toLowerCase()
  if (['free-channel', 'free', 'router-group', 'onnx', 'ollama', 'web', 'agent'].includes(raw)) return false
  return !isKeylessChannelProvider(p)
}

/** 资讯列显隐：有资讯，且未选中供应商（全局资讯）或选中的是真实外部厂商 */
const showAiNews = computed(
  () => aiNews.value.length > 0 && (!currentProvider.value || providerHasNews(currentProvider.value)),
)

/**
 * 资讯按当前模型过滤的关键词：当前供应商名 + 其全部模型名。
 * AIHOT 是行业级 RSS 流，与渠道没有结构化关联，只能按关键词匹配标题/摘要；
 * 纯拉丁词至少 3 位（避免 ai/4o 之类泛匹配），中文词 2 位即可。
 */
const newsKeywords = computed<string[]>(() => {
  const p: any = currentProvider.value
  if (!p) return []
  const keys = new Set<string>()
  const push = (v: unknown) => {
    const full = String(v ?? '').trim().toLowerCase()
    if (!full) return
    const min = /^[\x20-\x7e]+$/.test(full) ? 3 : 2
    if (full.length >= min) keys.add(full)
    // 渠道名常带前后缀（如「OpenAI（官方）」「我的OpenAI渠道」），
    // 拆出其中的拉丁词根（openai / gpt / claude…）单独成词，提高命中率
    for (const w of full.match(/[a-z0-9]+/g) || []) {
      if (w.length >= 3) keys.add(w)
    }
  }
  push(p.name)
  ;(p.models || []).forEach((m: any) => {
    push(m?.modelName)
    push(m?.model)
  })
  return Array.from(keys)
})

/** 与当前模型相关的资讯：标题+摘要含任一关键词（忽略大小写）；未选中供应商时回退全量 */
const relatedNews = computed<AiNewsItem[]>(() => {
  const keys = newsKeywords.value
  if (!keys.length) return aiNews.value
  return aiNews.value.filter((n) => {
    const hay = `${n.title || ''} ${n.summary || ''}`.toLowerCase()
    return keys.some((k) => hay.includes(k))
  })
})

/**
 * 资讯列实际折叠态：手动意图优先（'1' 收起 / '0' 展开）；
 * 未设手动意图时，当前供应商无匹配资讯自动收起为竖条，不占整列 300px，
 * 未选中供应商的全局资讯不自动收起。展开竖条会写入手动展开意图，不会被自动收起顶回。
 */
const newsEffectivelyCollapsed = computed(() => {
  if (newsCollapsedPref.value === '1') return true
  if (newsCollapsedPref.value === '0') return false
  return newsKeywords.value.length > 0 && relatedNews.value.length === 0
})

const loadAiNews = async () => {
  try {
    // 多取一些（后端上限 100）再由 relatedNews 按当前模型过滤，提高命中率
    const res = await aiNewsApi.latest(100)
    aiNews.value = ((res?.data as AiNewsItem[]) || []).filter((n) => n && n.link && n.title)
  } catch (error) {
    // 资讯是锦上添花：后端未部署/接口 404 时静默降级，不弹错、不影响主流程
    console.error('获取 AIHOT 资讯失败:', error)
  }
}

/** 毫秒时间戳 → YYYY-MM-DD HH:mm（资讯发布时间展示） */
const formatNewsTime = (ms?: number | null) => {
  if (!ms) return ''
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

onMounted(async () => {
  // 角色可能在上一次渲染后才补齐（登录流程异步写用户信息），进入页面时再确认一次权限
  canWrite.value = isAdmin()
  await reload()
  // AIHOT 资讯：独立于供应商主流程，失败静默（面板 v-if 兜底）
  loadAiNews()
  try {
    modelPresets.value = await apiService.getModelPresets()
  } catch (error) {
    console.error('获取模型预设库失败:', error)
  }
})
</script>

<style scoped>
.models-directory-toggle { display: none; border: 1px solid var(--border-default); background: var(--bg-container); color: var(--text-secondary); border-radius: var(--radius-md); padding: 6px 10px; font: inherit; font-size: 12px; cursor: pointer; }
.models-directory-toggle:focus-visible { outline: none; box-shadow: var(--focus-ring); }
.models-directory-backdrop { display: none; }
@media (max-width: 767px) {
  .models-directory-toggle { display: inline-flex; }
  .models-workspace { position: relative; }
  .models-workspace > .mw-aside { display: none; position: absolute; inset: 0 auto 0 0; width: min(340px, calc(100% - 36px)); z-index: 3; border-radius: 0; }
  .models-workspace.is-directory-open > .mw-aside { display: flex; }
  .models-directory-backdrop { display: block; position: absolute; inset: 0; z-index: 2; border: 0; background: var(--overlay-bg); }
  .models-workspace > .mw-main { min-width: 0; width: 100%; }
  .models-workspace > .mw-news { display: none; }
  .models-directory-toggle--embedded { position: absolute; top: 8px; right: 8px; z-index: 1; }
}

/* 工作区：页面底色 + 两栏各一张卡片。
   以前两栏直接铺满内容区、底色与页面同值（都是 #fff），整页连成一片白，
   卡片、边框、投影全部看不出来（用户反馈「像没有样式」）。
   这里让页面底色露出来，左右两栏各自成为一张带描边与投影的卡片。 */
.models-workspace {
  /* 整体间距 4px（2026-11-23 用户定版）：三栏卡片之间与页面边缘都收紧到 4px */
  gap: 4px;
  padding: 4px;
  background: var(--bg-page, var(--color-bg));
}

/* 左侧栏 */
.mw-aside {
  display: flex;
  flex-direction: column;
  /* 卡片右侧多了一列「竖向汇总」（细条 + 两行文字），需要比原来宽：
     320px 起步，宽屏按 22vw 放宽到 360px，名称不被挤成省略号；
     更窄的窗口维持 320px，优先保证右侧工作区可用。 */
  width: clamp(320px, 22vw, 360px);
  flex-shrink: 0;
  border: 1px solid var(--border-subtle, var(--color-surface-border));
  border-radius: var(--radius-lg, 12px);
  box-shadow: var(--shadow-sm, 0 1px 2px rgba(15, 23, 42, 0.04));
  background: var(--color-surface);
  overflow: hidden;
}
.mw-aside-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 14px 10px;
}
.mw-aside-title {
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: 0.03em;
  color: var(--color-text-gray);
}
.mw-round {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border: none;
  border-radius: var(--radius-md, 8px);
  color: var(--color-text-gray);
  background: var(--bg-fill, var(--color-surface-border));
  cursor: pointer;
  transition: color 0.15s ease, background 0.15s ease;
}
.mw-round:hover { color: var(--color-primary); background: color-mix(in srgb, var(--color-primary) 12%, transparent); }
/* 侧栏头部按钮组：从配置导入 + 自定义添加两个圆钮并排 */
.mw-aside-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}
/* 供应商搜索：与列表左右内边距对齐，控件本身自带边框，不再加外框 */
.mw-aside-search { padding: 0 10px 8px; }
.mw-aside-filter {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 10px 8px;
}
.mw-aside-filter :deep(.re-segmented) { flex: 1; min-width: 0; }
.mw-aside-sort { width: 118px; flex-shrink: 0; }
.mw-skeleton-rows { padding: 2px 8px 8px; display: flex; flex-direction: column; gap: 2px; }
/* 一条模型都没有的供应商：提示独占一行（不与计数挤在一行），
   避免「0 模型 · 0 启用 待获取」挤成一串读不出重点 */
.mw-item-hint {
  align-self: flex-start;
  margin-top: 2px;
  padding: 0 5px;
  font-size: 10px;
  line-height: 15px;
  border-radius: 4px;
  color: var(--el-color-warning);
  background: color-mix(in srgb, var(--el-color-warning) 14%, transparent);
}
/* 模型名摘要：只占一行，超出省略；完整清单由 title 提供 */
.mw-item-models {
  margin-top: 2px;
  font-size: 11px;
  line-height: 15px;
  color: var(--color-text-gray);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
/* 卡片右侧汇总：一条竖向细条 + 「标签 / 数值」两行，贴在状态点左边。
   竖向排是为了不占卡片高度：卡片仍是单行，图标与名称保持在同一基线。
   数值右对齐只能靠 justify-content: flex-end —— 前面的 .mw-item-text 是 flex: 1，
    已把剩余空间吃干，自由空间为 0 时 margin-left: auto 会算成 0，汇总块就贴在
    该列左边缘，金额长短不同便参差不齐。宽度固定 60px + 内容靠右才成一条竖线。
   有余额用主色条，没有余额用成功绿条（与启用占比同色）。 */
.mw-item-stat {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 5px;
  flex-shrink: 0;
  width: 60px;
}
.mw-item-stat-gauge {
  position: relative;
  width: 3px;
  height: 26px;
  flex-shrink: 0;
  border-radius: 2px;
  background: var(--bg-fill, var(--color-surface-border));
  overflow: hidden;
}
.mw-item-stat-gauge i {
  position: absolute;
  left: 0;
  bottom: 0;
  width: 100%;
  border-radius: 2px;
  background: var(--el-color-success);
  transition: height 0.2s ease;
}
/* 余额：读数是「还剩多少」，用主色区分于「启用占比」的成功绿 */
.mw-item-stat.is-credit .mw-item-stat-gauge i { background: var(--el-color-primary); }
/* 余额低量告警徽标：warning 色小胶囊，挤在汇总条与状态点之间；触发才出现 */
.mw-item-warn {
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 9.5px;
  font-weight: 600;
  line-height: 1.5;
  color: var(--el-color-warning);
  background: color-mix(in srgb, var(--el-color-warning) 14%, transparent);
  border: 1px solid color-mix(in srgb, var(--el-color-warning) 45%, transparent);
  white-space: nowrap;
}
.mw-item-stat-text {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 1px;
  min-width: 0;
  /* 数字列必须能收缩：否则超长金额会把图标和名称往左挤 */
  flex: 0 1 auto;
  overflow: hidden;
  text-align: right;
}
.mw-item-stat-k {
  font-size: 9.5px;
  line-height: 1.1;
  color: var(--color-text-disabled);
  white-space: nowrap;
}
.mw-item-stat-v {
  font-size: 11px;
  line-height: 1.1;
  font-weight: 700;
  color: var(--color-text);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  /* 极端长单位（如 points）超出时省略，完整金额在 title 里 */
  overflow: hidden;
  text-overflow: ellipsis;
}
/* 能力构成：文/图/视/音 + 条数，颜色与模型管理页的模态配色一致 */
.mw-item-caps {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 3px;
  flex-wrap: wrap;
}
.mw-cap {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 0 4px;
  font-size: 10px;
  line-height: 14px;
  border-radius: 4px;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-light);
}
.mw-cap-n { font-variant-numeric: tabular-nums; }
.mw-cap.kind-text { color: var(--el-color-primary); }
.mw-cap.kind-image { color: var(--el-color-warning); }
.mw-cap.kind-video { color: var(--el-color-danger); }
.mw-cap.kind-audio { color: var(--el-color-info); }
/* 运行态：并发占用 / 上限 / 排队。常规态用次要文字色，排队时转 warning，过期时加虚线框 */
.mw-item-runtime {
  align-self: flex-start;
  margin-top: 2px;
  white-space: nowrap;
  padding: 0 5px;
  font-size: 10px;
  line-height: 15px;
  border-radius: 4px;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-light);
  font-variant-numeric: tabular-nums;
}
.mw-item-runtime.is-busy {
  color: var(--el-color-warning);
  background: color-mix(in srgb, var(--el-color-warning) 14%, transparent);
}
.mw-item-runtime.is-stale {
  border: 1px dashed color-mix(in srgb, var(--el-color-warning) 45%, transparent);
}
/* 刷新失败条：保留旧读数时提示「显示上次读数」，提供就地重试 */
.mw-runtime-alert {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 10px 8px;
  padding: 5px 8px;
  border: 1px solid color-mix(in srgb, var(--el-color-warning) 40%, transparent);
  border-radius: var(--radius-md, 8px);
  background: color-mix(in srgb, var(--el-color-warning) 10%, transparent);
  font-size: 11px;
  line-height: 1.4;
  color: var(--el-color-warning);
}
.mw-runtime-alert.is-loading {
  border-color: var(--border-subtle, var(--color-surface-border));
  background: var(--el-fill-color-light);
  color: var(--color-text-disabled);
}
/* 供应商列表加载失败条：用 danger 色与并发警告条区分，保留旧列表时仍可辨认 */
.mw-runtime-alert.is-error {
  border-color: color-mix(in srgb, var(--el-color-danger) 40%, transparent);
  background: color-mix(in srgb, var(--el-color-danger) 10%, transparent);
  color: var(--el-color-danger);
}
.mw-runtime-alert-text { flex: 1; min-width: 0; }
.mw-runtime-retry {
  flex-shrink: 0;
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  font-weight: 600;
  color: var(--color-primary);
  cursor: pointer;
}
.mw-runtime-retry:focus-visible { outline: none; box-shadow: var(--focus-ring); border-radius: 4px; }

.mw-list {
  list-style: none;
  margin: 0;
  padding: 0 8px;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
  /* 全局 tokens.css 的 `* { scrollbar-width: thin; scrollbar-color: ... }`
     会让 Chromium 忽略本应用自己那套 8px 经典滚动条（refactor.css
     的 ::-webkit-scrollbar 伪元素），退化成不占轨道、静止时几乎看不见的细覆盖条 ——
     供应商一多就像「内容被截断、没有滚动条」。这里把两个标准属性复位成 auto，
     让全局的经典滚动条样式重新生效；stable 预留轨道，避免供应商数量跨过
     一屏时列表宽度跳 8px。 */
  scrollbar-width: auto;
  scrollbar-color: auto;
  scrollbar-gutter: stable;
}
/* 卡片：勾选 / 图标 / 名称模型 / 右侧汇总 / 状态，全部在同一行。
   .mw-item-row 承担这一行的横向排版，卡片本身只管内边距。 */
.mw-item {
  display: flex;
  flex-direction: column;
  padding: 8px 9px;
  border-radius: var(--radius-md, 8px);
  cursor: pointer;
  transition: background 0.15s ease, box-shadow 0.15s ease;
}
.mw-item-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.mw-item:hover { background: var(--bg-hover, var(--color-surface-border)); }
/* 选中态：淡主色胶囊 + 左内侧一条主色线。
   不用整块深色填充 —— 侧栏有多个供应商时，深填充会让整列显得很重。 */
.mw-item.active {
  background: color-mix(in srgb, var(--color-primary) 8%, transparent);
  box-shadow: inset 2px 0 0 var(--color-primary);
}
.mw-item-text { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.mw-item-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.mw-item.active .mw-item-name { color: var(--color-primary); }

/* 供应商勾选框：平时隐形但保留 18px 占位，悬停 / 已选中 / 键盘聚焦时显形。
   保留占位是为了避免悬停时整行左右跳动。选中态不再依赖「多选模式」——
   勾中任意一个供应商，页头那排批删操作就自动接管（用户需求 4）。 */
.mw-item-check {
  width: 18px;
  height: 20px;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  opacity: 0;
  transition: opacity 0.15s ease;
}
.mw-item:hover .mw-item-check,
.mw-item.selected .mw-item-check,
.mw-item-check:focus-within { opacity: 1; }
.mw-item-tail {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}
.mw-item-status { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
.mw-item-status.on { background: var(--el-color-success); }
.mw-item-status.off { background: var(--color-text-disabled); }
/* 克隆 / 删除：并排常驻卡片最右（不再绝对定位浮层，避免盖住左侧「余额/启用」汇总）。
   只在可写且非内置 Agent 时渲染；与状态点同一行，hover 各自亮主色 / 红色。 */
.mw-item-del,
.mw-item-clone {
  position: static;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: none;
  /* 原值 8px → md 档 */
  border-radius: var(--el-radius-md, 8px);
  background: transparent;
  color: var(--color-text-gray);
  cursor: pointer;
  transition: color 0.15s ease, background 0.15s ease;
}
.mw-item-del:hover {
  color: var(--el-color-danger);
  background: color-mix(in srgb, var(--el-color-danger) 12%, transparent);
}
.mw-item-toggle {
  position: static;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: none;
  border-radius: var(--el-radius-md, 8px);
  background: transparent;
  color: var(--color-text-gray);
  cursor: pointer;
  transition: color 0.15s ease, background 0.15s ease;
}
.mw-item-toggle:hover {
  color: var(--el-color-primary);
  background: color-mix(in srgb, var(--el-color-primary) 12%, transparent);
}
.mw-item-toggle:disabled { opacity: 0.45; cursor: default; }
.mw-item-toggle:focus-visible { outline: none; box-shadow: var(--focus-ring); }
.mw-item-clone:hover {
  color: var(--el-color-primary);
  background: color-mix(in srgb, var(--el-color-primary) 12%, transparent);
}
.mw-list-empty {
  padding: 30px 12px;
  text-align: center;
  font-size: 12px;
  color: var(--color-text-disabled);
}

.mw-store {
  display: flex;
  align-items: center;
  gap: 9px;
  margin: 8px;
  padding: 10px 12px;
  border: 1px solid var(--border-default, var(--el-border-color-lighter));
  border-radius: var(--radius-lg, 12px);
  color: var(--color-text-gray);
  background: var(--color-surface);
  cursor: pointer;
  transition: color 0.15s ease, border-color 0.15s ease, background 0.15s ease, box-shadow 0.15s ease;
}
.mw-store:hover {
  color: var(--color-primary);
  border-color: color-mix(in srgb, var(--color-primary) 42%, var(--border-default, var(--el-border-color-lighter)));
  background: color-mix(in srgb, var(--color-primary) 5%, transparent);
  box-shadow: var(--shadow-sm, 0 1px 2px rgba(15, 23, 42, 0.04));
}
.mw-store-label { font-size: 13px; font-weight: 600; flex: 1; text-align: left; }
.mw-store-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 18px;
  padding: 0 6px;
  /* 原值 9px，18px 高的计数胶囊；用 full 令牌表达同一种形状 */
  border-radius: var(--el-radius-full, 9999px);
  font-size: 11px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
  background: var(--el-border-color-lighter);
}

/* 右侧工作区 */
.mw-main {
  flex: 1;
  min-width: 0;
  border: 1px solid var(--border-subtle, var(--color-surface-border));
  border-radius: var(--radius-lg, 12px);
  box-shadow: var(--shadow-sm, 0 1px 2px rgba(15, 23, 42, 0.04));
  background: var(--color-surface);
  overflow: hidden;
}
.mw-main-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  padding: 20px;
  text-align: center;
}

/* 右侧资讯列：与主卡片同款描边/圆角/底色；后端无数据时整个 aside 不渲染 */
.mw-news {
  width: 300px;
  flex: none;
  display: flex;
  flex-direction: column;
  border: 1px solid var(--border-subtle, var(--color-surface-border));
  border-radius: var(--radius-lg, 12px);
  box-shadow: var(--shadow-sm, 0 1px 2px rgba(15, 23, 42, 0.04));
  background: var(--color-surface);
  overflow: hidden;
}
.mw-news-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  border-bottom: 1px solid var(--border-subtle, var(--color-surface-border));
}
.mw-news-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text);
}
.mw-news-src {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--color-primary) 12%, transparent);
  color: var(--color-primary);
  max-width: 150px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* 按当前模型过滤后无命中：空态占位（面板仍保留，折叠交互不变） */
.mw-news-empty {
  padding: 18px 12px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--color-text-gray);
  text-align: center;
}
/* 标题右侧：来源徽标 + 折叠开关排一行 */
.mw-news-head-side {
  display: flex;
  align-items: center;
  gap: 8px;
}
/* 折叠开关：小圆钮，展开态箭头朝上，悬停亮主色 */
.mw-news-toggle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--color-text-gray);
  cursor: pointer;
  transition: color 0.15s ease, background 0.15s ease, transform 0.15s ease;
}
.mw-news-toggle:hover {
  color: var(--color-primary);
  background: color-mix(in srgb, var(--color-primary) 12%, transparent);
}
.mw-news-toggle .el-icon { transition: transform 0.15s ease; }
.mw-news-toggle.is-open .el-icon { transform: rotate(180deg); }
/* 收起态：整列缩成一条窄竖条（标题竖排 + 数量 + 展开钮）。
   只有头部还留在外面，列表与折叠按钮互换可见性。 */
.mw-news.is-collapsed {
  width: 44px;
  border: 1px solid var(--border-subtle, var(--color-surface-border));
}
.mw-news.is-collapsed .mw-news-head {
  display: none;
}
.mw-news.is-collapsed .mw-news-list {
  display: none;
}
.mw-news-collapsed {
  display: none;
  flex: 1;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 14px 0;
  border: none;
  background: transparent;
  cursor: pointer;
  color: var(--color-text-gray);
}
/* 只有整列收起时，竖排标题条才出现（替换头部 + 列表） */
.mw-news.is-collapsed .mw-news-collapsed {
  display: flex;
}
.mw-news-collapsed:hover {
  color: var(--color-primary);
  background: color-mix(in srgb, var(--color-primary) 6%, transparent);
}
.mw-news-collapsed-title {
  writing-mode: vertical-rl;
  letter-spacing: 0.2em;
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text);
}
.mw-news-collapsed-count {
  font-size: 10px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  padding: 2px 5px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--color-primary) 12%, transparent);
  color: var(--color-primary);
}
.mw-news-collapsed-open {
  transform: rotate(-90deg);
}
.mw-news-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  list-style: none;
  margin: 0;
  padding: 6px 0;
}
.mw-news-item {
  padding: 10px 16px;
}
.mw-news-item + .mw-news-item {
  border-top: 1px dashed var(--border-subtle, var(--color-surface-border));
}
.mw-news-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
}
.mw-news-cat {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--color-text-gray) 10%, transparent);
  color: var(--color-text-gray);
}
.mw-news-date {
  font-size: 11px;
  color: var(--color-text-gray);
  font-variant-numeric: tabular-nums;
}
.mw-news-link {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  font-size: 13px;
  font-weight: 500;
  line-height: 1.5;
  color: var(--color-text);
  text-decoration: none;
}
.mw-news-link:hover {
  color: var(--color-primary);
}
.mw-news-summary {
  margin: 4px 0 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--color-text-gray);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
/* 动效降级：系统开启「减少动态效果」时，左侧导航的底色、供应商入口的文字与描边
   全部改为瞬间切换。逐个列出，不写 `*` / .mw-item * 通配，
   避免把 el-switch / el-dropdown / el-icon 内部 Element Plus 组件的合法过渡一起掐掉。
   这些都只带 transition（无 animation）。 */
@media (prefers-reduced-motion: reduce) {
  .mw-round,
  .mw-item,
  .mw-item-status,
  .mw-item-check,
  .mw-item-del,
  .mw-item-clone,
  .mw-store {
    transition: none;
  }
}

/* 键盘焦点可见性：模型导航项是带 @click 的 div（不是可聚焦控件），浏览器不给默认焦点环。
   指针样式原有 cursor: pointer 已在上面声明，不重复写。
   环用主色 12% —— 侧栏底色是令牌化的表面色，一档主色描边足够可见。 */
.mw-item {
  outline: none;
}

.mw-item:focus-visible {
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--el-color-primary) 12%, transparent);
}

/* 厂商分组头：同一厂商的多个接入点合并为一行，可折叠。
   组头用小号次级文字 + 计数徽标，视觉上比供应商行低一档，
   让「厂商 → 接入点」的层级一眼可读；折叠箭头向右=收起、向下=展开。 */
.mw-group-head {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-top: 4px;
  padding: 5px 6px;
  border-radius: var(--radius-md, 8px);
  cursor: pointer;
  user-select: none;
  font-size: 11px;
  font-weight: 600;
  color: var(--color-text-gray);
  transition: background 0.15s ease, color 0.15s ease;
}
.mw-group-head:hover {
  color: var(--color-text);
  background: var(--bg-hover, var(--color-surface-border));
}
.mw-group-head:focus-visible {
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--el-color-primary) 12%, transparent);
  outline: none;
}
.mw-group-caret {
  flex-shrink: 0;
  opacity: 0.7;
  transform: rotate(-90deg);
  transition: transform 0.15s ease;
}
.mw-group-head.open .mw-group-caret { transform: rotate(0deg); }
.mw-group-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  letter-spacing: 0.02em;
}
.mw-group-count {
  flex-shrink: 0;
  font-size: 10px;
  line-height: 1;
  padding: 2px 6px;
  border-radius: var(--el-border-radius-round, 999px);
  background: color-mix(in srgb, var(--color-primary) 10%, transparent);
  color: var(--color-primary);
  font-weight: 600;
}
/* 组内接入点行：向右缩进，落在厂商组头下方 */
.mw-item.is-child { padding-left: 25px; }

.mw-empty-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 64px;
  height: 64px;
  /* 原值 18px → xl 档 */
  border-radius: var(--el-radius-xl, 16px);
  color: var(--el-color-primary);
  background: color-mix(in srgb, var(--el-color-primary) 12%, transparent);
  margin-bottom: 18px;
}
.mw-empty-title { margin: 0; font-size: 16px; font-weight: 700; color: var(--color-text); }
.mw-empty-desc { margin: 6px 0 0; font-size: 13px; color: var(--color-text-gray); }

/* 供应商项的勾选态（勾中页头批删操作即接管） */
.mw-item.selected {
  background: color-mix(in srgb, var(--color-primary) 10%, transparent);
  border: 1px solid color-mix(in srgb, var(--color-primary) 25%, var(--color-surface-border));
}
.mw-item.selected .mw-item-name { color: var(--color-primary); }

/* 内嵌模式（配置中心 → 模型管理）的操作条：只放那排批删按钮，右对齐一行 */
.mw-toolbar {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  padding: 8px 18px;
  border-bottom: 1px solid var(--color-surface-border);
  background: var(--color-surface);
  flex-shrink: 0;
}

/* 全局配置弹窗：左侧说明 + 右侧开关 */
.gg-row {
  display: flex;
  align-items: flex-start;
  gap: 20px;
  padding: 4px 2px 8px;
}
.gg-text { flex: 1; min-width: 0; }
.gg-title { font-size: 14px; font-weight: 600; color: var(--color-text); }
.gg-desc {
  margin-top: 6px;
  font-size: 12.5px;
  line-height: 1.7;
  color: var(--color-text-gray);
}
.gg-row .el-switch { flex-shrink: 0; margin-top: 2px; }

/* 动效降级 */
@media (prefers-reduced-motion: reduce) {
  .mw-round,
  .mw-item,
  .mw-item-status,
  .mw-item-check,
  .mw-item-del,
  .mw-item-clone,
  .mw-store { transition: none; }
}
</style>
