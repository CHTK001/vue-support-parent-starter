<template>
  <TransitionGroup name="approval" tag="div" class="agent-approvals">
    <div v-for="item in visibleApprovals" :key="item.approvalId" class="agent-approval-card"
      :class="{ 'is-expired': isExpired(item) }" :data-approval-id="item.approvalId">
      <!-- 头部：动作名 + 风险徽标 + 倒计时 -->
      <div class="agent-approval-card__head">
        <el-icon size="14" class="agent-approval-card__icon shrink-0">
          <WarningFilled />
        </el-icon>
        <span class="agent-approval-card__title">
          {{ t('chat.agent.approvalTitle') }}<template v-if="item.action">：{{ item.action }}</template>
        </span>
        <span v-if="riskLabel(item)" class="agent-approval-card__risk" :class="riskClass(item)">
          {{ riskLabel(item) }}
        </span>
        <span class="flex-1" />
        <span v-if="item.expireAt != null" class="agent-approval-card__countdown">
          {{ isExpired(item) ? t('chat.agent.approvalExpired') : expireText(item) }}
        </span>
      </div>

      <!-- 资源明细：命令 / 路径等，等宽字体展示 -->
      <div v-if="resourceText(item)" class="agent-approval-card__resources" :title="resourceText(item)">
        {{ resourceText(item) }}
      </div>

      <!-- 决议按钮：后端 CAS 幂等，重试安全；过期后禁用（后端会自动置 EXPIRED） -->
      <div class="agent-approval-card__actions">
        <ReButton size="small" plain :disabled="isExpired(item) || pendingId === item.approvalId"
          @click="decide(item, false)">
          {{ t('chat.agent.approvalReject') }}
        </ReButton>
        <ReButton size="small" type="primary" :disabled="isExpired(item)"
          :loading="pendingId === item.approvalId" @click="decide(item, true)">
          {{ t('chat.agent.approvalApprove') }}
        </ReButton>
      </div>
    </div>
  </TransitionGroup>
</template>

<script setup lang="ts">
/**
 * Agent 工具执行审批卡（切片四前端侧）。
 *
 * <p>消费 useAgentApprovals 聚合出来的待审批列表（agent_approval_required /
 * resolved 两个 SSE 事件维护），按当前会话过滤后渲染成卡片：风险徽标、
 * 资源明细、到期倒计时与批准 / 拒绝按钮。决议走
 * {@code POST /api/agents/approvals/{id}/resolve}，后端 CAS 保证只落定一次。</p>
 *
 * <p>与聊天流「确认卡」的双卡互斥由聚合层按 replyId 处理（markConfirmationTaken），
 * 本组件不重复判断。</p>
 */
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { WarningFilled } from '@element-plus/icons-vue';
import {
  resolveApproval,
  useAgentApprovals,
  type AgentApprovalItem,
} from '@/composables/useAgentApprovals';
import { usePopup } from '@/composables/usePopup';
import ReButton from '@repo/ui/re-button';

const props = defineProps<{
  /** 当前会话 id（前端 sessionUid 体系）；空串时不过滤 */
  sessionId?: string;
}>();

const { t } = useI18n();
const { toast } = usePopup();

const { approvals, dispose } = useAgentApprovals();

/** 每秒走动的当前时间：驱动到期倒计时 */
const now = ref(Date.now());
let ticker: ReturnType<typeof setInterval> | null = null;

onMounted(() => {
  ticker = setInterval(() => {
    now.value = Date.now();
  }, 1000);
});

onUnmounted(() => {
  if (ticker) {
    clearInterval(ticker);
    ticker = null;
  }
  dispose();
});

/**
 * 当前会话可见的待审批单：按 sessionId 过滤（无 sessionId 的单据
 * 属于无法归会的确认项，也展示），只保留 PENDING。
 */
const visibleApprovals = computed(() =>
  approvals.value.filter((item) => isPending(item) && matchesSession(item)),
);

function isPending(item: AgentApprovalItem): boolean {
  return !item.status || item.status === 'PENDING';
}

function matchesSession(item: AgentApprovalItem): boolean {
  if (!props.sessionId) return true;
  return !item.sessionId || item.sessionId === props.sessionId;
}

/** 是否已过到期时间（后端 10 分钟 TTL，超时自动置 EXPIRED） */
function isExpired(item: AgentApprovalItem): boolean {
  return item.expireAt != null && item.expireAt <= now.value;
}

/** 倒计时文案：剩余时间按 mm:ss 展示 */
function expireText(item: AgentApprovalItem): string {
  if (item.expireAt == null) return '';
  const rest = item.expireAt - now.value;
  if (rest <= 0) return '';
  const totalSeconds = Math.floor(rest / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const clock = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  return t('chat.agent.approvalExpiresIn', { time: clock });
}

/**
 * 风险徽标文案（未知等级不显示徽标）。
 *
 * 后端 ToolRiskPolicy 输出 low/medium/high/dangerous 小写词表，历史事件可能出现
 * critical；统一按大写匹配，两种取值都要覆盖，否则最危险的 dangerous 会落到
 * default、卡片上没有任何风险提示。
 */
function riskLabel(item: AgentApprovalItem): string {
  switch ((item.riskLevel || '').toUpperCase()) {
    case 'LOW':
      return t('chat.agent.riskLow');
    case 'MEDIUM':
      return t('chat.agent.riskMedium');
    case 'HIGH':
      return t('chat.agent.riskHigh');
    case 'DANGEROUS':
      return t('chat.agent.riskDangerous');
    case 'CRITICAL':
      return t('chat.agent.riskCritical');
    default:
      return '';
  }
}

/** 风险徽标配色档位：低/中/高严重分别用成功/警告/危险语义色 */
function riskClass(item: AgentApprovalItem): string {
  switch ((item.riskLevel || '').toUpperCase()) {
    case 'LOW':
      return 'is-low';
    case 'MEDIUM':
      return 'is-medium';
    case 'HIGH':
    case 'DANGEROUS':
    case 'CRITICAL':
      return 'is-high';
    default:
      return '';
  }
}

/** 资源明细文本：数组逐行、字符串原样 */
function resourceText(item: AgentApprovalItem): string {
  const resources = item.resources;
  if (!resources) return '';
  if (Array.isArray(resources)) {
    return resources.filter(Boolean).join('\n');
  }
  return String(resources);
}

/** 决议进行中的单号（按钮 loading，防重复提交） */
const pendingId = ref<string | null>(null);

/**
 * 提交决议。失败时提示但不移除卡片（后端 CAS 幂等，可重试）；
 * 成功时聚合层已本地即时移除，resolved 事件随后幂等兜底。
 */
async function decide(item: AgentApprovalItem, approved: boolean): Promise<void> {
  if (pendingId.value) return;
  pendingId.value = item.approvalId;
  try {
    const result = await resolveApproval(item.approvalId, approved);
    if (result?.approval?.status === 'APPROVED' && !result.resumed) {
      toast.warning('审批已批准，但执行未恢复。请在会话中检查当前状态后重新接入。');
    }
  } catch {
    toast.error(t('chat.agent.approvalFailed'));
  } finally {
    pendingId.value = null;
  }
}
</script>

<style scoped>
/* 审批卡组：与 AgentPanel 同区域，多个审批依次堆叠 */
.agent-approvals {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
}

.agent-approval-card {
  border: 1px solid var(--el-border-color-light);
  border-radius: var(--el-border-radius-base);
  background: var(--el-bg-color-overlay);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

/* 高风险卡给一条左侧警示边，与徽标同色系 */
.agent-approval-card:not(.is-expired):has(.agent-approval-card__risk.is-high) {
  border-left: 3px solid var(--el-color-danger);
}

.agent-approval-card:not(.is-expired):has(.agent-approval-card__risk.is-medium) {
  border-left: 3px solid var(--el-color-warning);
}

/* 过期：整卡置灰，按钮禁用后仅剩展示意义 */
.agent-approval-card.is-expired {
  opacity: 0.55;
  filter: grayscale(0.4);
}

.agent-approval-card__head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.agent-approval-card__icon {
  color: var(--el-color-warning);
  flex: 0 0 auto;
}

.agent-approval-card__title {
  font-size: 13px;
  font-weight: 500;
  color: var(--el-text-color-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 风险徽标：语义色底 + 同色系文字，小圆角胶囊 */
.agent-approval-card__risk {
  flex: 0 0 auto;
  font-size: 11px;
  line-height: 1;
  padding: 3px 8px;
  border-radius: 999px;
  white-space: nowrap;
}

.agent-approval-card__risk.is-low {
  color: var(--el-color-success);
  background: var(--el-color-success-light-9);
}

.agent-approval-card__risk.is-medium {
  color: var(--el-color-warning);
  background: var(--el-color-warning-light-9);
}

.agent-approval-card__risk.is-high {
  color: var(--el-color-danger);
  background: var(--el-color-danger-light-9);
}

/* 倒计时：等宽数字，紧张感靠危险色（≤60s）与常态次要色区分 */
.agent-approval-card__countdown {
  flex: 0 0 auto;
  font-size: 11px;
  line-height: 1;
  color: var(--el-text-color-secondary);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.agent-approval-card:not(.is-expired):has(.agent-approval-card__countdown):has(.agent-approval-card__risk.is-high) .agent-approval-card__countdown {
  color: var(--el-color-danger);
}

/* 资源明细：等宽字体 + 纵向滚动，长命令不撑破卡片 */
.agent-approval-card__resources {
  font-family: var(--el-font-family, inherit);
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-regular);
  background: var(--el-fill-color-light);
  border-radius: var(--el-border-radius-small);
  padding: 6px 8px;
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 88px;
  overflow-y: auto;
}

.agent-approval-card__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

/* 进出场：与 AgentPanel 的行过渡同节奏 */
.approval-enter-active,
.approval-leave-active {
  transition: opacity 0.2s var(--el-transition-function-ease-in-out-bezier),
    transform 0.2s var(--el-transition-function-ease-in-out-bezier);
}

.approval-enter-from,
.approval-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}

@media (prefers-reduced-motion: reduce) {

  .approval-enter-active,
  .approval-leave-active {
    transition: none;
  }
}
</style>
