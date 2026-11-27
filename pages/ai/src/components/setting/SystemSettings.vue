<template>
    <div class="h-full flex" data-page="system-settings">
        <Teleport v-if="portalReady" to="#settings-sidebar-portal">
            <!-- 设置侧边栏：Teleport 到全局侧边栏位置以获得毛玻璃效果 -->
            <div
                class="h-full sidebar-transparent-bg global-sidebar flex flex-col overflow-hidden">
                <!-- 返回应用 -->
                <div class="px-3 pt-3 pb-2">
                    <button type="button" @click="goBack"
                        class="settings-back-button flex items-center gap-1.5 px-2 py-1.5 rounded-lg cursor-pointer text-sm text-gray-500 dark:text-gray-400 hover:bg-(--color-sidebar-bg-hover) hover:text-(--color-sidebar-text-hover) transition-all duration-200">
                        <ArrowBackIosNewTwotone class="w-4 h-4" />
                        <span>{{ t('settings.system.backToApp') }}</span>
                    </button>
                </div>
                <!-- 设置项快速过滤：按 tab 名称 / 分组名本地过滤，只影响侧栏展示，不写 URL -->
                <div class="px-3 pb-1">
                    <el-input
                        v-model="sidebarFilter"
                        size="small"
                        clearable
                        placeholder="搜索设置项"
                        :prefix-icon="Search16Regular"
                    />
                </div>
                <!-- 分组列表 -->
                <ScrollContainer class="flex-1 py-3">
                    <div v-for="group in groupedSidebarItems" :key="group.label" class="settings-nav-group">
                        <div class="settings-nav-group__label">
                            {{ group.label }}
                        </div>
                        <div class="settings-nav-group__items">
                            <button v-for="item in group.items" :key="item.path" type="button" @click="handleItemClick(item.path)"
                                class="settings-nav-item"
                                :aria-current="currentTabValue === item.path ? 'page' : undefined"
                                :class="currentTabValue === item.path
                                    ? 'is-active'
                                    : ''">
                                <component :is="item.icon" class="w-4.5 h-4.5 shrink-0" />
                                <span class="text-sm font-medium">{{ item.label }}</span>
                                <!-- 管理员专属项加标记：与 filteredSidebarItems 的 adminOnly 同一个来源 -->
                                <span v-if="item.adminOnly"
                                    class="ml-auto shrink-0 rounded border px-1.5 py-0.5 text-xs leading-none text-(--el-color-primary) border-(--el-color-primary-light-5)">
                                    管理员
                                </span>
                            </button>
                        </div>
                    </div>
                    <!-- 过滤无匹配：给一句明确的空态，避免侧栏整个静默变空 -->
                    <div
                        v-if="sidebarFilter.trim() !== '' && groupedSidebarItems.length === 0"
                        class="px-4 py-8 text-center text-xs text-gray-400 dark:text-gray-500">
                        没有匹配的设置项
                    </div>
                </ScrollContainer>
            </div>
        </Teleport>

        <!-- 内容区 -->
        <div class="flex-1 min-w-0 flex flex-col overflow-hidden">
            <PageHeader v-if="currentTabValue !== 'agent-config'">
                <template #title>
                    <span class="text-sm text-gray-400 dark:text-gray-500">{{ t('settings.system.title') }}</span>
                    <span class="text-sm text-gray-300 dark:text-gray-600 mx-1.5">·</span>
                    <span class="text-sm font-semibold text-gray-800 dark:text-gray-100">{{ currentTabLabel }}</span>
                </template>
            </PageHeader>
            <div class="flex-1 overflow-hidden flex flex-col w-full" :style="contentMaxWidthStyle">
                <div class="flex-1 overflow-hidden min-w-0" :class="isFullHeightTab ? '' : 'py-3'">
                    <!--
                      模型管理（配置中心入口）：与主页「模型管理」(/models) **渲染同一个组件**，
                      两个入口一份实现，杜绝「主页一套、设置里一套」各自漂移。

                      为什么不套 ScrollContainer：ModelsPage 是「左供应商栏 + 右模型工作区」的
                      双栏工作台，左右各自独立滚动，且靠 h-full 撑满高度。放进 ScrollContainer
                      后父级高度由内容决定，h-full 塌成内容高 —— 左栏滚不动、右侧模型表格的
                      表头也贴不住顶。所以这里直接拿整块高度，其余 tab 仍走 ScrollContainer。

                      不做管理员门槛：模型管理所有登录用户都可用（与主页 /models 一致）。
                      写接口的权限由服务端 @Permission("admin") 逐条把关，前端不再另判一次。
                    -->
                    <div v-if="currentTabValue === 'models'" class="models-tab-host">
                        <ModelsPage embedded />
                    </div>
                    <!--
                      渠道管理同理：ChannelManagementPage 是「左渠道栏 + 右详情」的双栏
                      工作台，左右各自滚动、靠 height:100% 撑满。放进 ScrollContainer 后
                      父级高度由内容决定，height:100% 退化成内容高 —— 表现为两栏只有内容
                      那么高、下面一大片空白，窗口拉高也不跟着长（也不随窗口自适应）。
                      所以这里直接拿整块高度，滚动交给页面自己的两栏。
                    -->
                    <div v-else-if="currentTabValue === 'channels'" class="channels-tab-frame">
                        <!--
                          channels 在 ScrollContainer 之外（工作台式双栏布局），
                          不能吃上面的统一守卫分支，这里单独拦一道：侧边栏只管隐藏
                          入口，URL 直达（/setting/channels）同样要按 adminOnly 拒绝，
                          否则普通用户会看到一个接口全部 403 的空管理面板。
                          判据与 ScrollContainer 内守卫同一份：sidebarItems 的 adminOnly。
                        -->
                        <div v-if="isCurrentTabAdminOnly() && !isAdmin()" class="admin-only-denied">
                            <ReEmpty text="仅管理员可访问">
                                <p class="admin-only-desc">当前账号无管理员权限，请用管理员账号登录后查看。</p>
                            </ReEmpty>
                        </div>
                        <div v-else class="channels-tab-host">
                            <ChannelManagementPage />
                        </div>
                    </div>
                    <!--
                      图像库同理：它是「左分组栏 + 中台账/画布 + 右检查器」的三栏工作台，
                      每一栏各自滚动、靠 height:100% 撑满；套进 ScrollContainer 后父级高度
                      由内容决定，三栏会一起塌成内容高。这里直接拿整块高度。
                      与主页 /image-library 是同一个组件（embedded=true 只交出标题栏）。
                    -->
                    <div v-else-if="currentTabValue === 'image-library'" class="library-tab-host">
                        <ImageLibraryPage embedded />
                    </div>
                    <ScrollContainer v-else class="h-full p-4">
                        <!--
                          管理员专属 tab 的统一守卫。
                          为什么要有：侧边栏只把 adminOnly 项**隐藏**了，而路由
                          /setting/:tab 任何登录用户都能直达 —— 不拦的话，
                          普通用户手敲 URL 会渲染出一个空的管理面板
                          （数据拿不到，接口 403，但页壳与按钮都在）。
                          这里按 sidebarItems 里声明的 adminOnly 统一判定，
                          新增 tab 只要标了 adminOnly 就自动被拦住，不会漏。
                          用函数而非 computed：isAdmin() 读的是非响应式的角色缓存，
                          computed 会把首次求值结果永久缓存，权限后到就再也刷不对。
                        -->
                        <div v-if="isCurrentTabAdminOnly() && !isAdmin()" class="admin-only-denied">
                            <ReEmpty text="仅管理员可访问">
                                <p class="admin-only-desc">当前账号无管理员权限，请用管理员账号登录后查看。</p>
                            </ReEmpty>
                        </div>
                        <template v-else>
                        <template v-if="currentTabValue === 'general'">
                            <GeneralSettings />
                        </template>
                        <template v-else-if="currentTabValue === 'default-models'">
                            <DefaultModelSettings />
                        </template>
                        <template v-else-if="currentTabValue === 'face-config'">
                            <DefaultModelSettings :groups="['face']" />
                        </template>
                        <template v-else-if="currentTabValue === 'reid-config'">
                            <!-- 人脸重识别 = 人脸识别管线 + ReID 两条管线，靠「检测置信度」三档分流。
                                 面板按管线段落展示（三档分流 / 人脸识别管线 / ReID 管线），
                                 而不是把 face 分组 38 项平铺 —— 平铺看不出哪几项属于哪条管线。 -->
                            <ReidConfigSettings />
                        </template>
                        <template v-else-if="currentTabValue === 'image-search-config'">
                            <DefaultModelSettings :groups="['image_search']" />
                        </template>
                        <template v-else-if="currentTabValue === 'layout-config'">
                            <DefaultModelSettings :groups="['layout']" />
                        </template>
                        <template v-else-if="currentTabValue === 'rag-config'">
                            <DefaultModelSettings :groups="['rag']" />
                        </template>
                        <template v-else-if="currentTabValue === 'ocr-config'">
                            <DefaultModelSettings :groups="['ocr']" />
                        </template>
                        <template v-else-if="currentTabValue === 'detect-config'">
                            <!-- AI 检测：文本/图片「是否 AI」。检测内核不依赖模型
                                 （纯统计启发式 + 图片元数据），这里只管开关/阈值/大小上限。 -->
                            <DetectConfigSettings />
                        </template>
                        <template v-else-if="currentTabValue === 'paper-config'">
                            <!-- 试卷配置 = paper（识别）+ marking（阅卷设置）+ compose（AI 组卷）三组，
                                 与 eduai「AI 配置中心」共用同一个组件，避免两处各有一套表单、各自保存互相打架 -->
                            <PaperConfigPanel :global-save="true" />
                        </template>
                        <template v-else-if="currentTabValue === 'bot-connector-config'">
                            <DefaultModelSettings :groups="['bot']" />
                        </template>
                        <template v-else-if="currentTabValue === 'audio-config'">
                            <!-- 音频配置同页管「识别」与「合成」两个分组：两者共享 provider/密钥/地址
                                 那套心智模型，分两页反而更难对应。 -->
                            <DefaultModelSettings :groups="['asr', 'tts']" />
                        </template>

                        <template v-else-if="currentTabValue === 'appearance'">
                            <AppearanceSettings />
                        </template>
                        <template v-else-if="currentTabValue === 'display'">
                            <DisplaySettings />
                        </template>
                        <template v-else-if="currentTabValue === 'search'">
                            <SearchSettings />
                        </template>
                        <template v-else-if="currentTabValue === 'browser'">
                            <BrowserSettings />
                        </template>
                        <template v-else-if="currentTabValue === 'providers'">
                            <ModelsProviderList
                                :items="providerItems"
                                :templates="providerTemplates"
                                @item-click="gotoModels"
                                @item-edit="gotoModels"
                                @item-delete="gotoModels"
                                @template-click="gotoModels" />
                        </template>
                        <template v-else-if="currentTabValue === 'about'">
                            <AboutPanel />
                        </template>
                        <template v-else-if="currentTabValue === 'community'">
                            <CommunityPanel />
                        </template>
                        <template v-else-if="currentTabValue === 'session-groups'">
                            <SessionGroupManage />
                        </template>
                        <template v-else-if="currentTabValue === 'session-archived'">
                            <ArchivedSessions />
                        </template>
                        <!--
                          会话配置：单独给会话的**行为开关**（是否让 AI 联想下一个任务、
                          最多联想几条）。与「默认模型」同口径按用户隔离 —— 每个用户管
                          自己的默认值；服务端已把 session 分组列入整组可用户自管的白名单
                          （组内只有布尔/整数开关，无凭据/地址/路径）。
                        -->
                        <template v-else-if="currentTabValue === 'session-config'">
                            <SessionConfigSettings />
                        </template>
                        <template v-else-if="currentTabValue === 'security'">
                            <UserSecurity />
                        </template>
                        <template v-else-if="currentTabValue === 'connections'">
                            <ConnectionSettings />
                        </template>
                        <template v-else-if="currentTabValue === 'usage'">
                            <UsageConfigSettings />
                        </template>
                        <template v-else-if="currentTabValue === 'model-metrics'">
                            <ModelMetricsSettings />
                        </template>
                        <template v-else-if="currentTabValue === 'timewheel'">
                            <!-- 时间轮：AI 定时同步总开关（模型指标 + AIHOT 资讯），
                                 按 provider / model id 白名单关联同步范围。全局层配置，仅管理员。 -->
                            <TimeWheelSettings />
                        </template>
                        <template v-else-if="currentTabValue === 'agent-config'">
                            <!-- Agent 配置：运行时 Agent 的唯一名称，
                                 后端按名称经 AgentRegistry 解析 Agent。全局层配置，仅管理员。 -->
                            <AgentSettings />
                        </template>
                        <template v-else-if="currentTabValue === 'skills-source'">
                            <SkillsSourceSettings />
                        </template>
                        <template v-else-if="currentTabValue === 'services'">
                            <ServiceManagementPage />
                        </template>
                        <template v-else-if="currentTabValue === 'protocol-server'">
                            <!-- 聚合协议服务：只暴露后端真正读取的两个字段
                                 （runtime.protocol_server_enabled / _port）。
                                 原先的 protocol-server 分组是无人读取的重复定义，已从后端删除。 -->
                            <ProtocolServerSettings />
                        </template>
                        <template v-else-if="currentTabValue === 'service-tokens'">
                            <ServiceTokensPage />
                        </template>
                        <!--
                          渠道管理（channels）已提到 ScrollContainer 之外，
                          见上方 channels-tab-host：它是双栏工作台，需要确定高度。
                        -->
                        <!--
                          菜单管理：把侧栏菜单全部列出，逐项「显示 / 隐藏」。
                          与侧栏同源清单（config/sidebarMenu.ts），改完立即生效。
                        -->
                        <template v-else-if="currentTabValue === 'menu-manage'">
                            <MenuDisplaySettings class="h-full" />
                        </template>
                        <!--
                          图像库（image-library）：以图搜图底库的独立管理页。
                          从「默认模型」页底部提上来 —— 底库需要日常增删，
                          藏在 13 个分组的折叠面板最下方等于没有入口。
                          已提到 ScrollContainer 之外（见上方 library-tab-host）：
                          它是三栏工作台，需要确定高度。
                        -->
                        <!--
                          人脸底库：只做**管理**（查看/登记/删除），识别与检索在外侧「人脸识别」页。
                          与「以图搜图（外侧） + 图像底库（设置内）」同一分工 ——
                          两个同类功能的入口位置一致，也不会让改底库混在识别流程里。
                        -->
                        <template v-else-if="currentTabValue === 'face-library'">
                            <FaceLibraryPage embedded />
                        </template>
                        <!--
                          重识别库：与人脸底库同构 —— 只做**库管理**（导入/删除/分组），
                          每行两套向量（人脸 + ReID）。观测在人脸重识别页，结果不写库。
                        -->
                        <template v-else-if="currentTabValue === 'reid-library'">
                            <ReidLibraryPage embedded />
                        </template>
                        <!--
                          告警规则：AppKey 用量 / 费用 / 异常阈值告警的规则管理（/v2/alerts）。
                          后端全接口 @Permission("admin")，入口同标 adminOnly ——
                          普通用户由 ScrollContainer 上方的统一守卫拦截，URL 直达也进不来。
                        -->
                        <template v-else-if="currentTabValue === 'alert-rules'">
                            <AlertRulesSettings />
                        </template>
                        <template v-else-if="currentTabValue === 'platform-keys'">
                            <!-- 平台访问密钥（ONNX / Web 推理 AppKey）：platform 分组，仅管理员可配可看 -->
                            <PlatformKeySettings />
                        </template>
                        </template>
                    </ScrollContainer>
                </div>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { ref, onMounted, computed, watch, nextTick, defineAsyncComponent } from 'vue'
import DefaultModelSettings from './DefaultModelSettings.vue'
import PaperConfigPanel from './PaperConfigPanel.vue'
import GeneralSettings from './GeneralSettings.vue'

import AppearanceSettings from './AppearanceSettings.vue'
import SearchSettings from './SearchSettings.vue'
import BrowserSettings from './BrowserSettings.vue'
import ModelsProviderList from './ModelsProviderList.vue'
import AboutPanel from '../plugins/AboutPanel.vue'
import SessionGroupManage from './SessionGroupManage.vue'
import ArchivedSessions from './ArchivedSessions.vue'
import UserSecurity from './UserSecurity.vue'
import ConnectionSettings from './ConnectionSettings.vue'
import ModelMetricsSettings from './ModelMetricsSettings.vue'
import TimeWheelSettings from './TimeWheelSettings.vue'
import AgentSettings from './AgentSettings.vue'
import UsageConfigSettings from './UsageConfigSettings.vue'
import SkillsSourceSettings from './SkillsSourceSettings.vue'
import ServiceManagementPage from '../management/ServiceManagementPage.vue'
import ServiceTokensPage from '../management/ServiceTokensPage.vue'
// 异步面板加载骨架：渠道管理等 defineAsyncComponent 的 loadingComponent
import SettingsPanelSkeleton from './SettingsPanelSkeleton.vue'
// 渠道管理：动态加载。ChannelManagementPage 拖着 vxe-table + xlsx 等重依赖
// （共享 chunk 实测 1.3MB+），静态 import 会把它并进设置中心入口；
// defineAsyncComponent 让它只在切到「渠道管理」tab 时才拉取对应 chunk。
// 加载期间给骨架屏（delay=200：快速加载不闪骨架，真的在等才出现）。
const ChannelManagementPage = defineAsyncComponent({
    loader: () => import('@pages/channel/components/ChannelManagementPage.vue'),
    loadingComponent: SettingsPanelSkeleton,
    delay: 200,
    timeout: 30000,
})
// 模型管理：直接复用主页 /models 的整页组件（双入口一份实现）
import ModelsPage from '../models/ModelsPage.vue'
import CommunityPanel from './CommunityPanel.vue'
import ScrollContainer from '../ui/ScrollContainer.vue'
import ReEmpty from '../ui/ReEmpty.vue'
// 菜单管理：与侧栏同源的清单 + 显示/隐藏开关（不嵌 sys_menu 的增删改）
import MenuDisplaySettings from './MenuDisplaySettings.vue'
// 图像库整页组件（与主页 /image-library 同一份实现，被「图像库」tab 复用）
import ImageLibraryPage from '../library/ImageLibraryPage.vue'
// 人脸/重识别底库**管理**面板（与独立路由 /face-library、/reid-library 同一份实现；
// 识别仍在外侧「人脸识别」页，这里只管底库）
import FaceLibraryPage from '../library/FaceLibraryPage.vue'
import ReidLibraryPage from '../library/ReidLibraryPage.vue'
// 告警规则管理面板（/v2/alerts，管理员专属）
import AlertRulesSettings from './AlertRulesSettings.vue'
// 平台访问密钥（ONNX / Web 浏览器推理的 AppKey，platform 分组，管理员专属）
import PlatformKeySettings from './PlatformKeySettings.vue'
// AI 检测配置面板（detect 分组：开关/阈值/大小上限，不依赖模型）
import DetectConfigSettings from './DetectConfigSettings.vue'

import {
    Grid16Regular,
    Settings16Regular,
    ScanText24Regular,
    Info24Regular,
    Image24Regular,
    Desktop24Regular,
    Search16Regular,
    Globe24Regular,
    Folder20Regular,
    Archive20Regular,
    Cloud24Regular,
    Chat24Regular,
    DataHistogram24Regular,
    DataUsage24Regular,
    PuzzlePiece24Regular,
    Server24Regular,
    PlugConnected24Regular,
    Person20Regular,
    DesktopSpeaker24Regular,
    DocumentText24Regular,
    AppsListDetail20Regular,
    Fingerprint24Regular,
    BrainCircuit20Regular,
    Alert24Regular,
    Key24Regular,
    History24Regular,
    Bot24Regular,
} from '@vicons/fluent'

import { ArrowBackIosNewTwotone, VerifiedUserOutlined } from '@vicons/material'

import SessionConfigSettings from './SessionConfigSettings.vue'
import ReidConfigSettings from './ReidConfigSettings.vue'
import ProtocolServerSettings from './ProtocolServerSettings.vue'
import DisplaySettings from './DisplaySettings.vue'
import { useAuthStore } from '../../stores/auth'
import PageHeader from '@/components/PageHeader.vue'
import { useRouter, useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { isAdmin } from '@repo/core'
import { adminApi } from '@/framework/context'
import { mapProvider } from '@/components/models/model.utils'
import { PROVIDER_TEMPLATES } from '@/components/models/model.constants'

const { t } = useI18n()
const authStore = useAuthStore()
const router = useRouter()
const route = useRoute()

// 设置项分组映射
const groupMap = computed<Record<string, string>>(() => ({
    general: t('settings.system.groups.general'),
    // 模型配置：默认模型 + 各能力的独立模型菜单，统一归到「模型配置」分组。
    // 原先它们全挤在「常规」里，与通用/浏览器/外观混在一起，找模型要翻很久。
    'default-models': t('settings.system.groups.modelConfig'),
    'face-config': t('settings.system.groups.modelConfig'),
    'reid-config': t('settings.system.groups.modelConfig'),
    'image-search-config': t('settings.system.groups.modelConfig'),
    'layout-config': t('settings.system.groups.modelConfig'),
    'rag-config': t('settings.system.groups.modelConfig'),
    'ocr-config': t('settings.system.groups.modelConfig'),
    // AI 检测配置：与 OCR/人脸等能力配置同归「模型配置」分组展示
    //（虽不依赖模型，但同属能力级配置入口，摆在一起更好找）。
    'detect-config': t('settings.system.groups.modelConfig'),
    'paper-config': t('settings.system.groups.modelConfig'),
    'bot-connector-config': t('settings.system.groups.modelConfig'),
    'audio-config': t('settings.system.groups.modelConfig'),
    ocr: t('settings.system.groups.general'),
    browser: t('settings.system.groups.general'),
    connections: t('settings.system.groups.general'),
    appearance: t('settings.system.groups.personalization'),
    // 显示配置归「常规」：与「会话配置」同属个人行为偏好（纯布局，无凭据/路径），
    // 所有登录用户可改自己的值，故不进 personalization 也不设 adminOnly。
    display: t('settings.system.groups.general'),
    search: t('settings.system.groups.personalization'),
    about: t('settings.system.groups.system'),
    community: t('settings.system.groups.system'),
    'session-groups': t('settings.system.groups.dataManagement'),
    'session-archived': t('settings.system.groups.dataManagement'),
    // 会话配置按用户隔离（个人行为偏好），与「默认模型」同组
    'session-config': t('settings.system.groups.general'),
    'model-metrics': t('settings.system.groups.dataManagement'),
    // 时间轮：定时同步调度配置（指标 + 资讯），与模型指标采集同归「数据管理」
    'timewheel': t('settings.system.groups.dataManagement'),
    // Agent 配置：会话 Agent 的运行时基线（唯一名称 + MCP/子代理/默认技能/记忆体/
    // 规划/工具轮数/Token 预算），由后端装配会话 Agent 时真实读取，平台级配置归「系统」
    'agent-config': t('settings.system.groups.system'),
    'skills-source': t('settings.system.groups.dataManagement'),
    usage: t('settings.system.groups.dataManagement'),
    security: t('settings.system.groups.account'),
    services: t('settings.system.groups.system'),
    // 聚合协议服务（OpenAI/Claude/Gemini 三协议统一入口）：
    // 原混在「默认模型」页里，但它是服务级参数（开关/端口/绑定地址），与模型选择无关；
    // 收进「系统」分组，与「服务配置」相邻。仅管理员可改（写的是全局层）。
    'protocol-server': t('settings.system.groups.system'),
    'service-tokens': t('settings.system.groups.system'),
    // 供应商面板：模型供应商卡片总览（/api/providers + 内置模板），归「系统」分组
    'providers': t('settings.system.groups.system'),
    'menu-manage': t('settings.system.groups.system'),
    // 告警规则：写的是全局告警配置，归「系统」分组（仅管理员）
    'alert-rules': t('settings.system.groups.system'),
    // 平台访问密钥：ONNX / Web 推理的 AppKey（platform 分组，仅管理员）
    'platform-keys': t('settings.system.groups.system'),
    // 底库：图像底库与人脸底库归到同一个分组。
    // 原先图像底库挂在「系统」组、人脸库挂在外侧主导航，两个同类功能分处两地；
    // 收进同一个「底库」分组后，入口位置与语义一致。
    'image-library': t('settings.system.groups.library'),
    'face-library': t('settings.system.groups.library'),
    'reid-library': t('settings.system.groups.library'),
    // 渠道管理：账号类渠道（Cline / Qoder / Trae / Gemini）的账号绑定。
    // 账号连接按 userId 隔离（每个用户管理自己的绑定），与其它菜单口径一致；
    // 免费渠道的路由/全局 Key 另走管理员渠道管理配置。
    channels: t('settings.system.groups.channels'),
    // 模型管理：与主页「模型管理」(/models) 同一组件、同一接口、同一份数据，
    // 只是入口多了一处。归到「模型配置」组 —— 它改的就是这一组的实际内容，
    // 放在「渠道管理」组会让「供应商/模型在哪」这个问题更绕。
    models: t('settings.system.groups.modelConfig'),
}))

/**
 * 人脸重识别的专属配置已改由 {@link ReidConfigSettings} 按「管线」分段渲染，
 * 不再用 {@code REID_FIELDS} 在通用表单里挑字段 —— 通用表单只能挑「哪些行出现」，
 * 挑不出「哪些行属于人脸识别管线、哪些属于 ReID」这个语义。
 */

// 设置项菜单
const sidebarItems = computed(() => [
    {
        // 通用/常规配置：系统级参数（缓存目录、工作目录、默认行为等），
        // 普通用户改了会影响整台实例，故限管理员。
        label: t('settings.system.tabs.general'),
        path: 'general',
        icon: Settings16Regular,
        roles: ['primary'],
        adminOnly: true,
    },
    {
        // 模型管理：主页「模型管理」(/models) 的第二个入口。
        //
        // 两个入口渲染**同一个组件**（ModelsPage，embedded 模式只省掉页头），
        // 接口、数据、交互全同 —— 不存在「主页改完这里看不到」。
        //
        // 不设 adminOnly：模型管理本身就是所有登录用户的功能（读供应商/模型、
        // 管自己的模型配置）。只有「增删改供应商」这类写接口由服务端
        // @Permission("admin") 逐条把关，页面不重复在前端做一份权限判断 ——
        // 前端藏入口只会让人以为功能不存在，而不是「你没权限」。
        label: t('settings.models.title'),
        path: 'models',
        icon: BrainCircuit20Regular,
        roles: ['primary'],
    },
    {
        label: t('settings.system.tabs.defaultModels'),
        path: 'default-models',
        icon: Grid16Regular,
        roles: ['primary'],
        // 默认模型改为**按用户隔离**：每个用户管自己的默认模型，不再只让管理员改。
        //
        // 三道配套（缺一就会出现「页面能改、功能不认」的两处真相）：
        //   ① 本 tab 去掉 adminOnly，所有登录用户可见；
        //   ② 后端 SettingsController 按**字段名含 model** 放行用户覆盖
        //      （不整组放开 —— 同组的 *_api_key / *_base_url / provider_app_secret 仍是管理员专属，
        //        非管理员读到时服务端已掩码为 ***）；
        //   ③ 消费方按用户读：EffectiveChatModelResolver 已按 userId 取
        //      sys_ai_user_setting 里的 runtime.default_model。
        //
        // 仍保留管理员专属的字段（凭据、工作间基路径、user_tool_access 等）由
        // 服务端逐字段拦截，前端不重复维护一份清单。
    },

    {
        // 从默认模型页拆出的独立配置：人脸识别
        // 检测/特征/活体/属性等模型字段原本混在默认模型页里，与文本对话模型放在一起
        // 很难找；拆出后与左侧导航的「人脸识别」能力页一一对应。
        label: '人脸识别配置',
        path: 'face-config',
        icon: Person20Regular,
        roles: ['primary'],
    },
    {
        // 人脸重识别（跨摄像头/跨帧追踪）的独立配置。
        //
        // 与「人脸识别配置」同口径：不设 adminOnly。重识别管线共享人脸组的
        // 模型/归并/向量库配置（后端 ReidClientManager 与 ReidStores 从 face 分组读），
        // 重识别的模型与归并参数按账号生效（后端 ReidStores 按账号构建实例），
        // 普通用户可以调自己的阈值/时间窗，管理员改的则作为全局默认。
        label: '人脸重识别配置',
        path: 'reid-config',
        icon: Fingerprint24Regular,
        roles: ['primary'],
    },
    {
        // 从默认模型页拆出的独立配置：以图搜图（图像特征模型 + 关键词提取）
        label: '以图搜图配置',
        path: 'image-search-config',
        icon: Image24Regular,
        roles: ['primary'],
    },
    {
        // 从默认模型页拆出的独立配置：布局识别
        label: '布局配置',
        path: 'layout-config',
        icon: ScanText24Regular,
        roles: ['primary'],
    },
    {
        // 从默认模型页拆出的独立配置：RAG（嵌入/重排/分块/向量库）
        label: 'RAG 配置',
        path: 'rag-config',
        icon: DataHistogram24Regular,
        roles: ['primary'],
    },
    {
        // 从默认模型页拆出的独立配置：OCR（检测/识别/方向/矫正/超分）
        label: 'OCR 配置',
        path: 'ocr-config',
        icon: ScanText24Regular,
        roles: ['primary'],
    },
    {
        // AI 检测：文本/图片「是否 AI」的开关与判定阈值。
        // 检测内核不依赖模型（纯启发式 + 元数据分析），配置只有全局层，
        // 普通用户改了会影响所有人，故仅管理员可见可改。
        label: 'AI 检测配置',
        path: 'detect-config',
        icon: ScanText24Regular,
        roles: ['primary'],
        adminOnly: true,
    },
    {
        // 试卷识别：OCR / OCR+LLM 双管线，用于试卷扫描与阅卷结构化
        label: '试卷配置',
        path: 'paper-config',
        icon: DocumentText24Regular,
        roles: ['primary'],
        // paper 分组写的是**全局**配置（PaperClientManager 是共享管线，只读全局层），
        // 非管理员写入会被接口层拒绝（S0503 仅管理员可修改），因此入口只给管理员，
        // 避免普通用户点进去看到一堆注定失败的保存
        adminOnly: true,
    },
    {
        // 从默认模型页拆出的独立配置：连接器(bot)
        label: '连接器配置',
        path: 'bot-connector-config',
        icon: Cloud24Regular,
        roles: ['primary'],
    },
    {
        // 从默认模型页拆出的独立配置：语音识别（asr）
        // 字段为 provider / API Key / Base URL / 默认模型 / 语言，与左侧导航的
        // 「音频识别」能力页一一对应。注意这里**不再隐藏**凭据三项 ——
        // 独立页是 asr 的唯一入口，藏起来就没法配云端 ASR（见 DefaultModelSettings
        // 的 shouldShowField：isSplitGroupMode 下 asr 全字段显示）。
        label: '音频配置',
        path: 'audio-config',
        icon: DesktopSpeaker24Regular,
        roles: ['primary'],
    },
    {
        label: t('settings.system.tabs.appearance'),
        path: 'appearance',
        icon: Image24Regular,
        roles: ['primary'],
    },
    {
        // 常规用户的通用配置：当前只有「右侧问答栏宽度」一项（知识库详情页）。
        // 不标 adminOnly —— 组内是纯布局偏好，普通用户管自己的值即可
        // （持久化走 appearance 分组按用户覆盖层，见 useKbDisplay.ts）。
        label: t('settings.system.tabs.display'),
        path: 'display',
        icon: Desktop24Regular,
        roles: ['primary'],
    },
    {
        label: t('settings.system.tabs.search'),
        path: 'search',
        icon: Search16Regular,
        roles: ['primary'],
        // search 分组里是搜索供应商的 API Key（bocha / tavily），系统级凭据。
        // 同理：接口已拒绝普通账号写入，页面同步收进管理员专属。
        adminOnly: true,
    },
    {
        label: t('settings.system.tabs.browser'),
        path: 'browser',
        icon: Globe24Regular,
        roles: ['primary'],
    },
    {
        label: t('settings.system.tabs.connections'),
        path: 'connections',
        icon: Cloud24Regular,
        roles: ['primary'],
    },
    {
        label: t('settings.system.tabs.sessionGroups'),
        path: 'session-groups',
        icon: Folder20Regular,
        roles: ['primary'],
    },
    {
        label: t('settings.system.tabs.sessionArchived'),
        path: 'session-archived',
        icon: Archive20Regular,
        roles: ['primary'],
    },
    {
        // 会话配置：单独对会话的配置（是否启用 AI 联想下一个任务等）。
        //
        // 去掉 adminOnly，与「默认模型」同口径：**每个用户管自己的会话行为默认值**。
        // 服务端 `SettingsController.USER_WRITABLE_GROUPS` 已包含 session 分组，
        // 该组内只有布尔/整数开关，不含凭据/地址/路径。
        //
        // 「会话保留原始信息」：这里的值是**默认值**，真正生效的开关钉在每个会话
        // 自身的 settings.aiNextTask 上，之后改默认值不回溯改写已有会话。
        label: t('settings.system.tabs.sessionConfig'),
        path: 'session-config',
        icon: Chat24Regular,
        roles: ['primary'],
    },
    {
        // 用量配置：后端 /v2/usage/** 全部是 @Permission("admin")。
        // 此前没标 adminOnly，非管理员能看到入口、点进去直接报
        // 「加载用量配置失败：Request failed with status code 403」（实测确认）。
        label: '用量配置',
        path: 'usage',
        icon: DataUsage24Regular,
        roles: ['primary'],
        adminOnly: true,
    },
    {
        label: '模型指标采集',
        path: 'model-metrics',
        icon: DataHistogram24Regular,
        roles: ['primary'],
    },
    {
        // 时间轮：AI 定时同步总开关（模型指标同步 + AIHOT 资讯同步），
        // 按 provider / model id 白名单圈定同步范围。与「模型指标采集」相邻：
        // 前者是「采不采、多久采一次」的调度配置，后者是采集结果的人工管理页。
        // 写的是全局层（AiSyncTimeWheelTask 只读全局层驱动时间轮），故仅管理员。
        label: '时间轮同步',
        path: 'timewheel',
        icon: History24Regular,
        roles: ['primary'],
        adminOnly: true,
    },
    {
        // Agent 配置：会话底层就是 Agent，这一页配置的是所有会话 Agent 的运行时基线
        // （唯一名称 + MCP / 子代理 / 默认技能 / 记忆体 / 规划 / 工具轮数 / Token 预算），
        // 由后端装配会话 Agent 时真实读取。全局层平台配置，仅管理员（agent 分组
        // 全部字段 adminOnly，服务端读写双双把关）。
        label: 'Agent 配置',
        path: 'agent-config',
        icon: Bot24Regular,
        roles: ['primary'],
        adminOnly: true,
    },
    {
        label: 'Skills 配置',
        path: 'skills-source',
        icon: PuzzlePiece24Regular,
        roles: ['primary'],
    },
    {
        label: '账号安全',
        path: 'security',
        icon: VerifiedUserOutlined,
        roles: ['primary'],
    },
    {
        label: '服务配置',
        path: 'services',
        icon: Server24Regular,
        roles: ['primary'],
        adminOnly: true,
    },
    {
        // 供应商面板：模型供应商卡片总览（/api/providers + 内置模板，含停用行）。
        // 此前只在 EXTRA_TABS 里、侧栏无入口，直接访问 /setting/providers 才能看到。
        // 增删改/一键添加落在「模型管理」页，这里只做总览与跳转；
        // 与服务配置同口径：平台级管理面，仅管理员。
        label: '供应商面板',
        path: 'providers',
        icon: Cloud24Regular,
        roles: ['primary'],
        adminOnly: true,
    },
    {
        // 协议服务：聚合协议服务（OpenAI / Claude / Gemini 三协议统一入口）的
        // 开关、端口与绑定地址。原在「默认模型」页里，与服务配置同类却分处两地；
        // 独立成页后归「系统」分组。写的是全局层，故仅管理员。
        label: '协议服务',
        path: 'protocol-server',
        icon: PlugConnected24Regular,
        roles: ['primary'],
        adminOnly: true,
    },
    {
        // 菜单管理：侧栏菜单的显示 / 隐藏（唯一维护点）。
        // 清单与侧栏同源（config/sidebarMenu.ts），写的是本地显示偏好，改完即时生效。
        // 与通用页原来的「菜单显示控制」重复，已删掉那一份；sys_menu 的增删改不在本应用。
        label: '菜单管理',
        path: 'menu-manage',
        icon: AppsListDetail20Regular,
        roles: ['primary'],
        adminOnly: true,
    },
    {
        // 告警规则：AppKey 用量 / 费用 / 异常的阈值告警（/v2/alerts）。
        // 与「服务配置」同口径：规则是全局层，后端全接口 @Permission("admin")，
        // 入口也只给管理员。后端能力早已就绪而前端零引用，这里补上管理入口。
        label: '告警规则',
        path: 'alert-rules',
        icon: Alert24Regular,
        roles: ['primary'],
        adminOnly: true,
    },
    {
        // 平台访问密钥：ONNX / Web 浏览器推理平台的 AppKey（platform 分组）。
        // 密钥是全局凭据且字段 adminOnly（非管理员读被剔除、写被拒），入口同标 adminOnly。
        label: '平台访问密钥',
        path: 'platform-keys',
        icon: Key24Regular,
        roles: ['primary'],
        adminOnly: true,
    },
    {
        // Key 台账：服务令牌 / API Key 的台账页（service-tokens 分组）。
        // 此前同样只在 EXTRA_TABS 里、侧栏无入口。与「平台访问密钥」同类：
        // 全局凭据台账，仅管理员可见。
        label: 'Key 台账',
        path: 'service-tokens',
        icon: Key24Regular,
        roles: ['primary'],
        adminOnly: true,
    },
    {
        // 图像底库：以图搜图的检索底库。底库**按账号隔离**（<工作目录>/<账号>/imagesearch），
        // 每个账号只增删自己的库，因此不再需要管理员门槛 —— 原先「普通用户能改等于
        // 向量索引可被任意污染」的理由在隔离之后不成立。
        // 曾内嵌在「默认模型」页底部，用户反馈设置中心里看不到入口 —— 13 个分组的
        // 折叠面板把真正需要日常维护的功能埋在最下方，故提为独立 tab。
        label: t('settings.system.tabs.imageLibrary'),
        path: 'image-library',
        icon: Image24Regular,
        roles: ['primary'],
    },
    {
        // 人脸底库：从外侧主导航的「人脸识别」迁入。
        // 人脸库与图像底库是同类功能（都是「按账号隔离的本地底库」），
        // 分处主导航与设置中心两处会让入口位置失去一致性，故一并收进「底库」分组。
        // 同样按账号隔离，故不设 adminOnly。
        label: t('settings.system.tabs.faceLibrary'),
        path: 'face-library',
        icon: Person20Regular,
        roles: ['primary'],
    },
    {
        // 重识别库：与人脸底库同组、同口径（按账号隔离，不设 adminOnly）。
        //
        // 它存的不是「已登记的人」，而是「观测过的人」——每次观测一行，
        // 跨帧轨迹由这些行按 trackId 汇聚而来。所以这里的列表就是轨迹的原始数据：
        // 删掉一行，等于把那次观测从轨迹里移除。
        label: '重识别库',
        path: 'reid-library',
        icon: Fingerprint24Regular,
        roles: ['primary'],
    },
    {
        // 渠道管理：账号类渠道（Cline / Qoder / Trae / Gemini）的账号绑定、
        // 轮询、刷新、签到、模型拉取与单模型开关。
        //
        // 仅管理员：后端 /api/channels 整组是 admin-only（ApiChannelAuthController），
        // 且这里能看到全部账号的绑定台账与签到状态。普通账号不维护渠道，
        // 入口按角色隐藏，与「服务管理 / 路由」同一道门槛。
        label: t('settings.system.tabs.channels'),
        path: 'channels',
        icon: Cloud24Regular,
        roles: ['primary'],
        adminOnly: true,
    },
])

// 根据用户角色过滤菜单项
const filteredSidebarItems = computed(() => {    const userRole = authStore.user?.role || 'primary'
    return sidebarItems.value.filter(item => {
        if (item.adminOnly && !isAdmin()) return false
        return !item.roles || item.roles.includes(userRole)
    })
})

// 侧边栏快速过滤：按 tab 名称 / 分组名做**本地**过滤（不取数、不进 URL）。
// 只影响侧栏展示，不动 currentTabValue —— 过滤把当前 tab 藏起来时，
// 右侧内容保持原样，避免「搜一下把人踢到别的页」。
const sidebarFilter = ref('')

const visibleSidebarItems = computed(() => {
    const kw = sidebarFilter.value.trim().toLowerCase()
    if (!kw) return filteredSidebarItems.value
    return filteredSidebarItems.value.filter((item) => {
        const group = groupMap.value[item.path] || ''
        return item.label.toLowerCase().includes(kw) || group.toLowerCase().includes(kw)
    })
})

// 按分组组织侧边栏项
const groupedSidebarItems = computed(() => {
    const items = visibleSidebarItems.value
    const groupOrder = [
        t('settings.system.groups.general'),
        t('settings.system.groups.modelConfig'),
        t('settings.system.groups.personalization'),
        t('settings.system.groups.dataManagement'),
        t('settings.system.groups.library'),
        t('settings.system.groups.account'),
        t('settings.system.groups.system'),
        t('settings.system.groups.channels'),
    ]
    const groups: Record<string, typeof items> = {}
    for (const g of groupOrder) groups[g] = []
    for (const item of items) {
        const g = groupMap.value[item.path] || t('settings.system.groups.system')
        if (!groups[g]) groups[g] = []
        groups[g].push(item)
    }
    return groupOrder
        .filter(g => groups[g].length > 0)
        .map(g => ({ label: g, items: groups[g] }))
})

// 获取默认标签页
/**
 * 当前 tab 是否为「管理员专属」。
 *
 * <p>判据直接取自 sidebarItems 里声明的 {@code adminOnly}，而不是另写一份
 * tab 名单 —— 另写一份就会出现「侧边栏标了 adminOnly、模板忘了拦」这种漏。
 * 用普通函数而非 computed：{@code isAdmin()} 读的是模块级非响应式的角色缓存，
 * computed 会把首次求值结果永久缓存，登录态恢复晚于组件 setup 时管理员也会被误拦。
 *
 * @returns 当前 tab 仅管理员可见时为 true
 */
const isCurrentTabAdminOnly = () =>
    sidebarItems.value.some((item) => item.path === currentTabValue.value && item.adminOnly === true)

const getDefaultTabPath = () => {
    const userRole = authStore.user?.role || 'primary'
    const firstValidItem = filteredSidebarItems.value.find(item => {
        if (!item.roles || item.roles.includes(userRole)) {
            return item.path
        }
        return false
    })
    return firstValidItem?.path || 'general'
}

const currentTabValue = ref(getDefaultTabPath())

// providers tab 的数据：原实现把 <ModelsProviderList /> 当自取数组件用，但它其实
// 只吃 items/templates 两个 props，于是这个 tab 恒为空。这里按模型管理页同一接口
// （/api/providers + PROVIDER_TEMPLATES）取数，去掉已添加的模板，复用 mapProvider
// 保证与 /models 的字段口径一致（models[] / enabled 数量同源）。
const providerItems = ref<any[]>([])
const providerTemplates = ref<any[]>([])
const providerLoaded = ref(false)
let providerLoading = false

const loadProviderPanel = async () => {
    if (providerLoading) return
    providerLoading = true
    try {
        // 管理面板要看到全部模型行（含停用），与模型管理页同口径，显式取全量
        const body = await adminApi.get('/api/providers?enabled_only=0')
        const rawList = Array.isArray(body) ? body : body?.data || []
        const list = rawList.map(mapProvider)
        providerItems.value = list
        const added = new Set(list.map((p: any) => p.provider))
        providerTemplates.value = PROVIDER_TEMPLATES.filter((tpl: any) => !added.has(tpl.id))
        providerLoaded.value = true
    } catch (e) {
        console.warn('加载供应商面板失败:', e)
    } finally {
        providerLoading = false
    }
}

// 面板卡片的增删改/一键添加实际落在模型管理页，这里只做入口跳转
const gotoModels = () => router.push({ name: 'Models' })

/*
 * 右侧内容区宽度：宽表格类 tab（服务配置 / 令牌 / 供应商 / 模型指标）不吃满宽会挤成横向滚动条，
 * 这些页签放开 max-w 限制；其余页签跟随「设置 → 显示」的窄屏/满屏设置
 * （MainLayout 仅在满屏时注入 --content-max-width: none），窄屏保持原
 * md:max-w-220（55rem）居中阅读列，满屏撑满剩余空间。
 *
 * 宽屏支持：55rem 是笔记本上的舒适阅读宽度，但在 2K/4K 上会把整个设置项挤在中间一条，
 * 左侧文本列占满 560px 上限后右侧控件只剩很窄一点。所以默认值改成
 * `min(76rem, max(55rem, 62vw))` —— 窄屏仍是 55rem，宽屏按 62vw 跟着屏幕长，最多 76rem。
 * 注意这里必须用 var() 的 **回退值** 写法：满屏时 MainLayout 会把
 * --content-max-width 定义为 none，那时整条 max-width 失效 = 撑满，与原来一致。
 */
const WIDE_TABS = ['services', 'service-tokens', 'providers', 'model-metrics', 'channels', 'models', 'image-library']
const contentMaxWidthStyle = computed(() =>
    WIDE_TABS.includes(currentTabValue.value)
        ? {}
        : { maxWidth: 'var(--content-max-width, min(76rem, max(55rem, 62vw)))', marginLeft: 'auto', marginRight: 'auto' },
)

// Teleport 目标就绪标志：确保 #settings-sidebar-portal 已挂载到 DOM
const portalReady = ref(false)

// 整页工作台 tab（模型管理 / 图像库）：内容自己做滚动，外层不加 ScrollContainer 的 py-3 留白
const isFullHeightTab = computed(
    () => currentTabValue.value === 'models' || currentTabValue.value === 'image-library',
)

// 当前标签标题
const currentTabLabel = computed(() => {
    if (currentTabValue.value === 'service-tokens') return 'Key 台账'
    if (currentTabValue.value === 'channels') return t('settings.system.tabs.channels')
    if (currentTabValue.value === 'models') return t('settings.models.title')
    const item = filteredSidebarItems.value.find(i => i.path === currentTabValue.value)
    return item?.label || t('settings.system.settings')
})

// 点击侧边栏项
const handleItemClick = (path: string) => {
    // 如果是外部路由（以/开头），直接跳转
    if (path.startsWith('/')) {
        router.push(path)
        return
    }
    currentTabValue.value = path
    router.replace({ name: 'SystemSettings', params: { tab: path } })
}

// 返回应用
const goBack = () => {
    router.replace({ name: 'Chat', params: { sessionId: 'new-session' } })
}

/**
 * 模板里确有分支的页签兜底清单（服务配置 / Key 台账 / 模型 / 渠道等）。
 *
 * 这些页签现已全部列入侧栏（sidebarItems）；本清单保留作 KNOWN_TAB_PATHS 的
 * 兜底 —— 直接访问 /setting/<tab> 时，即使对应侧栏项被角色过滤掉，也不会被
 * 当成未知页签退回默认页。必须与模板里 `currentTabValue === '...'` 的取值
 * 保持同一份清单，否则会被当成未知页签。
 */
const EXTRA_TABS = [
    'services', 'service-tokens', 'models', 'model-metrics', 'providers', 'channels',
]

/**
 * 旧口径 / 手写 URL 的别名。
 *
 * <p>典型症状：直接访问 <code>/setting/groups</code> 时模板里没有任何分支命中，
 * 右侧只剩「系统设置 · 设置」标题，看起来像空壳。真实页签是 <code>session-groups</code>。</p>
 */
const TAB_ALIASES: Record<string, string> = {
    groups: 'session-groups',
    group: 'session-groups',
    'session-group': 'session-groups',
    archive: 'session-archived',
    archived: 'session-archived',
    skills: 'skills-source',
    face: 'face-config',
    reid: 'reid-config',
    'image-search': 'image-search-config',
    ocr: 'ocr-config',
    detect: 'detect-config',
    paper: 'paper-config',
    rag: 'rag-config',
    audio: 'audio-config',
    layout: 'layout-config',
    menu: 'menu-manage',
}

const KNOWN_TAB_PATHS = computed(() => new Set<string>([
    ...sidebarItems.value.map((item) => item.path),
    ...EXTRA_TABS,
]))

/**
 * 把 URL 里的 tab 归一成模板真有的页签。
 *
 * <p>未知页签不留在原地渲染空壳，而是退回默认页签并改写 URL —— 空面板无法提示用户
 * 该页签不存在，落到「通用设置」至少是可用的。</p>
 *
 * @param raw URL 上的 tab 参数
 * @returns tab 归一结果；redirected=true 表示需要改写路由
 */
const resolveTab = (raw?: string | null): { tab: string; redirected: boolean } => {
    const tab = String(raw ?? '').trim()
    if (!tab) return { tab: getDefaultTabPath(), redirected: true }
    if (TAB_ALIASES[tab]) return { tab: TAB_ALIASES[tab], redirected: true }
    if (KNOWN_TAB_PATHS.value.has(tab)) return { tab, redirected: false }
    return { tab: getDefaultTabPath(), redirected: true }
}

// 监听路由参数变化（含直接改 URL / 浏览器前进后退）
watch(() => route.params.tab, (newPath) => {
    const tabPath = Array.isArray(newPath) ? newPath[0] : (newPath as string)
    const { tab, redirected } = resolveTab(tabPath)
    if (tab !== currentTabValue.value) {
        currentTabValue.value = tab
    }
    // 别名/未知页签改写成有效 URL；resolveTab 对有效值返回 false，不会自我循环
    if (redirected) router.replace({ name: 'SystemSettings', params: { tab } })
})


// 进入 providers tab 才拉供应商面板数据（该 tab 数据与设置主表无关，懒加载）
watch(currentTabValue, (v) => {
    if (v === 'providers') loadProviderPanel()
}, { immediate: true })

onMounted(() => {
    const raw = Array.isArray(route.params.tab) ? route.params.tab[0] : (route.params.tab as string | undefined)
    const resolved = resolveTab(raw)
    currentTabValue.value = resolved.tab
    if (resolved.redirected) {
        // 未知/别名页签统一改写 URL，避免停在空壳上
        router.replace({ name: 'SystemSettings', params: { tab: resolved.tab } })
    }
    // 等待 DOM 提交完成后再启用 Teleport，避免刷新时目标尚未插入 document
    nextTick(() => {
        portalReady.value = !!document.getElementById('settings-sidebar-portal')
    })
})
</script>

<style scoped>
.settings-back-button {
    width: 100%;
    border: 0;
    background: transparent;
    text-align: left;
}

.settings-back-button:focus-visible {
    outline: 2px solid var(--brand-500);
    outline-offset: 2px;
}

.settings-nav-group + .settings-nav-group {
    margin-top: 0.75rem;
    padding-top: 0.625rem;
    border-top: 1px solid var(--border-subtle);
}

.settings-nav-group__label {
    padding: 0.5rem 1rem 0.375rem;
    color: var(--text-tertiary);
    font-size: 0.6875rem;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
}

.settings-nav-group__items {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    padding: 0 0.5rem;
}

.settings-nav-item {
    display: flex;
    width: 100%;
    align-items: center;
    gap: 0.625rem;
    border: 0;
    border-radius: var(--radius-md);
    padding: 0.375rem 0.625rem;
    background: transparent;
    color: var(--text-secondary);
    text-align: left;
    cursor: pointer;
    transition: background-color 160ms var(--ease-out), color 160ms var(--ease-out);
}

.settings-nav-item:hover,
.settings-nav-item.is-active {
    background: var(--bg-fill);
    color: var(--text-primary);
}

.settings-nav-item.is-active {
    box-shadow: inset 2px 0 0 var(--brand-500);
}

.settings-nav-item:focus-visible {
    outline: 2px solid var(--brand-500);
    outline-offset: 2px;
}

/* 图像库 tab：三栏工作台（分组栏 / 台账-画布 / 检查器）需要一整块确定高度，
 * 否则三栏的 height:100% 会退化成内容高、各自滚动也失效。留白交给页面自己，
 * 这里只负责撑满。 */
.library-tab-host {
    height: 100%;
    min-height: 0;
}

/* 模型管理 tab：ModelsPage 是双栏工作台，需要一整块确定高度才能让左右各自滚动 */
.models-tab-host {
    height: 100%;
    min-height: 0;
}

/*
 * 渠道管理 tab：同上。ChannelManagementPage 自身是「左渠道栏 + 右详情」的双栏
 * 工作台（内部各自滚动，靠 height:100% 撑满）；这里必须给出确定高度，
 * 否则 height:100% 退化成内容高，页面长不到窗口底部、也不再随窗口自适应。
 * 左右留白对齐其它页签的 p-4，只把竖直方向的留白留给页面自己。
 *
 * 外层 frame 是 adminOnly 守卫包出来的容器（守卫分支与 channels-tab-host 是兄弟）。
 * 它同样必须有确定高度：channels-tab-host 的 height:100% 是相对 frame 计算的，
 * frame 若是「内容高」，100% 就塌成内容高 —— 表现为加载中两栏很矮、数据到了才
 * 跟着内容撑开，且容器恒等于内容高、overflow-y:auto 永不触发 = 两栏没有滚动条。
 * 实测（AI 设置页 /setting/channels）：未给高度 .chm=137px；补 height:100% 后
 * .chm=816px、左栏出现滚动条、加载全程高度恒定，不再「先矮后满」。
 */
.channels-tab-frame {
    height: 100%;
    min-height: 0;
}
.channels-tab-host {
    height: 100%;
    min-height: 0;
    padding: 0 16px 16px;
    box-sizing: border-box;
}

/* 管理员专属 tab 对非管理员展示的拒绝态：占满可用高度，居中说明 */
.admin-only-denied {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 320px;
}

.admin-only-desc {
    margin: 6px 0 0;
    font-size: 13px;
    color: var(--el-text-color-secondary, #909399);
}
</style>
