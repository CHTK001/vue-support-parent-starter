<template>
  <div class="turn-wrapper last:min-h-[60vh]" :class="{ 'turn-wrapper--last': isLast, 'animate-in': animateIn }"
    :data-message-id="turn.user?.id">
    <!-- ============================================ -->
    <!-- User 部分 -->
    <!-- ============================================ -->
    <div v-if="turn.user" class="user-section">
      <!-- 用户头像（与助手侧同构：小头像 + 名称，整体右对齐） -->
      <div class="user-header">
        <span v-if="userDisplayName" class="user-header__name">{{ userDisplayName }}</span>
        <Avatar class="w-6 h-6 ml-2.5" type="user" :round="true"
          :src="authStore.user?.avatarUrl" :name="userDisplayName" />
      </div>
      <div class="message-item__wrapper">
        <div class="message-item__card message-item--hover" :title="userTime.full">
          <!-- 用户文本 -->
          <div class="message-item__text break-all whitespace-pre-wrap">
            <template v-if="isSystemMessage">
              <div class="system-message-header">
                <el-icon size="14" class="system-message-icon">
                  <Alert16Regular />
                </el-icon>
                <span class="system-message-label">{{ systemMessageLabel }}</span>
              </div>
              <div class="system-message-divider" />
              <div class="system-message-body">
                <span v-html="userContent"></span>
              </div>
            </template>
            <span v-else v-html="renderSkillBadges(userContent)"></span>
          </div>
        </div>
        <!-- 知识库 -->
        <div class="knowledge-base flex flex-wrap gap-2 mt-3 ml-auto"
          v-if="turn.user.contents?.[0]?.metadata?.referencedKbs?.length > 0">
          <div v-for="kb in turn.user.contents?.[0]?.metadata?.referencedKbs" :key="kb.id">
            <div
              class="knowledge-base-item rounded-md px-2 py-1 bg-gray-100 dark:bg-gray-800/50 text-gray-500 dark:text-gray-400 text-xs flex items-center gap-1">
              <MenuBookOutlined class="w-4 h-4" />
              {{ kb.name }}
            </div>
          </div>
        </div>
        <!-- 文件列表 -->
        <div class="file-list flex flex-wrap gap-2 mt-3 ml-auto"
          v-if="(turn.user.contents?.[0]?.files?.length ?? 0) > 0">
          <FileItem v-for="file, index in turn.user.contents?.[0]?.files" :key="file.id" :name="file.displayName"
            :type="file.fileType" :ext="file.fileExtension" :size="file.fileSize" :preview-url="file.previewUrl"
            :clickable="file.fileType === 'image'" @click="handleImageClick(Number(index))"></FileItem>
        </div>
        <!-- 用户操作按钮 -->
        <MessageActions :is-assistant="false" :is-last="false" :allow-generate="allowGenerate"
          :time-full="userTime.full" :time-friendly="userTime.firendly"
          @copy="emit('copy', turn.user)" @generate="emit('generate', turn.user)" @edit="emit('edit', turn.user)"
          @delete="emit('delete', turn.user)" @fork="emit('fork', turn.user)" />
      </div>
    </div>

    <!-- ============================================ -->
    <!-- Assistant 部分（有回复时） -->
    <!-- ============================================ -->
    <template v-if="activeAssistant">
      <div class="assistant-section">
        <div class="text-xs text-gray-400 mb-3">
          <div class="flex items-center">
            <div class="mr-5 flex items-center">
              <Avatar class="w-6 h-6 mr-2.5 relative top-0" :src="characterAvatar || modelAvatarPath" :round="false"
                type="assistant" :name="displayName"></Avatar>
              <span class="text-[1.3em] text-gray-700 dark:text-gray-300 font-medium leading-tight mr-2">{{
                displayName }}</span>
              <span v-if="currentModelName && currentModelName !== 'unknown' && currentModelName !== displayName" class="text-[1em] text-gray-400 mt-0.5">{{
                currentModelName }}</span>
            </div>
            <!--
              实际应答供应商提示。modelName 只说明「选了哪个模型」，不说明「请求发给了谁」——
              两者在同名模型下会分叉（选了 A 家的模型，命中 B 家的接口），
              而上游的配额/订阅类报错（周卡、套餐过期）就是这么冒出来的。
              把 provider / model / baseUrl 显示出来，一眼就能判断是不是走错了家。
            -->
            <div v-if="routeTip" class="turn-route-tip" :class="{ 'turn-route-tip--unresolved': !routeTip.resolved }"
              :title="routeTip.title">
              <el-icon class="turn-route-tip__icon">
                <InfoFilled />
              </el-icon>
              <span>{{ routeTip.text }}</span>
            </div>
          </div>
        </div>
        <div class="message-item__card message-item--hover" :title="assistantTime.full">
          <!--
            「执行过程」折叠摘要条已按用户要求下线（2026-10-09）：
            工具/思考/检索过程行**直接放出**，进回合即见每一步，不再需要点开。
          -->
          <!-- 展示分组：content / think / tool（过程行始终展示） -->
          <ProcessTimeline
            v-if="timelineItems.length"
            :items="timelineItems"
            :is-streaming="streamingState.isStreaming"
            :collapsible-content="collapsibleContent"
            @click="handleClick"
            @abort="emit('abort')" />

          <!--
            首字未返回时的思考占位：随机文案（会话管理可配）+ 三点/呼吸动画。
            不让 AI 气泡在等首字时是一块空白 —— 本机实测等待 5～50s，
            空白会被读成「卡死了」。首字一到即由正文顶替（见 showThinkingPlaceholder）。
          -->
          <ThinkingPlaceholder
            v-if="showThinkingPlaceholder"
            class="mt-3"
            :show-stop="isLast"
            @stop="emit('abort')" />

          <!--
            Agent 产出图片就地预览：正文/工具调用里提到的工作区图片文件，
            真实存在就渲染缩略图（幻觉路径静默跳过）。
            传本轮全部版本——图片是 agent 的真实产物，不随文本版本切换丢失。
            见 MessageOutputImages.vue（鹈鹕骑车缺陷 2026-10-09）。
          -->
          <MessageOutputImages v-if="sessionId && turn.assistants?.length" :session-id="sessionId"
            :messages="turn.assistants" />

          <!--
            Agent 产出 HTML 设计稿就地渲染（openchamber_render 的会话内形态）：
            正文/工具调用里提到的工作区 .html 文件，真实存在就用 srcdoc 沙箱内联
            渲染成可交互预览卡（openchamber_design 的产出落工作区后由此展示），
            支持刷新与放大预览；幻觉路径静默跳过。见 MessageOutputHtml.vue。
          -->
          <MessageOutputHtml v-if="sessionId && turn.assistants?.length" :session-id="sessionId"
            :messages="turn.assistants" />

          <!--
            模型直接产出的内联 SVG：正文里出现完整 <svg>…</svg> 时就地渲染成
            沙箱预览卡（ReSvgPreview 双层净化）；无完整 SVG 静默跳过。
          -->
          <MessageOutputSvg v-if="turn.assistants?.length" :messages="turn.assistants" />

          <!--
            执行计时徽标已并入下方「工作中」状态行的右侧（见本组件流式区块）。
            原先是内容区居中的独立徽标，与左下角的「工作中」分成两处，
            同一个数字和状态文字被拆到对角，读起来像两件事。
          -->

          <!-- 计划批准卡片（plan_exit 人工确认）；已决的不再要求决策 -->
          <PlanApprovalCard
            v-if="confirmationRequest && !confirmationResolved"
            :request="confirmationRequest"
            @decision="handleConfirmationDecision"
          />
          <!-- 已决终态：一行说明，避免卡片在批准后仍挂着「批准并执行」按钮 -->
          <div v-else-if="confirmationResolved" class="plan-approval-resolved"
            :class="`plan-approval-resolved--${confirmationResolved}`">
            <el-icon size="14">
              <CircleCheckFilled v-if="confirmationResolved === 'approved'" />
              <CircleCloseFilled v-else />
            </el-icon>
            <span>{{ confirmationResolved === 'approved' ? t('chat.turn.planApproved') : t('chat.turn.planRejected') }}</span>
          </div>

          <!--
            执行日志（agentscope 全量 trace 控制台）已按用户要求下线：
            每个工具调用改为**单独一行、可展开、默认折叠**（见 ProcessTimeline -> MessageToolCalls，
            参数/结果与详情弹窗同源）。需要保留的只有「工具调用」这类可交互记录，
            纯文本 trace（thinking/轮次/用量）不再整块倾倒给用户。
          -->

          <!--
            错误/超时提示：附「重试一次」按钮（仅最后一轮显示，与 MessageActions 的
            重新生成同门槛）+「复制错误详情」小按钮（报障/排查方便）。
            点击重试走既有 regenerate 链路（清掉本轮失败回答 → 重新流式）；
            按钮带防抖与加载态（retrying），避免快速双击触发两次清场/请求。
            错误详情按内容分类：无可用 ChatClient 时提示更换模型（该场景重试大概率
            同样失败，不鼓励盲目点重试）；纯超时/其它类只给重试入口。
          -->
          <ReAlert v-if="assistantMetadata?.finishReason === 'error'" :title="t('chat.turn.apiError')" type="error" :closable="false">
            <div>{{ safeErrorDetail }}</div>
            <div class="mt-1 text-xs opacity-80">
              {{ t(errorHintKey) }}
            </div>
            <div v-if="isLast" class="mt-2 flex items-center gap-2">
              <ReButton v-if="errorKind === 'no-client'" size="small" type="primary" plain
                :disabled="streamingState.isStreaming" @click="emit('switchModel')">
                {{ t('chat.turn.errorSwitchModel') }}
              </ReButton>
              <template v-else-if="errorKind === 'rate-limited' || errorKind === 'balance'">
                <ReButton size="small" type="primary" plain :loading="retrying"
                  :disabled="retrying || streamingState.isStreaming" @click="handleRetry">
                  {{ retrying ? t('chat.turn.retryPending') : t('chat.turn.errorRetryLater') }}
                </ReButton>
                <ReButton size="small" plain :disabled="streamingState.isStreaming" @click="emit('switchModel')">
                  {{ t('chat.turn.errorSwitchModelHint') }}
                </ReButton>
              </template>
              <ReButton v-else-if="errorKind === 'auth'" size="small" type="primary" plain
                :disabled="streamingState.isStreaming" @click="openModelManage">
                {{ t('chat.turn.errorOpenModelManage') }}
              </ReButton>
              <ReButton v-else size="small" type="primary" plain :loading="retrying"
                :disabled="retrying || streamingState.isStreaming" @click="handleRetry">
                {{ retrying ? t('chat.turn.retryPending') : (errorKind === 'network' ? t('chat.turn.errorRetryLater') : t('chat.turn.retryReply')) }}
              </ReButton>
              <ReButton size="small" text @click="copyErrorDetail">
                {{ t('chat.turn.errorCopyDetail') }}
              </ReButton>
            </div>
          </ReAlert>

          <!-- 超时提示 -->
          <ReAlert v-if="assistantMetadata?.finishReason === 'timeout'" :title="t('chat.turn.requestTimeout')" type="warning" :closable="false">
            <div>{{ assistantMetadata.errorDetail || t('chat.turn.serverNoResponse') }}</div>
            <div v-if="isLast" class="mt-2 flex items-center gap-2">
              <ReButton size="small" type="primary" plain :loading="retrying"
                :disabled="retrying || streamingState.isStreaming" @click="handleRetry">
                {{ retrying ? t('chat.turn.retryPending') : t('chat.turn.retryReply') }}
              </ReButton>
              <ReButton size="small" text @click="copyErrorDetail">
                {{ t('chat.turn.errorCopyDetail') }}
              </ReButton>
            </div>
          </ReAlert>

          <!-- 用户终止提示 -->
          <div v-if="assistantMetadata?.finishReason === 'user_cancel'"
            class="mt-2 text-sm text-gray-400 dark:text-gray-500">
            {{ t('chat.turn.manuallyTerminated') }}
          </div>

          <!-- 继续执行按钮 -->
          <template v-if="assistantMetadata && !streamingState.isStreaming">
            <div v-if="assistantMetadata.finishReason === 'max_iterations_reached'" class="max-iterations-notice mt-3">
              <ReAlert type="warning" :closable="false">
                <template #title>
                  <span>{{ t('chat.turn.maxIterationsReached') }}</span>
                </template>
                <div v-if="isLast" class="flex items-center gap-3 mt-2">
                  <ReButton type="primary" @click="emit('continue', activeAssistant)">
                    {{ t('chat.turn.continueExecution') }}
                  </ReButton>
                </div>
              </ReAlert>
            </div>
            <div v-if="assistantMetadata.finishReason === 'rate_limited'" class="max-iterations-notice mt-3">
              <ReAlert type="warning" :closable="false">
                <template #title>
                  <span>{{ safeErrorDetail }}</span>
                </template>
                <div v-if="isLast" class="flex items-center gap-3 mt-2">
                  <ReButton type="primary" @click="emit('continue', activeAssistant)">
                    {{ t('chat.turn.continueExecution') }}
                  </ReButton>
                </div>
              </ReAlert>
            </div>
          </template>
          <!-- 流式期间：三点动画 + 工作中状态 + 实时耗时（同一行，耗时在状态文字右侧） -->
          <div v-if="streamingState.isStreaming" class="mt-3 flex items-center gap-2 text-xs text-gray-400">
            <!-- 三点动画 -->
            <div class="typing-indicator">
              <span></span>
              <span></span>
              <span></span>
            </div>
            <template v-if="assistantMetadata?.retryInfo">
              <span class="text-amber-500 dark:text-amber-400">{{ assistantMetadata.retryInfo.message }}</span>
            </template>
            <template v-else>
              <span>{{ t('chat.turn.working') }}</span>
            </template>
            <!-- 实时耗时：贴在状态文字右侧，与状态同属一行（用户要求整体显示在「工作中」右侧） -->
            <span v-if="elapsedPillText" class="exec-timer__pill ml-0.5" role="timer"
              :aria-label="t('chat.turn.working')">{{ elapsedPillText }}</span>
          </div>

          <!-- Token 消耗 -->
          <div v-if="tokenUsage && !streamingState.isStreaming" class="token-usage-section mt-2 flex">
            <div class="flex items-center gap-3 text-xs text-gray-400">
              <el-icon size="13" class="text-gray-400">
                <InsightsTwotone />
              </el-icon>
              <span class="text-gray-500">Tokens:</span>
              <span class="token-item">
                <span class="text-gray-400 dark:text-gray-300 text-xs">Prompt</span>&nbsp;<span
                  class="text-gray-500 dark:text-gray-300">{{ formatTokenNumber(tokenUsage.promptTokens) }}</span>
              </span>
              <span class="token-item">
                <span class="text-gray-400 dark:text-gray-300">Completion</span>&nbsp;<span
                  class="text-gray-500 dark:text-gray-300">{{ formatTokenNumber(tokenUsage.completionTokens) }}</span>
              </span>
              <span class="token-item">
                <span class="text-gray-400 dark:text-gray-300">Total</span>&nbsp;<span
                  class="text-gray-500 dark:text-gray-300">{{
                    formatTokenNumber(tokenUsage.totalTokens) }}</span>
              </span>
            </div>
          </div>
        </div>

        <!-- 文件变更摘要 -->
        <FileChangesBar v-if="!streamingState.isStreaming && fileChanges.length > 0" :changes="fileChanges"
          @open-diff="openDiffDialog" />

        <!-- 模型签名行（用户需求 2026-11-07 参考图底部）：✦ 模型名，小字弱化。
             仅在非流式且有模型名时显示；displayName 是角色名，这里要的是真模型。 -->
        <div v-if="!streamingState.isStreaming && currentModelName && currentModelName !== 'unknown'"
          class="turn-model-signature">
          <svg class="turn-model-signature__icon" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
            <path d="M8 1l1.8 4.6L14.5 7l-4.7 1.4L8 13l-1.8-4.6L1.5 7l4.7-1.4z" fill="currentColor" />
          </svg>
          <span>{{ currentModelName }}</span>
        </div>

        <!-- 操作按钮（含版本切换 / 从此处回退 / 从此处分叉） -->
        <MessageActions v-if="!streamingState.isStreaming" :is-assistant="true" :is-last="isLast"
          :allow-generate="false"
          :time-full="assistantTime.full" :time-friendly="assistantTime.firendly" :duration-text="durationText"
          @copy="emit('copy', activeAssistant)" @regenerate="emit('regenerate', activeAssistant)"
          @edit="emit('edit', activeAssistant)"
          @delete="emit('delete', activeAssistant)"
          @rewind="activeAssistant && emit('rewind', activeAssistant)" />
      </div>
    </template>

    <!-- 图片预览 -->
    <el-image-viewer v-if="showImageViewer" v-model:visible="showImageViewer" :url-list="previewList"
      :initial-index="currentPreViewIndex" @close="showImageViewer = false" :teleported="true" />

    <!-- 文件变更 Diff 弹窗 -->
    <FileDiffDialog v-model="diffDialogVisible" :entry="activeDiffEntry" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch, nextTick, inject, onMounted } from "vue";
import { ElAlert, ElIcon, ElImageViewer, ElButton } from "element-plus";
import { useI18n } from "vue-i18n";
import { useRouter } from "vue-router";
import { InsightsTwotone, MenuBookOutlined, CodeOutlined } from "@vicons/material";
import { Alert16Regular, BrainCircuit20Regular, Wrench24Filled, ChevronDown12Regular, GlobeShield20Regular } from "@vicons/fluent";
// 计划已决终态图标走 Element Plus，与卡片按钮同源（vicons/fluent 无 CircleCheck20Regular）
import { CircleCheckFilled, CircleCloseFilled } from "@element-plus/icons-vue";
import { Loading, Bottom, Top, Box, InfoFilled } from "@element-plus/icons-vue";
import { FileItem, Avatar } from "../ui";
import { formatTime } from '../../utils';
import { getCurrentTurns, groupContentsForDisplay, flattenContentsForTimeline, type DisplayGroup, type DisplayItem, type Message } from '@/utils/messageUtils';
import { getToolConfig, getToolIcon, resolveToolName as _resolveToolName, getArgsText, countSteps, DEFAULT_CONFIG, type ToolCall } from '@/utils/toolDisplay';
import { getModelDisplayName, getModelAvatarPath } from '@/utils/modelUtils';
import { usePopup } from "../../composables/usePopup";
import MessageToolCalls from './message-item/MessageToolCalls.vue';
import ProcessTimeline from './message-item/ProcessTimeline.vue';
import ThinkingPlaceholder from './message-item/ThinkingPlaceholder.vue';
import MessageOutputImages from './message-item/MessageOutputImages.vue';
import MessageOutputHtml from './message-item/MessageOutputHtml.vue';
import MessageOutputSvg from './message-item/MessageOutputSvg.vue';
import MessageActions from './message-item/MessageActions.vue';
import FileChangesBar from './message-item/FileChangesBar.vue';
import FileDiffDialog from './message-item/FileDiffDialog.vue';
import PlanApprovalCard from './message-item/PlanApprovalCard.vue';
import { useFileChanges, type FileChangeEntry } from '@/composables/useFileChanges';
import { useAuthStore } from '@/stores/auth';
import { apiService } from '@/services/ApiService';
import { resolveCollapseLastReply } from '@/services/modules/message.api';
import { ReAlert } from '@repo/ui/re-kit';
import ReButton from '@repo/ui/re-button';

const { toast } = usePopup();
const { t } = useI18n();
const router = useRouter();
const authStore = useAuthStore();

/**
 * 鉴权类失败的下一步：去模型管理核对该渠道密钥（路由名 Models，与 main.js 同源）。
 * 跳转失败（如嵌入页无此路由）时静默吞，错误卡仍保留复制详情兜底。
 */
function openModelManage(): void {
  void router.push({ name: 'Models' }).catch(() => { /* 无模型管理路由时不打断聊天 */ });
}

// 读取缓存（含 in-flight 去重）复用 message.api.ts 里 initial_load_turns 的同源共享缓存：
// 会话切换时多个回合实例会连续读同一份 session 配置，共享的 Promise 保证一个页面生命周期
// 只请求一次；设置页保存后会调缓存失效（invalidateCollapseLastReplyCache），无需在此重复缓存。

/**
 * 「最后一条回复默认折叠」开关：来自 session 分组的会话配置（与设置页里显示的是同一份值）。
 *
 * <p>默认 false＝一直展开全文；开启后最新一轮回复的正文默认只占一行，
 * 悬停出左侧折叠箭头、点击展开全文（见 ProcessTimeline 的 collapsible-content）。
 * 读取失败时回落默认值「一直展开」，不因一次配置请求失败让正文被迫折叠。</p>
 */
const collapseLastReply = ref(false)

/**
 * 一次性把「最后一条回复默认折叠」开关拉进状态（复用共享缓存，多个回合实例共享同一次请求）。
 *
 * 用户可能直接进会话页、根本没打开过设置页；只在设置页里灌数据的话，他自己配的折叠开关
 * 要等下次进设置才生效（设置页保存会调缓存失效，自然重读）。读不到也不报错（回落默认值「一直展开」）。
 */
function ensureCollapseLastReplyLoaded(): Promise<boolean> {
  return resolveCollapseLastReply(apiService).then((value) => {
    collapseLastReply.value = value;
    return value;
  });
}

/** 把折叠开关接给 ProcessTimeline：按值决定最后一条回复是否默认收成一行。 */
const collapsibleContent = computed(() => collapseLastReply.value)

/**
 * 当前登录用户的展示名：优先昵称，退回用户名；都缺时返回空串（模板据此不渲染名字）。
 */
const userDisplayName = computed(
  () => authStore.user?.nickname || authStore.user?.username || '',
);

const props = defineProps<{
  turn: { user: Message; assistants: Message[] };
  isLast: boolean;
  allowGenerate: boolean;
  characterName?: string;
  characterAvatar?: string;
  animateIn?: boolean;
  /** 会话 ID：用于把消息里提到的工作区图片文件渲染成缩略图（raw-file 取回） */
  sessionId?: string;
}>();

const emit = defineEmits<{
  delete: [message: Message]
  edit: [message: Message]
  copy: [message: Message]
  generate: [message: Message]
  regenerate: [message: Message]
  continue: [message: Message]
  /** 从此处回退：删除本轮及之后的全部消息 */
  rewind: [message: Message]
  /** 从此处分叉：把截至本轮的消息复制成新会话 */
  fork: [message: Message]
  /** 终止本轮执行：运行中工具行展开后的「停止」（需求 7/8） */
  abort: []
  /** 无可用 ChatClient 时直达模型选择浮层：由 ChatPanel 转发为输入区信号，不在此盲目重试 */
  switchModel: []
  resumeConfirmation: [payload: { replyId: string; confirmed: boolean; items: any[]; mode?: 'once' | 'always'; feedback?: string }]
}>();

// ============================================
// 内部状态
// ============================================
const showImageViewer = ref(false);
const currentPreViewIndex = ref(0);
const expandedGroups = ref<Set<string>>(new Set());

// 从 ChatPanel 注入锁定滚动方法，展开分组时调用
const lockScrollAnchor = inject<() => void>('lockScrollAnchor', () => { });

// 激活分组内容区 ref，用于自动滚动
const activeBodyRef = ref<HTMLElement | null>(null);
// 标记用户是否手动滚动了
let userScrolledAway = false;

// ref 绑定函数
const setActiveBodyRef = (el: Element | { $el: HTMLElement } | null) => {
  activeBodyRef.value = (el as any)?.$el || (el as HTMLElement) || null;
};

// 用户滚动检测：距底部超过 40px 视为手动滚动
const onActiveBodyScroll = (e: Event) => {
  const el = e.target as HTMLElement;
  const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 40;
  userScrolledAway = !atBottom;
};

const toggleGroup = (groupId: string) => {
  const set = expandedGroups.value;
  if (set.has(groupId)) {
    set.delete(groupId);
  } else {
    set.add(groupId);
    if (groupId !== 'last-active') {
      lockScrollAnchor()
    }
  }
};

const isGroupExpanded = (groupId: string): boolean => {
  return expandedGroups.value.has(groupId);
};

// ============================================
// 当前回复
// ============================================
/**
 * 一轮只展示一条回复。历史会话里可能残留同 parentId 的多条 assistant
 * （多版本时代的数据），currentVersionId 仍能定位到用户当时选中的那条；
 * 定位不到就退回最后一条，避免渲染空白。
 */
const activeAssistant = computed(() => {
  const user = props.turn.user;
  const activeId = user?.currentVersionId;
  if (activeId) return props.turn.assistants.find((a) => a.id === activeId);
  return props.turn.assistants[props.turn.assistants.length - 1];
});

// ============================================
// 展示计算
// ============================================
const turnsCache = computed(() => {
  if (!activeAssistant.value) return [];
  return getCurrentTurns(activeAssistant.value);
});

const displayGroups = computed<DisplayGroup[]>(() => {
  return groupContentsForDisplay(turnsCache.value);
});

/**
 * 步骤时间线：按发生顺序拍平 search/think/content/tool，
 * 用于把中间叙述与思考、工具调用交织展示。
 */
const timelineItems = computed<DisplayItem[]>(() => {
  const items = flattenContentsForTimeline(turnsCache.value);
  // 失败轮的落库内容形如 "[error] <原始错误>"，只用于排障；错误详情已由
  // safeErrorDetail 脱敏后在错误卡片展示，正文行不再重复渲染原始错误（可能含实现细节）。
  if (assistantMetadata.value?.finishReason !== 'error') return items;
  return items.filter((it) => !(it.type === 'content' && String(it.content || '').startsWith('[error] ')));
});

/**
 * 正文是否已经有字了（= 首字到了没）。
 *
 * <p>只认 content 正文：思考行/工具行不算「回复」——它们出现时正文往往仍是空的，
 * 占位继续显示才符合读感（「在想」→ 还在想下一句）。</p>
 */
const hasReplyText = computed(() => {
  const msg = activeAssistant.value;
  if (!msg) return false;
  return (msg.contents || []).some((c: any) => String(c?.content || '').trim().length > 0);
});

/**
 * 是否显示「AI 正在思考…」占位：正在流式，且正文一个字都还没有。
 *
 * <p>首字一到 hasReplyText 变 true，占位立刻卸载、由正文顶替，
 * 不会出现「占位和正文同时挂在气泡里」的怪状态。</p>
 */
const showThinkingPlaceholder = computed(
  () => streamingState.value.isStreaming && !hasReplyText.value,
);

// ============================================
// 执行日志（agentscope trace）
// ============================================
const traceExpanded = ref(false);
const allTraceLog = computed(() => {
  const out: any[] = [];
  const msg = activeAssistant.value;
  if (!msg) return out;
  for (const c of msg.contents || []) {
    if (Array.isArray(c.traceLog)) out.push(...c.traceLog);
  }
  return out;
});
// 计划批准请求（plan_exit）：从助手内容 metadata 读取
const confirmationRequest = computed<{ replyId: string; items: any[] } | null>(() => {
  const msg = activeAssistant.value;
  if (!msg) return null;
  for (const c of msg.contents || []) {
    const req = c?.metadata?.confirmationRequest;
    if (req && req.replyId) return req;
  }
  return null;
});

const handleConfirmationDecision = (payload: { replyId: string; confirmed: boolean; mode?: 'once' | 'always'; feedback?: string }) => {
  // 立即回填本地终态：动作条与计划卡片都据此收起，不必等下一次拉取。
  // 真实终态仍以后端持久化的 status 为准，恢复失败时下次拉取会纠正回来。
  const req: any = confirmationRequest.value;
  if (req) {
    req.status = payload.confirmed ? 'approved' : 'rejected';
  }
  emit('resumeConfirmation', {
    replyId: payload.replyId,
    confirmed: payload.confirmed,
    items: confirmationRequest.value?.items || [],
    mode: payload.mode,
    feedback: payload.feedback,
  });
};

const formatTraceTime = (ts: number): string => {
  if (!ts) return "";
  const d = new Date(ts);
  const p = (n: number) => n.toString().padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};
const traceKindLabel = (kind: string): string => {
  const map: Record<string, string> = {
    agent_start: "启动",
    agent_end: "结束",
    turn: "轮次",
    thinking: "思考",
    text: "输出",
    tool_call: "工具",
    tool_args: "参数",
    tool_result: "结果",
    usage: "用量",
    hint: "提示",
    edge: "等待",
  };
  return map[kind] || kind || "";
};

/**
 * 待确认的计划是否已经决定过。
 *
 * PlanApprovalCard 只在内部记住「点过按钮」，父级回填的终态（status）它不看，
 * 于是批准后计划卡片仍然显示「批准并执行」。这里统一在回合层拦截：
 * 已决（approved/rejected）的不再渲染待办卡片，换成一行终态提示。
 */
const confirmationResolved = computed(() => {
  const st = (confirmationRequest.value as any)?.status;
  return st === 'approved' || st === 'rejected' ? st : null;
});

// 文件变更记录
const { fileChanges } = useFileChanges(turnsCache);

// 「回合级执行摘要（阶段序列）」已随执行过程折叠条一起下线（2026-10-09 用户要求），
// deriveTurnPhases 不再被回合组件消费。
const diffDialogVisible = ref(false);
const activeDiffEntry = ref<FileChangeEntry | null>(null);

const openDiffDialog = (entry: FileChangeEntry) => {
  activeDiffEntry.value = entry;
  diffDialogVisible.value = true;
};

// 激活分组内容更新时自动滚动到底部（用户手动滚动后不干扰）
watch(turnsCache, () => {
  if (!streamingState.value.isStreaming) return;
  nextTick(() => {
    const el = activeBodyRef.value;
    if (!el || userScrolledAway) return;
    el.scrollTop = el.scrollHeight;
  });
}, { deep: true });

onMounted(async () => {
  // 首次挂载拉取一次折叠开关；配置在会话切换后通常不变，设置页保存后会调缓存失效，
  // 下次渲染（新实例）会重新读到更新后的值。
  await ensureCollapseLastReplyLoaded()
})

// 流式过程中最后一组且需折叠为标题行
const isLastActiveGroup = computed(() => {
  if (!streamingState.value.isStreaming) return null;
  const groups = displayGroups.value;
  if (groups.length === 0) return null;
  const lastGroup = groups[groups.length - 1];
  return lastGroup.type === 'process' ? 'last-active' : null;
});

// 判断当前 group 是否为流式过程中需特殊处理的最后一组
const isLastActive = (groupIndex: number): boolean => {
  if (!isLastActiveGroup.value) return false;
  return groupIndex === displayGroups.value.length - 1;
};
// 统一的分组标题生成：active=true 时显示"正在"，active=false 时显示"已"
// 内部自行判断展开状态，返回 { icon, action, args }
const getGroupTitleParts = (group: DisplayGroup, active: boolean) => {
  const groupId = active ? 'last-active' : group.id;
  const expanded = isGroupExpanded(groupId);
  const items = active ? group.items.slice(-1) : group.items;
  const steps = countSteps(group.items);
  if (expanded) {
    if (active) {
      const currentItemSteps = countSteps(items);
      const completedSteps = steps - currentItemSteps;
      return { icon: Wrench24Filled, action: completedSteps ? t('chat.turn.executingStepsWithCompleted', { n: currentItemSteps, m: completedSteps }) : t('chat.turn.executingSteps', { n: currentItemSteps }), args: '' };
    }
    return { icon: Wrench24Filled, action: t('chat.turn.executedSteps', { n: steps }), args: '' };
  }
  const toolItems = items.filter(i => i.type === 'tool');
  const allToolCalls = toolItems.flatMap(i => i.toolCalls || []);

  // 纯思考/检索（无工具）
  if (allToolCalls.length === 0) {
    const thinkItem = items.find(i => i.type === 'think');
    const searchItem = items.find(i => i.type === 'search');
    const isThinking = thinkItem?.source.state?.isThinking;
    const isSearching = searchItem?.source.state?.isSearching;

    // 正在思考（检索已完成）→ 思考优先
    if (isThinking) {
      const lines = (thinkItem?.reasoningContent || '').split('\n').map(l => l.trim()).filter(Boolean);
      const lastLine = lines[lines.length - 1] || '';
      const preview = lastLine.length > 200 ? lastLine.substring(0, 200) + '...' : lastLine;
      return { icon: BrainCircuit20Regular, action: t('chat.turn.thinkingActive'), args: preview };
    }
    // 正在检索（尚未思考）→ 检索状态
    if (isSearching) {
      const q = searchItem?.searchQuery || '';
      return { icon: GlobeShield20Regular, action: t('chat.turn.searchActive'), args: q };
    }
    // 均已结束：有思考显示思考，否则显示检索
    if (thinkItem) {
      return { icon: BrainCircuit20Regular, action: t('chat.turn.thinkingDone'), args: '' };
    }
    if (searchItem) {
      const n = searchItem.searchResults?.length || 0;
      return { icon: GlobeShield20Regular, action: t('chat.turn.searchDone', { n }), args: '' };
    }
    return { icon: BrainCircuit20Regular, action: t('chat.turn.thinkingDone'), args: '' };
  }

  // 判断是否所有工具同类型
  const refTool = allToolCalls[allToolCalls.length - 1] as ToolCall;
  const allSameType = allToolCalls.every(tc => _resolveToolName(tc as ToolCall) === _resolveToolName(refTool));

  if (allSameType && allToolCalls.length > 1) {
    const config = getToolConfig(refTool);
    const agg = config.aggregate || DEFAULT_CONFIG.aggregate!;
    const text = active ? agg.executing : agg.completed;
    return { icon: getToolIcon(refTool), action: text.replace('{n}', String(allToolCalls.length)), args: '' };
  }

  if (allSameType && allToolCalls.length === 1) {
    const config = getToolConfig(refTool);
    const args = getArgsText(refTool);
    return { icon: getToolIcon(refTool), action: active ? config.text.executing : config.text.completed, args: args || '' };
  }

  // 混合工具 — 通用图标
  return { icon: Wrench24Filled, action: active ? t('chat.turn.executingSteps', { n: countSteps(items) }) : t('chat.turn.executedSteps', { n: steps }), args: '' };
};
// ============================================
const userContent = computed(() => {
  const content = props.turn.user?.contents?.[0];
  return content?.content || '';
});

const userTime = computed(() => {
  const content = props.turn.user?.contents?.[0];
  return {
    firendly: formatTime(content?.createdAt || '', 'friendly'),
    full: formatTime(content?.createdAt || '', 'full'),
  };
});

const isSystemMessage = computed(() => {
  const meta = props.turn.user?.metadata;
  const type = meta?.type;
  return type && type !== 'client';
});

const systemMessageLabel = computed(() => {
  const meta = props.turn.user?.metadata;
  const type = meta?.type || '';
  const name = meta?.subAgentName || '';
  switch (type) {
    case 'scheduler': return t('chat.turn.systemMessageScheduler');
    case 'sub_agent': return t('chat.turn.systemMessageSubAgent');
    default: return t('chat.turn.systemMessage');
  }
});

const renderSkillBadges = (text: string): string => {
  if (!text) return text;
  const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return escaped.replace(
    /\[([\/@])([a-zA-Z][\w\-\/]*):([\w-]+)((?:\s+\w+="[^"]*")*)\s*\]/g,
    (match, prefix, provider, name, attrsStr) => {
      const attrs: Record<string, string> = { label: '' };
      if (attrsStr) {
        const attrRegex = /(\w+)="([^"]*)"/g;
        let m: RegExpExecArray | null;
        while ((m = attrRegex.exec(attrsStr)) !== null) {
          attrs[m[1]] = m[2];
        }
      }
      const displayText = attrs.label || `${prefix}${name}`;
      const dataAttrs = Object.entries(attrs)
        .filter(([k]) => k !== 'label')
        .map(([k, v]) => ` data-${k}="${v}"`)
        .join('');
      return `<span data-type="command" data-provider-id="${provider}" data-name="${name}" data-label="${attrs.label || ''}" data-trigger="${prefix}"${dataAttrs} class="command-badge" style="color: var(--el-color-primary);">${displayText}</span>`;
    }
  );
};

// ============================================
// Assistant 部分
// ============================================
const assistantMetadata = computed<Record<string, any> | null>(() => {
  const cache = turnsCache.value;
  const contentMeta = cache.length > 0 ? (cache[cache.length - 1]?.metadata || {}) : {};
  const messageMeta = activeAssistant.value?.metadata || {};
  // Message 级别：finishReason/errorDetail（turn_end 写入）
  // Content 级别：usage/toolCalls 等每轮迭代信息
  return {
    ...contentMeta,
    ...messageMeta,
  };
});

/**
 * 错误详情分类：决定错误卡片给什么引导（2026-12-15 补限流/鉴权/余额/网络分型）。
 *
 * <p>「No available ChatClient for model: ...」（渠道侧没有可用客户端）是确定性
 * 失败——渠道/模型配置问题不因重试而改变，盲目点重试大概率再失败一次，
 * 卡片上就多给一句「建议更换模型」的说明，而不是把重试当成唯一出口。</p>
 *
 * <p>其余按原始详情（脱敏前原文，只读不渲染）分型：429/限流给「稍后重试 + 更换模型」，
 * 401/403/鉴权给「去模型管理核密钥」，余额类给充值/换渠道提示，网络类给稍后重试。
 * 判不准一律落 other（只给重试），不猜测、不伪造动作。</p>
 */
type TurnErrorKind = 'no-client' | 'rate-limited' | 'auth' | 'balance' | 'network' | 'other';
const errorKind = computed<TurnErrorKind>(() => {
  const detail = String(assistantMetadata.value?.errorDetail || '');
  if (/no available chatclient|no chatclient|chatclient.*not available|无可用.*(chatclient|客户端)/i.test(detail)) return 'no-client';
  if (/\b429\b|rate.?limit|too many requests|限流|请求过于频繁/i.test(detail)) return 'rate-limited';
  if (/\b401\b|\b403\b|unauthorized|forbidden|invalid (api )?key|鉴权|未授权|密钥.*(失效|无效|过期)/i.test(detail)) return 'auth';
  if (/insufficient (balance|credit|quota)|余额不足|额度不足|quota exceeded|balance.*(insufficient|low)/i.test(detail)) return 'balance';
  if (/failed to fetch|network error|connection (refused|reset|timeout)|ECONNREFUSED|connect timed out|网络.*(失败|不通|不可达)/i.test(detail)) return 'network';
  return 'other';
});

/** 分型提示文案键：no-client 继续沿用原句，其余按类型给可执行下一步；other 给通用兜底句 */
const errorHintKey = computed<string>(() => {
  switch (errorKind.value) {
    case 'no-client': return 'chat.turn.errorModelUnavailable';
    case 'rate-limited': return 'chat.turn.errorRateLimited';
    case 'auth': return 'chat.turn.errorAuthFailed';
    case 'balance': return 'chat.turn.errorBalanceInsufficient';
    case 'network': return 'chat.turn.errorNetworkFailed';
    default: return 'chat.turn.errorUnknownHint';
  }
});

/**
 * 展示用错误详情：内部实现类异常不下发展示。
 *
 * <p>历史数据或未脱敏的后端仍可能在 errorDetail 中留下类名、配置文件名与调用栈
 * （如 opencode.json / McpManager），直接渲染会暴露底层实现。展示层做最后一道兜底，
 * 「复制错误详情」仍保留原文，供用户报障。</p>
 */
const INTERNAL_ERROR_MARKERS = [
  'com.chua.',
  'opencode.json',
  'McpManager',
  'SkillManager',
  'mcpServer(',
  'skillPath(',
  'workspace/.opencode',
  'org.springframework',
  'java.lang.',
];
const safeErrorDetail = computed<string>(() => {
  const detail = String(assistantMetadata.value?.errorDetail || '');
  if (!detail) return '';
  const internal = /\n\s+at\s/.test(detail) || INTERNAL_ERROR_MARKERS.some((marker) => detail.includes(marker));
  return internal ? t('chat.turn.errorDetailHidden') : detail;
});

/**
 * 「重试一次」按钮的防抖与加载态。
 *
 * <p>点击后立即置 loading + disabled，防止快速双击触发两次 regenerate
 * （regenerate 会先清掉本轮失败回答再重新流式，双触会双重清场）。</p>
 *
 * <p>为什么用延时兜底复位：regenerate 成功后父级会删除旧消息、切换 activeAssistant，
 * 错误卡片与按钮随之卸载，loading 状态无人看；只有失败/未被采纳时才需要复位。
 * 3s 足够覆盖「清场 → 重新流式」的开窗期，且流式期间按钮本就 disabled。</p>
 */
const retrying = ref(false);
function handleRetry(): void {
  if (retrying.value || streamingState.value.isStreaming) return;
  retrying.value = true;
  const target = activeAssistant.value;
  if (target) {
    emit('regenerate', target);
  }
  window.setTimeout(() => {
    retrying.value = false;
  }, 3000);
}

/** 复制错误详情到剪贴板（报障/排查用）；http 部署降级用 execCommand。 */
async function copyErrorDetail(): Promise<void> {
  const detail = String(assistantMetadata.value?.errorDetail || '');
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(detail);
    } else {
      const ta = document.createElement('textarea');
      ta.value = detail;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    toast.success(t('common.copySuccess'));
  } catch {
    toast.error(t('common.copyFailed'));
  }
}

/**
 * 「实际由哪家供应商应答」的提示文案。
 *
 * <p>数据来自后端下发的 route（流式期在 create 事件里，刷新后从消息历史还原），
 * 与后端日志里那条路由日志同源，因此提示和日志不会互相矛盾。</p>
 *
 * <p>刻意做成**常驻**而非出错时才出现：路由走错时不会报错，而是安静地换一家供应商
 * 应答，只有对照提示才看得出来。若只在失败时提示，成功的错配就永远查不到。</p>
 */
const routeTip = computed<{ text: string; title: string; resolved: boolean } | null>(() => {
  const route = assistantMetadata.value?.route;
  if (!route || typeof route !== 'object') return null;
  const providerLabel =
    route.providerName || route.platform || route.providerId || t('chat.turn.routeUnknownProvider');
  const modelLabel = route.model || currentModelName.value;
  if (!modelLabel || modelLabel === 'unknown') return null;
  if (!route.providerResolved && !route.providerId) return null;
  const parts = [`${providerLabel} · ${modelLabel}`];
  if (route.platform && route.providerName && route.platform !== route.providerName) {
    parts.push(`(${route.platform})`);
  }
  return {
    text: parts.join(' '),
    title: route.baseUrl
      ? `${t('chat.turn.routeTitle')}\n${providerLabel} — ${route.baseUrl}`
      : t('chat.turn.routeTitle'),
    resolved: route.providerResolved !== false,
  };
});

const streamingState = computed(() => ({
  isStreaming: activeAssistant.value?.state?.isStreaming ?? false,
}));

const currentModelName = computed(() => {
  const modelName = assistantMetadata.value?.modelName;
  return modelName ? getModelDisplayName(modelName) : "unknown";
});

const displayName = computed(() => {
  return props.characterName || currentModelName.value;
});

const modelAvatarPath = computed(() => {
  const modelName = assistantMetadata.value?.modelName;
  if (!modelName) return undefined;
  const parts = modelName.split("/");
  const providerName = parts.length > 1 ? parts[0] : undefined;
  return getModelAvatarPath(modelName, providerName) || undefined;
});

const assistantTime = computed(() => {
  const cache = turnsCache.value;
  if (cache.length === 0) {
    return { firendly: '', full: '' };
  }
  return {
    firendly: formatTime(cache[0]?.createdAt || '', 'friendly'),
    full: formatTime(cache[0]?.createdAt || '', 'full'),
  };
});

const totalDurationMs = computed(() => activeAssistant.value?.totalDurationMs ?? null);

const formatDuration = (ms: number): string => {
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)}s`;
  const m = Math.floor(s / 60);
  const rest = Math.floor(s % 60);
  return `${m}m ${rest}s`;
};

const durationText = computed(() => {
  const ms = totalDurationMs.value;
  if (ms === null || ms === undefined) return null;
  return formatDuration(ms);
});

/**
 * 计时徽标文案：精确到小数点后 1 位（<60s → `6.8s`，≥60s → `2m 5.4s`）。
 * 与底部 MessageActions 的最终耗时区分——徽标只服务于「还在跑」的实时信号。
 * 原先这里用 Math.floor 取整秒，6.8s 会显示成 6s，看着像卡住不动；
 * 用户要求 1 位小数，与 formatDuration 的口径保持一致。
 */
const elapsedPillText = computed(() => {
  const ms = totalDurationMs.value;
  if (ms === null || ms === undefined) return '';
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)}s`;
  return `${Math.floor(s / 60)}m ${(s % 60).toFixed(1)}s`;
});

const tokenUsage = computed(() => {
  if (!turnsCache.value || turnsCache.value.length === 0) return null;
  let totalPromptTokens = 0;
  let totalCompletionTokens = 0;
  let totalTokens = 0;
  for (const turn of turnsCache.value) {
    const usage = turn?.metadata?.usage;
    if (usage) {
      totalPromptTokens += usage.promptTokens || 0;
      totalCompletionTokens += usage.completionTokens || 0;
      totalTokens += usage.totalTokens || 0;
    }
  }
  if (totalTokens === 0) return null;
  return { promptTokens: totalPromptTokens, completionTokens: totalCompletionTokens, totalTokens };
});

const formatTokenNumber = (num: number | null): string => {
  if (!num && num !== 0) return '0';
  if (num >= 1000000) return (num / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
  if (num >= 1000) return (num / 1000).toFixed(1).replace(/\.0$/, '') + 'K';
  return num.toString();
};

// ============================================
// 图片预览
// ============================================
const previewList = computed(() => {
  const files = props.turn.user?.contents?.[0]?.files || [];
  return files.map((f: any) => f.url || f.previewUrl);
});

const handleImageClick = (index: number) => {
  currentPreViewIndex.value = index;
  showImageViewer.value = true;
};

// 代码复制
const handleClick = (event: MouseEvent) => {
  const target = event.target as HTMLElement;
  if (target.closest('.copy-code-button')) {
    const button = target.closest('.copy-code-button') as HTMLElement;
    const codeBlock = button.closest('.custom-code-block');
    const codeElement = codeBlock?.querySelector('code');
    if (codeElement) {
      navigator.clipboard.writeText(codeElement.textContent).then(() => {
        toast.success(t('chat.turn.codeCopied'));
      }).catch(err => {
        console.error('复制失败:', err);
        toast.error(t('common.copyFailed'));
      });
    }
  }
};
</script>

<style scoped>
<style scoped>
/* ============================================================================
   令牌口径（与本应用其余已改组件统一）：
   1. 气泡底/字色沿用全局气泡令牌（--color-bubble-* / --color-bubble-assitant-*），
      它们已在 refactor.css 里映射到 --el-* 主题层，9 套配色下自动跟随，
      故本文件不再自行写死任何底色。
   2. 消息卡片不加投影。原 .message-item--hover:hover 的投影属 koi 允许的
      第二类（悬浮反馈），只把色源从写死 rgba(0,0,0,.08) 换成从正文色派生。
   3. 圆角、过渡统一取 --el-radius-* / --el-transition-duration-fast 令牌。
   ============================================================================ */

/* 三点打字动画 */
.typing-indicator {
  display: flex;
  align-items: center;
  gap: 4px;
}

/* 三点打字动画。
   关键：keyframes 的终态是 scale(0)，所以 prefers-reduced-motion 下
   绝不能只是 animation:none —— 那三点会永远消失，「流式进行中」这一
   唯一视觉反馈就没了。下方 media 查询里改为固定 scale(0.55) 静态显示。 */
.typing-indicator span {
  width: 6px;
  height: 6px;
  /* 原值 50%（正圆）→ full 档 */
  border-radius: var(--el-radius-full, 9999px);
  background-color: var(--el-text-color-secondary);
  animation: typing-bounce 1.4s infinite ease-in-out both;
}

.typing-indicator span:nth-child(1) {
  animation-delay: -0.32s;
}

.typing-indicator span:nth-child(2) {
  animation-delay: -0.16s;
}

@keyframes typing-bounce {
  0%, 80%, 100% {
    transform: scale(0);
  }
  40% {
    transform: scale(1);
  }
}

/* 消息卡片悬停效果：投影属 koi 允许的第二类（悬浮反馈），
   原值 0 2px 8px rgba(0,0,0,.08) 是纯黑投影（深色模式下会变成脏边），
   改为从正文色派生 */
.message-item--hover {
  position: relative;
  transition: box-shadow var(--el-transition-duration-fast, 0.2s) ease;
}

.message-item--hover:hover {
  box-shadow: 0 2px 8px color-mix(in srgb, var(--el-text-color-primary) 8%, transparent);
}

.turn-wrapper {
  width: 100%;
  margin-top: 20px;
  margin-bottom: 25px;
  contain: layout style;
  transition: opacity var(--el-transition-duration-fast, 0.2s) ease;
}

/*
  消息操作工具条（复制/重新生成/回退/分叉/更多）：默认隐藏，鼠标经过本回合才出现
  （用户需求 2026-11-07 参考图：ai 回复与 user 发送的下方，鼠标经过才显示工具）。

  用 opacity + visibility 而不是 display:none：
    1. display 切换会让整行高度跳变，鼠标移入时下面的内容被顶走，形成抖动；
    2. visibility:hidden 的元素不可聚焦，键盘用户仍需可达 —— 故配合 :focus-within
       让键盘 Tab 到按钮时同样显示（纯 :hover 会把键盘用户挡在外面）。

  触屏没有 hover：@media (hover: none) 下常驻显示，否则手机上永远看不到这些按钮。
*/
.turn-wrapper :deep(.message-actions) {
  opacity: 0;
  visibility: hidden;
  transition: opacity var(--el-transition-duration-fast, 0.2s) ease,
    visibility var(--el-transition-duration-fast, 0.2s) ease;
}

.turn-wrapper:hover :deep(.message-actions),
.turn-wrapper:focus-within :deep(.message-actions) {
  opacity: 1;
  visibility: visible;
}

@media (hover: none) {
  .turn-wrapper :deep(.message-actions) {
    opacity: 1;
    visibility: visible;
  }
}

@media (prefers-reduced-motion: reduce) {
  .turn-wrapper :deep(.message-actions) {
    transition: none;
  }
}

.turn-wrapper.animate-in {
  animation: turn-enter 0.4s cubic-bezier(0.22, 1, 0.36, 1);
}

@keyframes turn-enter {
  from {
    opacity: 0;
    transform: translateY(120px) scale(0.95);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}


/* 消息卡片 */
.message-item__card {
  font-size: var(--size-text-base);
  max-width: 100%;
}

/* 计划已决：一行终态提示，弱于正文、强于空白 */
.plan-approval-resolved {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
  padding: 4px 10px;
  border-radius: 8px;
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-lighter, #fafafa);
  border: 1px solid var(--el-border-color-lighter, #ebeef5);
}

.plan-approval-resolved--approved {
  color: var(--el-color-success);
  border-color: color-mix(in srgb, var(--el-color-success) 25%, transparent);
  background: color-mix(in srgb, var(--el-color-success) 6%, transparent);
}

/* 模型签名行：✦ 模型名，弱化小字（参考图回合底部样式） */
.turn-model-signature {  display: flex;
  align-items: center;
  gap: 5px;
  margin-top: 10px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  user-select: none;
}

.turn-model-signature__icon {
  color: var(--el-text-color-placeholder);
  flex-shrink: 0;
}

/* 用户消息气泡 */
.user-section {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
}

/* 用户头像行：与助手侧同构（小头像 + 名称），整体右对齐 */
.user-header {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  margin-bottom: 6px;
  font-size: 12px;
  color: var(--color-text-gray);
}

.user-header__name {
  font-weight: 500;
}

.user-section .message-item__card {

  background-color: var(--color-bubble-user-bg);

  color: var(--color-bubble-user-text);

  padding: 5px 12px;

  /* 原值 16px → xl 档（气泡圆角，与连接器侧 MessageStream 的气泡同档） */
  border-radius: var(--el-radius-xl, 16px);

  border: 1px solid var(--color-bubble-user-border);

}

.user-section .message-item__wrapper {
  align-items: flex-end;
  max-width: 80%;
}

/* 助手消息气泡 */
.assistant-section {
  margin-top: 8px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
}

/* 助手消息：**去掉承载面与边框，直接融入会话背景**（用户要求 2026-10-24，与参考图一致）。
   原实现是「整宽卡片 + 底色 + 细边框 + 内边距」，视觉上把 AI 回复框成一个盒子；
   参考图里助手正文就是一整块背景，外面不再套一层容器。
   层次改由字号 / 行高 / 过程行的弱化色表达，不再靠底板与描边。
   注：只改助手侧，用户气泡（.user-section）保持原卡片形态不动。 */
.assistant-section .message-item__card {
  background: transparent;
  color: var(--color-bubble-assitant-text);
  margin-right: auto;
  width: 100%;
  padding: 0;
  border-radius: 0;
  border: none;
  box-shadow: none;
  /* 字号 15px → 14px：与参考图一致（不要太大），也与 FloatingChatPanel 里
     同一份正文的 14px 覆盖同档，避免同一内容两处大小不一。 */
  font-size: 14px;
}

.assistant-section .message-item__card strong {
  color: var(--color-bubble-assitant-text-strong);
}

/* 实际应答供应商提示。弱化为一行可悬停的小字：它是排查用的信息而非正文，
   常态不该和回复内容抢注意力；但又必须一直可见——路由走错时不报错，
   只在出错时才提示的话，成功的错配就永远查不到。
   颜色取中性灰，hover 才抬到正文色；不加投影，靠底色+圆角+字号表达层次。 */
.turn-route-tip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-top: 2px;
  padding: 1px 6px;
  border-radius: var(--el-radius-base, 4px);
  background: var(--color-bubble-assitant-bg);
  color: var(--el-text-color-placeholder);
  font-size: 11px;
  line-height: 1.6;
  cursor: default;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: color 0.15s ease;
}

.turn-route-tip:hover {
  color: var(--el-text-color-regular);
}

/* 供应商没解析出来时给一点警示色：说明这轮压根没落到具体供应商上，
   多半是供应商已停用或配置缺失，需要人工看一眼。 */
.turn-route-tip--unresolved {
  color: var(--el-color-warning);
}

.turn-route-tip__icon {
  flex-shrink: 0;
  font-size: 12px;
}

.assistant-section .message-item__wrapper {
  align-items: flex-start;
  width: 100%;
}

/* 消息文本 */
.message-item__text {
  line-height: calc(var(--size-text-base) * 1.6);
  color: inherit;
  max-width: 100%;
  vertical-align: middle;
  font-size: var(--size-text-base);
}

.user-section .message-item__text {
  margin: 0;
}

.assistant-section .message-item__text {
  margin-bottom: 8px;
  /* 与上面卡片同口径：14px + 稍松行高，替代原先按 15px 令牌算出的 24px 行高 */
  font-size: 14px;
  line-height: 1.65;
}

.message-item__wrapper {
  padding: 8px 0;
}

/* 系统消息 */
.system-message-header {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 6px;
}

.system-message-icon {
  color: var(--el-color-warning);
}

.system-message-label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  font-weight: 500;
}

.system-message-divider {
  height: 1px;
  background-color: var(--el-border-color-lighter);
  margin: 8px 0;
}

.system-message-body {
  font-size: 14px;
  color: var(--el-text-color-regular);
}

/* 中间处理过程分组 */
.process-group {
  margin: 12px 0 12px 0;
}

.process-group:first-child {
  margin-top: 0;
}

/* 分组折叠头：div + @click，补键盘焦点环 */
.process-group__header {
  display: flex;
  align-items: center;
  max-width: 100%;
  /* 原值 6px → sm 档 */
  border-radius: var(--el-radius-sm, 6px);
  cursor: pointer;
  transition: background-color var(--el-transition-duration-fast, 0.2s) ease;
  user-select: none;
  outline: none;
}

.process-group__header:focus-visible {
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--el-color-primary) 12%, transparent);
}

:deep(.process-group__body .process-section:last-child .process-timeline) {
  display: none;
}

.process-group__header:hover {
  color: var(--el-text-color-primary);
}

.process-group__title {
  line-height: 1.4;
  min-width: 0;
}

/* 流式过程中的文字波纹效果（action + args 一起波纹） */
/* 流式过程中的文字波纹效果（action + args 一起波纹）
   --shimmer-base / --shimmer-highlight 由 JS 侧按主题注入，此处只给兜底。
   兜底改成 --el-text-color-secondary（次级文字色），去掉了写死的
   #a8aab3 / #ffffff：后者在浅色主题下等于「无波纹」而不是「亮色波纹」。 */
.shimmer-text {
  background: linear-gradient(90deg,
      var(--shimmer-base, var(--el-text-color-secondary)) 0%,
      var(--shimmer-base, var(--el-text-color-secondary)) 25%,
      var(--shimmer-highlight, var(--el-color-white)) 50%,
      var(--shimmer-base, var(--el-text-color-secondary)) 75%,
      var(--shimmer-base, var(--el-text-color-secondary)) 100%);
  background-size: 200% 100%;
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
  animation: shimmer-slide 1.5s linear infinite;
}

@keyframes shimmer-slide {
  0% {
    background-position: 100% 0;
  }

  100% {
    background-position: -100% 0;
  }
}

/* 展开/收起用 grid-template-rows 0fr→1fr 的高度过渡。
   prefers-reduced-motion 下关掉过渡即可：0fr 仍是「收起」终态，
   展开只是瞬间到位，不丢任何信息（不像 spin 那样是唯一反馈）。 */
.process-group__collapsible {
  display: grid;
  grid-template-rows: 0fr;
  transition: grid-template-rows var(--el-transition-duration-fast, 0.2s) cubic-bezier(0.4, 0, 0.2, 1);
}

.process-group__collapsible.is-expanded {
  grid-template-rows: 1fr;
}

.process-group__body {
  min-height: 0;
  overflow: hidden;
}

.process-group__body-scroll {
  overflow-y: auto;
  max-height: 400px;
  /* 真实遮罩渐变（不叠加背景色，壁纸不受影响） */
  -webkit-mask-image: linear-gradient(to bottom,
      transparent 0,
      black 16px,
      black calc(100% - 16px),
      transparent 100%);
  mask-image: linear-gradient(to bottom,
      transparent 0,
      black 16px,
      black calc(100% - 16px),
      transparent 100%);
}

/* 不可折叠的分组（单项内容）不需要遮罩和滚动限制 */
.process-group__body-scroll.no-mask {
  -webkit-mask-image: none;
  mask-image: none;
  max-height: none;
  overflow: visible;
}

/* 知识库 */
.knowledge-base-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

/* Token 消耗 */
.token-usage-section {
  padding: 4px 0;
  animation: fadeIn var(--el-transition-duration-fast, 0.2s) ease;
}

.dark .token-usage-section {
  opacity: 0.8;
}

.token-item {
  display: inline-flex;
  align-items: center;
  font-size: 12px;
  white-space: nowrap;
}

@keyframes fadeIn {
  from {
    opacity: 0;
    transform: translateY(-5px);
  }

  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.max-iterations-notice {
  margin-top: 12px;
}
.token-arrow { display: inline-flex; align-items: center; }
/* token 三分类是**身份标识**：Prompt / Completion / Cache 必须保持三种
   可区分的色相，换成语义色（成功/警告/信息）会与本文件里其它语义色
   （trace 的 success/warning/danger）混淆，故色相原值收进 tokens.css
   的 --token-arrow-* / --u-purple 令牌（暗色档同 hue 提亮） */
.token-arrow-input { color: var(--token-arrow-input); }
.token-arrow-output { color: var(--u-purple); }
.token-arrow-cache { color: var(--token-arrow-cache); }
.token-info-icon { color: var(--el-text-color-secondary); }
.token-popover { min-width: 160px; }
.token-popover-title { font-weight: 600; margin-bottom: 6px; }
.token-popover-row { display: flex; align-items: center; gap: 6px; justify-content: space-between; padding: 2px 0; font-size: 12px; }
.token-popover-val { font-weight: 500; }
.token-popover-divider { border-top: 1px solid var(--el-border-color); margin: 4px 0; }
.token-popover-total { font-weight: 600; }

/* 执行日志控制台：容器，零投影，靠 1px 边框表达层次 */
.trace-console {
  margin: 8px 0 4px;
  border: 1px solid var(--el-border-color-lighter);
  /* 原值 8px → md 档 */
  border-radius: var(--el-radius-md, 8px);
  overflow: hidden;
  background: var(--el-fill-color-blank);
}
.trace-console__header {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  cursor: pointer;
  user-select: none;
  outline: none;
  color: var(--el-text-color-regular);
  transition: background-color var(--el-transition-duration-fast, 0.2s) ease;
}
.trace-console__header:focus-visible {
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--el-color-primary) 12%, transparent);
}
.trace-console__header:hover { background: var(--el-fill-color-light); }
.trace-console__icon { color: var(--el-text-color-secondary); }
.trace-console__title { font-size: 12px; font-weight: 500; }
.trace-console__count {
  font-size: 11px;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color);
  /* 原值 9px → 不在六档内；16px 行高上的 9px 就是胶囊，取 full 档 */
  border-radius: var(--el-radius-full, 9999px);
  padding: 0 7px;
  line-height: 16px;
}
.trace-console__chevron {
  margin-left: auto;
  color: var(--el-text-color-secondary);
  transition: transform var(--el-transition-duration-fast, 0.2s) ease;
  transform: rotate(-90deg);
}
.trace-console__chevron.is-open { transform: rotate(0deg); }
.trace-console__body {
  max-height: 280px;
  overflow-y: auto;
  border-top: 1px solid var(--el-border-color-lighter);
  padding: 6px 10px;
  font-family: var(--el-font-family-monospace, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
  font-size: 11.5px;
  line-height: 1.7;
}
.trace-line { display: flex; align-items: baseline; gap: 8px; white-space: pre-wrap; word-break: break-word; }
.trace-line__time { color: var(--el-text-color-placeholder); flex-shrink: 0; }
.trace-line__tag {
  flex-shrink: 0;
  min-width: 30px;
  color: var(--el-color-info);
}
.trace-line__tool { flex-shrink: 0; color: var(--el-color-primary); }
.trace-line__text { color: var(--el-text-color-regular); }
.trace-line--thinking .trace-line__tag { color: var(--el-color-primary); }
.trace-line--tool_call .trace-line__tag,
.trace-line--tool_args .trace-line__tag,
.trace-line--tool_result .trace-line__tag { color: var(--el-color-success); }
.trace-line--usage .trace-line__tag { color: var(--el-color-warning); }
.trace-line--edge .trace-line__tag { color: var(--el-color-danger); }

/* 尊重系统「减少动态效果」偏好。
   三点打字动画（.typing-indicator span）是「流式进行中」的唯一视觉反馈 ——
   若直接关掉动画，模型生成期间这一行只剩「工作中 / 12s」文字，且三点会因
   缩放终态为 0 而完全消失，用户会以为卡死。故**先补静态态**：
   取消 scale 归零（改为固定 0.55 缩放 + 次级色），让三点始终可见地
   表达「还在输出」，再关掉动画。 */
@media (prefers-reduced-motion: reduce) {
  .message-item--hover,
  .turn-wrapper,
  .process-group__header,
  .process-group__collapsible,
  .token-usage-section,
  .trace-console__header,
  .trace-console__chevron {
    transition: none;
    animation: none;
  }
  .turn-wrapper.animate-in {
    animation: none;
  }
  .shimmer-text {
    animation: none;
    /* 波纹停住后仍需与普通文字可区分：整段用次级文字色（去掉透明填充） */
    -webkit-text-fill-color: var(--el-text-color-secondary);
    color: var(--el-text-color-secondary);
  }
  .typing-indicator span {
    animation: none;
    transform: scale(0.55);
  }
}

/* ── 执行计时徽标：与「工作中」同一行，紧跟状态文字右侧 ── */
.exec-timer__pill {
  display: inline-flex;
  align-items: center;
  min-width: 44px;
  justify-content: center;
  padding: 2px 10px;
  border-radius: var(--el-radius-full, 9999px);
  font-size: 12px;
  line-height: 18px;
  font-variant-numeric: tabular-nums;
  font-family: var(--el-font-family, inherit);
  color: var(--el-text-color-regular);
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-lighter);
}

/* 秒数每秒跳动，用极轻的透明度呼吸提示「还在计时」（减少动效偏好下静止） */
.exec-timer__pill {
  animation: exec-timer-breathe 1.6s ease-in-out infinite;
}

@keyframes exec-timer-breathe {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.6; }
}

@media (prefers-reduced-motion: reduce) {
  .exec-timer__pill {
    animation: none;
  }
}
</style>
<style>
/* 非 scoped 块：markdown 排版与 token popover 挂在子组件渲染出的
   运行时 HTML 上（不带本组件 scoped id），只能全局生效。
   三个 token 分类色是身份标识（必须保持可区分的三色相），刻意不令牌化，
   理由见上方 scoped 块中的同名注释。 */
@import "@/assets/markdown.css";
@import 'highlight.js/styles/foundation.css';
.token-arrow { display: inline-flex; align-items: center; }
.token-arrow-input { color: var(--token-arrow-input); }
.token-arrow-output { color: var(--u-purple); }
.token-arrow-cache { color: var(--token-arrow-cache); }
.token-info-icon { color: var(--el-text-color-secondary); }
.token-popover { min-width: 160px; }
.token-popover-title { font-weight: 600; margin-bottom: 6px; }
.token-popover-row { display: flex; align-items: center; gap: 6px; justify-content: space-between; padding: 2px 0; font-size: 12px; }
.token-popover-val { font-weight: 500; }
.token-popover-divider { border-top: 1px solid var(--el-border-color); margin: 4px 0; }
.token-popover-total { font-weight: 600; }
</style>
