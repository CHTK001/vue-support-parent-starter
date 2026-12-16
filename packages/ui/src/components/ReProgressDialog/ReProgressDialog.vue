<script setup lang="ts">
/**
 * ReProgressDialog —— 长任务进度组件（dialog / floating 两种 layout）
 *
 * <p><b>两种形态一个组件</b>：默认 {@code layout="dialog"} 是「安装向导」式阻塞弹窗，
 * 适合「点一下新建租户，必须盯着它跑完」；{@code layout="floating"} 是右下角多任务
 * 浮层（可最小化、可拖拽、终端流水），承接原 ReProcessTask 的场景。二者共享同一套
 * 任务数据与取消/关闭语义，不再维护两个实现。</p>
 *
 * <p><b>交互约定（按需求固定，不要在业务侧绕过）</b>：</p>
 * <ul>
 *   <li><b>不可关闭</b>：没有右上角关闭、点遮罩不关、Esc 不关。任务跑到一半消失，
 *       用户既不知道结果也没法重来；要退出只能走「取消」。</li>
 *   <li><b>最小化 ≠ 关闭</b>：{@code minimizable} 为真时可在运行中把弹窗收成右下角
 *       一张进度卡片（点卡片还原），任务继续；关闭按钮仍然只在结束后出现。</li>
 *   <li><b>取消按钮由接口决定</b>：{@code cancellable} 为假（后端没提供取消接口）时
 *       根本不渲染按钮 —— 点了没反应的按钮比没有按钮更糟。</li>
 *   <li><b>结束后才出现「关闭」</b>：跑完了总要能关掉，否则弹窗永远留在屏幕上。</li>
 * </ul>
 *
 * <p><b>数据是快照不是命令</b>：组件只读 {@code snapshot}（套接字推送的最新一份或
 * 轮询拿到的快照），自己不请求、不改写。{@code steps} 用于「第一条推送还没到」时
 * 先把步骤清单铺出来，让人一眼看到总共要做几件事。</p>
 *
 * @example
 * <ReProgressDialog
 *   v-model="visible"
 *   :snapshot="snapshot"
 *   :steps="stepDefs"
 *   :cancellable="cancellable"
 *   :cancel-loading="cancelling"
 *   @cancel="onCancel"
 *   @close="onClose"
 * />
 *
 * @author CH
 * @since 4.0.0.51
 */
import { computed, defineAsyncComponent, ref, watch } from "vue";
import { Check, Close, Minus } from "@element-plus/icons-vue";
import type { ProgressSnapshot, ProgressStep, ProcessTaskData } from "./types";

/** 浮层布局：右下角多任务堆叠（原 ReProcessTask 交互） */
const FloatingLayout = defineAsyncComponent(() => import("./layouts/Floating.vue"));

/**
 * 单步骤 / 任务快照的字段定义见 ./types.ts
 */

const props = withDefaults(
  defineProps<{
    /** 布局：dialog（默认，阻塞式进度弹窗）/ floating（右下角多任务浮层） */
    layout?: "dialog" | "floating";
    /** 浮层布局的任务列表 */
    tasks?: ProcessTaskData[];
    /** 浮层最小化时多个任务是否折叠成最新一张 */
    autoCollapse?: boolean;
    /** 是否显示（由业务侧控制，组件不会自己关；floating 布局可省略） */
    modelValue?: boolean;
    /** 标题 */
    title?: string;
    /** 副标题（例如「租户 yunwei / 账号 yunwei」） */
    subtitle?: string;
    /** 最新快照 */
    snapshot?: ProgressSnapshot | null;
    /** 步骤清单（快照里还没有 steps 时用它先铺出来） */
    steps?: ProgressStep[];
    /** 是否允许取消（必须由接口声明，默认不允许） */
    cancellable?: boolean;
    /** 取消请求进行中 */
    cancelLoading?: boolean;
    /** 启动失败/请求异常时的提示（此时没有任何进度可展示） */
    errorMessage?: string;
    /** 取消按钮文案（不同长任务叫法不同：取消创建 / 取消复制 / 取消迁移） */
    cancelText?: string;
    /** 关闭按钮文案 */
    closeText?: string;
    /**
     * 允许最小化：收起弹窗、右下角保留一张进度卡片，任务继续跑；
     * 最小化不是关闭——结束前仍然只能通过「取消」退出。
     */
    minimizable?: boolean;
  }>(),
  {
    layout: "dialog",
    tasks: () => [],
    autoCollapse: true,
    modelValue: false,
    title: "正在执行",
    subtitle: "",
    snapshot: null,
    steps: () => [],
    cancellable: false,
    cancelLoading: false,
    errorMessage: "",
    cancelText: "取消创建",
    closeText: "关闭",
    minimizable: true,
  },
);

const emit = defineEmits<{
  /** 用户点「取消」 */
  (e: "cancel"): void;
  /** 用户点「关闭」（仅结束后可用；floating 布局带回 taskId） */
  (e: "close", taskId?: string): void;
  /** 显隐同步（永远只会收到 false，且只在结束后） */
  (e: "update:modelValue", value: boolean): void;
}>();

/** 详情是否展开（默认收起，避免一上来就是一屏日志） */
const detailsExpanded = ref(false);

/** 弹窗关闭后复位展开状态，下次打开回到收起 */
watch(
  () => props.modelValue,
  (visible) => {
    if (!visible) {
      detailsExpanded.value = false;
    }
  },
);

/** 生效的步骤清单：优先快照里的（带状态），否则用外部给的静态定义 */
const effectiveSteps = computed<ProgressStep[]>(() => {
  const fromSnapshot = props.snapshot?.steps;
  if (fromSnapshot && fromSnapshot.length > 0) {
    return fromSnapshot;
  }
  return props.steps ?? [];
});

/** 生效的百分比：取整并夹到 0-100，避免后端算出 101 让进度条溢出 */
const percentage = computed(() => {
  const raw = props.snapshot?.percentage;
  if (typeof raw !== "number" || Number.isNaN(raw)) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round(raw)));
});

/** 是否已有真实百分比（有则用定值填充，否则用不确定动画） */
const hasPercentage = computed(() => {
  const raw = props.snapshot?.percentage;
  return typeof raw === "number" && Number.isFinite(raw);
});

/** 进度轨道是否进入定值模式：有百分比且（已推进或已结束） */
const determinate = computed(() => hasPercentage.value && (percentage.value > 0 || finished.value));

/** 任务状态（RUNNING 为兜底：还没收到第一条推送时就是「进行中」） */
const taskStatus = computed(() => props.snapshot?.status || "RUNNING");

/** 是否已结束 */
const finished = computed(
  () => props.snapshot?.finished === true || taskStatus.value !== "RUNNING",
);

/** 是否允许取消：后端声明 + 任务仍在跑 + 不是「启动就失败」的兜底态 */
const canCancel = computed(
  () => props.cancellable && props.snapshot?.cancellable !== false && !finished.value,
);

/** 任务状态中文标签 */
const statusLabel = computed(() => {
  switch (taskStatus.value) {
    case "SUCCESS":
      return "已完成";
    case "FAILED":
      return "失败";
    case "CANCELLED":
      return "已取消";
    case "UNKNOWN":
      return "状态未知";
    default:
      return "进行中";
  }
});

/* =========================================================================
 * 最小化：收起弹窗、右下角保留一张进度卡片（任务继续，不是关闭）
 * ========================================================================= */

/** 是否已最小化 */
const minimized = ref(false);

/** 弹窗可见性：最小化时隐藏对话框本体，进度与任务继续 */
const dialogVisible = computed(() => props.modelValue && !minimized.value);

/** 最小化（结束后不再提供） */
function minimize(): void {
  if (!props.minimizable || finished.value) {
    return;
  }
  minimized.value = true;
}

/** 从右下角卡片还原弹窗 */
function restore(): void {
  minimized.value = false;
}

/** 弹窗整体关闭（结束）后复位最小化态，下次打开回到完整弹窗 */
watch(
  () => props.modelValue,
  (visible) => {
    if (!visible) {
      minimized.value = false;
    }
  },
);

/** 副标题：优先外部传入，其次用快照里的租户名/账号拼 */
const effectiveSubtitle = computed(() => {
  if (props.subtitle) {
    return props.subtitle;
  }
  const name = props.snapshot?.tenantName;
  const username = props.snapshot?.tenantUsername;
  if (name && username) {
    return `租户「${name}」· 账号 ${username}`;
  }
  return name ? `租户「${name}」` : "";
});

/** 进度条下方那一行「现在正在干什么」 */
const currentLine = computed(() => {
  const description = props.snapshot?.currentDescription;
  if (description) {
    return description;
  }
  const title = props.snapshot?.currentTitle;
  if (title) {
    return title;
  }
  return props.errorMessage ? "尚未开始" : "正在启动…";
});

/** 全部描述流水（展开详情时逐行显示） */
const detailLines = computed<string[]>(() => props.snapshot?.details ?? []);

/** 步骤状态归类：决定日志行的图标与色调 */
function stepTone(status?: string): "ok" | "err" | "run" | "wait" {
  switch (status) {
    case "SUCCESS":
    case "SKIPPED":
      return "ok";
    case "FAILED":
    case "ERROR":
      return "err";
    case "RUNNING":
      return "run";
    default:
      return "wait";
  }
}

/** 步骤状态中文标签（后端没给时兜底） */
function stepStatusLabel(status?: string): string {
  switch (status) {
    case "SUCCESS":
      return "已完成";
    case "SKIPPED":
      return "已跳过";
    case "ERROR":
      return "失败";
    case "FAILED":
      return "失败";
    case "CANCELLED":
      return "已取消";
    case "RUNNING":
      return "进行中";
    default:
      return "待执行";
  }
}

/** el-dialog 的显隐只单向受控：用户任何关闭动作都不emit，避免中途被关掉 */
function handleDialogVisible(): void {
  // 故意留空：不可关闭的弹窗不接受来自遮罩/ESC 的关闭请求
}

/** 点「取消」 */
function handleCancel(): void {
  if (!canCancel.value || props.cancelLoading) {
    return;
  }
  emit("cancel");
}

/** 点「关闭」（仅结束后） */
function handleClose(): void {
  if (!finished.value) {
    return;
  }
  emit("close");
  emit("update:modelValue", false);
}

/** 展开/收起详情 */
function toggleDetails(): void {
  detailsExpanded.value = !detailsExpanded.value;
}
</script>

<template>
  <FloatingLayout
    v-if="layout === 'floating'"
    :tasks="tasks ?? []"
    :auto-collapse="autoCollapse"
    @close="(taskId: string) => emit('close', taskId)"
  >
    <template v-if="$slots.actions" #actions><slot name="actions" /></template>
  </FloatingLayout>
  <template v-else>
  <el-dialog
    :model-value="dialogVisible"
    :title="title"
    width="640px"
    align-center
    class="re-progress-dialog"
    :show-close="false"
    :close-on-click-modal="false"
    :close-on-press-escape="false"
    :destroy-on-close="false"
    append-to-body
    @update:model-value="handleDialogVisible"
  >
    <!-- 头部：图示的部署卡头部（图标 + 标题/副标题 + 状态胶囊 + 最小化） -->
    <template #header>
      <div class="rpd-head">
        <span class="rpd-head__mark" aria-hidden="true"></span>
        <span class="rpd-head__text">
          <b class="rpd-head__title" :title="title">{{ title }}</b>
          <small v-if="effectiveSubtitle" class="rpd-head__sub" data-role="provision-subject" :title="effectiveSubtitle">{{ effectiveSubtitle }}</small>
          <small v-else class="rpd-head__sub">长任务执行中</small>
        </span>
        <span class="rpd-head__pill" :data-state="taskStatus" role="status" aria-live="polite">{{ statusLabel }}</span>
        <el-button
          v-if="minimizable && !finished"
          link
          class="rpd__min"
          :icon="Minus"
          aria-label="最小化"
          title="最小化"
          @click="minimize"
        />
      </div>
    </template>

    <div
      class="rpd"
      data-page="provision-progress"
      :data-status="taskStatus"
      :data-percent="percentage"
      :data-finished="finished ? '1' : '0'"
    >
      <!-- 启动就失败（连任务都没起来）：只给原因，不假装有进度 -->
      <div v-if="errorMessage" class="rpd__error" data-role="provision-error">
        <span class="rpd__error-icon">!</span>
        <span>{{ errorMessage }}</span>
      </div>

      <!-- 进度轨道：运行中且还没有真实进度时为两段不确定动画；有进度后淡出双段、淡入定值填充 -->
      <div
        class="rpd__track"
        :class="{ 'is-determinate': determinate }"
        role="progressbar"
        aria-label="任务进度"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="determinate ? percentage : undefined"
      >
        <span class="rpd__seg rpd__seg--a" aria-hidden="true"></span>
        <span class="rpd__seg rpd__seg--b" aria-hidden="true"></span>
        <span
          class="rpd__fill"
          aria-hidden="true"
          :data-state="taskStatus"
          :style="{ transform: `scaleX(${percentage / 100})` }"
        ></span>
      </div>
      <div class="rpd__meta" data-role="provision-current">
        <span class="rpd__meta-left" data-role="provision-current-desc">{{ currentLine }}</span>
        <span class="rpd__meta-right">{{ determinate ? `${percentage}%` : "" }}</span>
      </div>

      <!-- 结论（成功/失败/取消的原因） -->
      <div
        v-if="snapshot?.message"
        class="rpd__message"
        :data-tone="taskStatus"
        data-role="provision-message"
      >
        {{ snapshot.message }}
      </div>

      <!-- 日志：步骤行（运行中 spinner / 完成对勾 / 失败叉 / 待执行点），保留 data-step-* 钩子 -->
      <ol v-if="effectiveSteps.length" class="rpd__log" data-role="provision-steps" aria-label="任务步骤">
        <li
          v-for="step in effectiveSteps"
          :key="step.key"
          class="rpd__log-row"
          :class="`is-${stepTone(step.status)}`"
          :data-step-key="step.key"
          :data-step-status="step.status || 'WAIT'"
        >
          <span class="rpd__log-state" aria-hidden="true">
            <el-icon v-if="stepTone(step.status) === 'ok'" :size="12"><Check /></el-icon>
            <el-icon v-else-if="stepTone(step.status) === 'err'" :size="12"><Close /></el-icon>
            <i v-else-if="stepTone(step.status) === 'run'" class="rpd__log-spin"></i>
            <i v-else class="rpd__log-dot"></i>
          </span>
          <span class="rpd__log-text">{{ step.title }}</span>
          <span v-if="step.detail" class="rpd__log-detail">{{ step.detail }}</span>
          <span class="rpd__log-note">{{ step.statusLabel || stepStatusLabel(step.status) }}</span>
        </li>
      </ol>

      <!-- 展开详情：全部描述（含每一步的说明与结果），按时间顺序 -->
      <div class="rpd__details-toggle">
        <button
          type="button"
          class="rpd__link"
          data-action="provision-toggle-details"
          :aria-expanded="detailsExpanded"
          @click="toggleDetails"
        >
          {{ detailsExpanded ? "收起详情" : "展开详情" }}
          <span class="rpd__link-count">({{ detailLines.length }})</span>
        </button>
      </div>

      <div
        v-if="detailsExpanded"
        class="rpd__details"
        data-role="provision-details"
      >
        <div v-if="!detailLines.length" class="rpd__details-empty">暂无描述</div>
        <div
          v-for="(line, index) in detailLines"
          :key="index"
          class="rpd__detail-line"
          data-role="provision-detail-line"
        >
          {{ line }}
        </div>
      </div>
    </div>

    <template #footer>
      <div class="rpd__footer">
        <el-button
          v-if="canCancel"
          type="danger"
          plain
          class="rpd__action rpd__action--cancel"
          data-action="provision-cancel"
          :loading="cancelLoading"
          @click="handleCancel"
        >
          {{ cancelText }}
        </el-button>
        <el-button
          v-if="finished"
          type="primary"
          class="rpd__action"
          data-action="provision-close"
          @click="handleClose"
        >
          {{ closeText }}
        </el-button>
        <span v-if="!canCancel && !finished" class="rpd__footer-hint">
          任务执行中，完成后可关闭
        </span>
      </div>
    </template>
  </el-dialog>

  <!-- 最小化卡片：图示的堆叠卡片样式（运行中主色、完成绿、失败红），点卡片还原弹窗 -->
  <Teleport to="body">
    <div
      v-if="modelValue && minimized"
      class="rpd-min"
      role="status"
      data-role="provision-minimized"
      @click="restore"
    >
      <span class="rpd-min__state" :data-state="taskStatus">
        <el-icon v-if="finished && taskStatus === 'SUCCESS'" :size="12"><Check /></el-icon>
        <el-icon v-else-if="finished" :size="12"><Close /></el-icon>
        <i v-else class="rpd-min__dot"></i>
      </span>
      <span class="rpd-min__body">
        <span class="rpd-min__title" :title="title">{{ title }}</span>
        <span class="rpd-min__meta">{{ statusLabel }} · {{ percentage }}%</span>
      </span>
      <el-button link class="rpd-min__restore" @click.stop="restore">还原</el-button>
      <el-button
        v-if="finished"
        link
        class="rpd-min__close"
        :icon="Close"
        aria-label="关闭"
        title="关闭"
        @click.stop="handleClose"
      />
      <span class="rpd-min__bar" aria-hidden="true">
        <i :style="{ width: percentage + '%' }" :data-state="taskStatus" />
      </span>
    </div>
  </Teleport>
  </template>
</template>

<style scoped lang="scss">
.rpd {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

/* ===== 头部（图示部署卡）：图标 + 标题/副标题 + 状态胶囊 + 最小化 ===== */
.rpd-head {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.rpd-head__mark {
  position: relative;
  flex: none;
  width: 36px;
  height: 36px;
  border-radius: var(--radius-lg, var(--el-border-radius-base));
  background: var(--text-primary, var(--el-text-color-primary));
}

.rpd-head__mark::after {
  content: "";
  position: absolute;
  left: 10px;
  top: 11px;
  border-left: 8px solid transparent;
  border-right: 8px solid transparent;
  border-bottom: 14px solid var(--bg-container, var(--el-bg-color));
}

.rpd-head__text {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.rpd-head__title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 15.5px;
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--text-primary, var(--el-text-color-primary));
}

.rpd-head__sub {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-tertiary, var(--el-text-color-secondary));
}

.rpd-head__pill {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  margin-left: auto;
  padding: 0 10px;
  border-radius: var(--el-radius-full, 999px);
  background: color-mix(in srgb, var(--brand-500, var(--el-color-primary)) 14%, transparent);
  color: var(--brand-500, var(--el-color-primary));
  font-size: 12px;
  font-weight: 700;
  /* 状态胶囊换色时过渡，避免文案与底色硬跳 */
  transition:
    background-color 0.4s var(--ease-out, ease-out),
    color 0.4s var(--ease-out, ease-out);
}

.rpd-head__pill::before {
  content: "";
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: currentColor;
  animation: rpd-pulse 1.2s ease-in-out infinite;
}

.rpd-head__pill[data-state="SUCCESS"] {
  background: color-mix(in srgb, var(--status-success, var(--el-color-success)) 14%, transparent);
  color: var(--status-success, var(--el-color-success));
}

.rpd-head__pill[data-state="FAILED"] {
  background: color-mix(in srgb, var(--status-error, var(--el-color-danger)) 14%, transparent);
  color: var(--status-error, var(--el-color-danger));
}

.rpd-head__pill[data-state="CANCELLED"],
.rpd-head__pill[data-state="UNKNOWN"] {
  background: color-mix(in srgb, var(--status-warning, var(--el-color-warning)) 14%, transparent);
  color: var(--status-warning, var(--el-color-warning));
}

.rpd-head__pill[data-state="SUCCESS"]::before,
.rpd-head__pill[data-state="FAILED"]::before,
.rpd-head__pill[data-state="CANCELLED"]::before,
.rpd-head__pill[data-state="UNKNOWN"]::before {
  animation: none;
}

.rpd__min {
  flex: none;
}

.rpd__error {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  padding: 10px 12px;
  border-radius: 8px;
  font-size: 13px;
  line-height: 1.6;
  color: var(--el-color-danger);
  background: var(--el-color-danger-light-9);
}

.rpd__error-icon {
  flex: none;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--el-color-danger);
  color: var(--text-inverse);
  font-size: 12px;
  line-height: 18px;
  text-align: center;
}

/* ===== 进度轨道：不确定双段动画 → 定值填充 ===== */
.rpd__track {
  position: relative;
  height: 6px;
  margin: 18px 0 6px;
  border-radius: 3px;
  background: var(--bg-fill, var(--el-fill-color-light));
  overflow: hidden;
}

.rpd__seg {
  position: absolute;
  top: 0;
  bottom: 0;
  border-radius: inherit;
  background: var(--brand-500, var(--el-color-primary));
  /* 切到定值填充时双段淡出，而不是瞬间消失 */
  opacity: 1;
  transition: opacity 0.4s var(--ease-out, ease-out);
}

.rpd__track.is-determinate .rpd__seg {
  opacity: 0;
  /* 淡出后停帧，别让隐藏的常驻动画白烧合成帧 */
  animation-play-state: paused;
}

.rpd__seg--a {
  animation: rpd-seg-a 1.6s cubic-bezier(0.65, 0.05, 0.35, 1) infinite;
}

.rpd__seg--b {
  animation: rpd-seg-b 1.6s cubic-bezier(0.25, 0.6, 0.4, 1) 0.55s infinite;
}

@keyframes rpd-seg-a {
  0% {
    left: -35%;
    right: 100%;
  }
  60% {
    left: 100%;
    right: -90%;
  }
  100% {
    left: 100%;
    right: -90%;
  }
}

@keyframes rpd-seg-b {
  0% {
    left: -200%;
    right: 100%;
  }
  60% {
    left: 107%;
    right: -8%;
  }
  100% {
    left: 107%;
    right: -8%;
  }
}

.rpd__fill {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 100%;
  border-radius: inherit;
  background: var(--brand-500, var(--el-color-primary));
  transform-origin: 0 50%;
  /* 定值填充淡入，随后每条快照按百分比推进 */
  opacity: 0;
  transition:
    transform 0.5s var(--ease-out, ease-out),
    opacity 0.3s var(--ease-out, ease-out),
    background-color 0.4s var(--ease-out, ease-out);
}

.rpd__track.is-determinate .rpd__fill {
  opacity: 1;
}

.rpd__fill[data-state="SUCCESS"] {
  background: var(--status-success, var(--el-color-success));
}

.rpd__fill[data-state="FAILED"] {
  background: var(--status-error, var(--el-color-danger));
}

.rpd__fill[data-state="CANCELLED"],
.rpd__fill[data-state="UNKNOWN"] {
  background: var(--status-warning, var(--el-color-warning));
}

.rpd__meta {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-tertiary, var(--el-text-color-secondary));
  font-variant-numeric: tabular-nums;
}

.rpd__meta-left {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rpd__meta-right {
  flex: none;
}

.rpd__message {
  padding: 10px 12px;
  border-radius: 8px;
  font-size: 13px;
  line-height: 1.6;
  word-break: break-word;
  background: var(--el-color-primary-light-9);
  color: var(--el-text-color-primary);
}

.rpd__message[data-tone="SUCCESS"] {
  background: var(--el-color-success-light-9);
}

.rpd__message[data-tone="FAILED"] {
  background: var(--el-color-danger-light-9);
}

.rpd__message[data-tone="CANCELLED"] {
  background: var(--el-color-warning-light-9);
}

/* ===== 日志：步骤行（图示的浅色日志卡，最新的状态一目了然） ===== */
.rpd__log {
  display: flex;
  flex-direction: column;
  gap: 7px;
  max-height: 220px;
  margin: 12px 0 0;
  padding: 12px;
  border-radius: var(--radius-lg, var(--el-border-radius-base));
  background: var(--bg-fill, var(--el-fill-color-light));
  list-style: none;
  overflow-y: auto;
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.4;
}

.rpd__log-row {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--text-secondary, var(--el-text-color-regular));
  /* 新步骤像日志一样从下方浮入；按 step.key 复用，状态变化不重播 */
  animation: rpd-log-in 0.34s var(--ease-out, ease-out) both;
}

@keyframes rpd-log-in {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
}

.rpd__log-row.is-ok {
  color: var(--text-tertiary, var(--el-text-color-secondary));
}

.rpd__log-row.is-run {
  color: var(--text-primary, var(--el-text-color-primary));
}

.rpd__log-state {
  position: relative;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  color: var(--status-success, var(--el-color-success));
}

.rpd__log-row.is-err .rpd__log-state {
  color: var(--status-error, var(--el-color-danger));
}

.rpd__log-spin {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 2px solid var(--brand-500, var(--el-color-primary));
  border-right-color: transparent;
  animation: rpd-spin 0.7s linear infinite;
}

.rpd__log-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--border-default, var(--el-border-color));
}

@keyframes rpd-spin {
  to {
    transform: rotate(360deg);
  }
}

.rpd__log-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rpd__log-detail {
  flex: 1 1 100%;
  font-size: 12px;
  color: var(--text-tertiary, var(--el-text-color-secondary));
  word-break: break-word;
}

.rpd__log-note {
  flex: none;
  margin-left: auto;
  font-size: 11.5px;
  color: var(--text-tertiary, var(--el-text-color-secondary));
}

@keyframes rpd-pulse {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.35;
  }
}

.rpd__details-toggle {
  display: flex;
  justify-content: flex-start;
}

.rpd__link {
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
  font-size: 13px;
  color: var(--el-color-primary);
}

.rpd__link-count {
  color: var(--el-text-color-secondary);
}

.rpd__details {
  max-height: 200px;
  overflow-y: auto;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--el-border-color-lighter);
  background: var(--el-fill-color-blank);
  font-family: var(--el-font-family-mono, ui-monospace, SFMono-Regular, Consolas, monospace);
  font-size: 12px;
  line-height: 1.7;
  color: var(--el-text-color-regular);
}

.rpd__detail-line {
  white-space: pre-wrap;
  word-break: break-word;
}

.rpd__details-empty {
  color: var(--el-text-color-placeholder);
}

.rpd__footer {
  display: flex;
  justify-content: center;
  gap: 8px;
  align-items: center;
}

/* 底部动作：图示的全宽主按钮（44px / 大圆角 / 粗体） */
.rpd__action {
  width: 100%;
  height: 44px;
  border-radius: var(--radius-lg, 14px);
  font-weight: 700;
}

.rpd__footer :deep(.el-button + .el-button) {
  margin-left: 0;
}

.rpd__footer-hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

/* =========================================================================
 * 最小化卡片（图示堆叠样式，颜色全部取 koi 令牌）
 * ========================================================================= */

.rpd-min {
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: 3000;
  display: flex;
  align-items: center;
  gap: 10px;
  width: 320px;
  max-width: calc(100vw - 32px);
  padding: 12px 14px 16px;
  border: 1px solid var(--border-subtle, var(--el-border-color-lighter));
  border-radius: var(--radius-xl, 16px);
  background: var(--bg-container, var(--el-bg-color));
  box-shadow: var(--shadow-lg, var(--el-box-shadow));
  cursor: pointer;
  animation: rpd-min-in 0.3s var(--ease-out, ease-out);
  transition:
    transform 0.2s var(--ease-out, ease-out),
    box-shadow 0.2s var(--ease-out, ease-out);
}

.rpd-min:hover {
  transform: translateY(-1px);
  box-shadow: var(--shadow-md, var(--el-box-shadow-light));
}

.rpd-min__state {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--brand-500, var(--el-color-primary)) 14%, transparent);
  color: var(--brand-500, var(--el-color-primary));
}

.rpd-min__state[data-state="SUCCESS"] {
  background: var(--status-success, var(--el-color-success));
  color: var(--text-inverse);
}

.rpd-min__state[data-state="FAILED"] {
  background: var(--status-error, var(--el-color-danger));
  color: var(--text-inverse);
}

.rpd-min__state[data-state="CANCELLED"],
.rpd-min__state[data-state="UNKNOWN"] {
  background: var(--status-warning, var(--el-color-warning));
  color: var(--text-inverse);
}

.rpd-min__dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--brand-500, var(--el-color-primary));
  animation: rpd-pulse 1.2s ease-in-out infinite;
}

.rpd-min__body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.rpd-min__title {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary, var(--el-text-color-primary));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rpd-min__meta {
  font-size: 12px;
  color: var(--text-tertiary, var(--el-text-color-secondary));
}

.rpd-min__restore,
.rpd-min__close {
  flex: none;
}

.rpd-min__bar {
  position: absolute;
  left: 14px;
  right: 14px;
  bottom: 6px;
  height: 2px;
  border-radius: 2px;
  background: var(--bg-fill, var(--el-fill-color-light));
  overflow: hidden;
}

.rpd-min__bar i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--brand-500, var(--el-color-primary));
  transition: width 0.4s var(--ease-out, ease-out);
}

.rpd-min__bar i[data-state="SUCCESS"] {
  background: var(--status-success, var(--el-color-success));
}

.rpd-min__bar i[data-state="FAILED"] {
  background: var(--status-error, var(--el-color-danger));
}

.rpd-min__bar i[data-state="CANCELLED"],
.rpd-min__bar i[data-state="UNKNOWN"] {
  background: var(--status-warning, var(--el-color-warning));
}

@keyframes rpd-min-in {
  from {
    opacity: 0;
    transform: translateY(16px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

/* 尊重系统「减少动态效果」偏好 */
@media (prefers-reduced-motion: reduce) {
  .rpd__seg--a,
  .rpd__seg--b,
  .rpd__log-spin,
  .rpd__log-row,
  .rpd-head__pill::before,
  .rpd-min__dot {
    animation: none;
  }
  /* 动画关掉后双段会失去位移，留一段静止指示条，免得进度轨道全空 */
  .rpd__seg--a {
    left: 0;
    right: 62%;
  }
  .rpd__seg,
  .rpd-head__pill,
  .rpd__fill,
  .rpd-min__bar i {
    transition: none;
  }
  .rpd-min {
    animation: none;
    transition: none;
  }
  .rpd-min:hover {
    transform: none;
  }
}
</style>
