<script setup lang="ts">
/**
 * ReProgressFloatingLayout —— 多任务堆叠的过程任务浮层（ReProgressDialog layout="floating" 的实现）
 *
 * 用于长耗时操作（项目启停/升级/备份/回滚、软件安装）实时展示：
 * 进度条 + 当前步骤 + 终端风格日志（自动滚底）+ 结果状态。
 *
 * 多个任务只渲染「一个」浮层：
 * - 标题栏可左右切换任务（显示 当前/总数），新任务产生时自动切到最新
 * - 标题栏下方任务条按任务显示状态色（运行中呼吸 / 成功 / 失败），点击即切换
 * - 可最小化为图示的堆叠卡片（最新一张完整、旧的向上露出边，悬停展开完整列表），默认停靠右下角
 * - 标题栏可拖拽，自动限制在视口内
 * - 纯展示组件：任务数据通过 tasks 传入，关闭通过事件回调（通用、不绑定业务）
 * - 底部可选动作插槽 {@code #actions}：取消 / 重试 / 定位等业务按钮由使用方提供
 *
 * @author CH
 * @since 4.0.0.42
 */
import { computed, ref, watch } from "vue";
import ProgressTrack from "../ProgressTrack.vue";

defineOptions({ name: "ReProgressFloatingLayout" });

/**
 * 任务数据（与业务侧 ProcessTask 结构对齐）
 */
interface ProcessTaskData {
  taskId: string;
  title: string;
  operation: string;
  phase: string;
  currentStep: string;
  progress: number;
  logs: string[];
  finished: boolean;
  success: boolean;
  message: string;
}

const props = withDefaults(
  defineProps<{
    /** 全部任务（容器内部切换展示） */
    tasks: ProcessTaskData[];
    /**
     * 最小化且存在多个任务时，是否自动折叠为「单个最新胶囊」：
     * 鼠标悬停展开全部，移开后延迟折叠回单个（默认开启）。
     */
    autoCollapse?: boolean;
  }>(),
  { autoCollapse: true },
);

const emit = defineEmits<{
  (e: "close", taskId: string): void;
}>();

/**
 * 展开尺寸
 */
const PANEL_W = 380;
const PANEL_H = 440;
const MIN_H = 46;
const GAP = 16;

const rootEl = ref<HTMLElement>();
const logEl = ref<HTMLElement>();

/** 容器内部状态：当前任务下标 / 最小化 / 拖拽坐标 */
const activeIndex = ref(0);
const minimized = ref(false);
const pos = ref<{ x: number; y: number } | null>(null);

/**
 * 操作中文标签
 */
const opLabel: Record<string, string> = {
  start: "启动",
  stop: "停止",
  restart: "重启",
  upgrade: "升级",
  backup: "备份",
  restore: "恢复",
  rollback: "回滚",
  install: "安装",
  copy: "复制",
  sync: "同步",
};

function opText(t: ProcessTaskData): string {
  return opLabel[t.operation] ?? t.operation ?? "操作";
}

/**
 * 当前展示任务（带边界保护）
 */
const activeTask = computed<ProcessTaskData | undefined>(() => {
  if (!props.tasks.length) {
    return undefined;
  }
  const i = Math.min(activeIndex.value, props.tasks.length - 1);
  return props.tasks[i];
});

const operationText = computed(() => (activeTask.value ? opText(activeTask.value) : "操作"));

/**
 * el-progress 状态
 */
const progressStatus = computed<"" | "success" | "exception">(() => {
  if (!activeTask.value || !activeTask.value.finished) {
    return "";
  }
  return activeTask.value.success ? "success" : "exception";
});

/** 进行中任务数 */
const runningCount = computed(() => props.tasks.filter((t) => !t.finished).length);

/** 运行中的百分比文本（终态由 el-progress 自己的对勾/叉号表达，不再叠文本） */
const progressPercent = computed(() => {
  const raw = activeTask.value?.progress;
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round(raw)));
});

/**
 * 任务数组变化：新任务加入时切到最新；下标越界时回收
 */
watch(
  () => props.tasks.length,
  (n, old) => {
    if (n === 0) {
      return;
    }
    if (n > (old ?? 0)) {
      activeIndex.value = n - 1;
      // 最小化态：新任务以胶囊追加（不强制展开，尊重用户的最小化选择）；
      // 非最小化态本就展示最新任务。
    } else if (activeIndex.value > n - 1) {
      activeIndex.value = n - 1;
    }
  },
  { immediate: true },
);

function prevTask(): void {
  if (props.tasks.length < 2) return;
  activeIndex.value = (activeIndex.value - 1 + props.tasks.length) % props.tasks.length;
}
function nextTask(): void {
  if (props.tasks.length < 2) return;
  activeIndex.value = (activeIndex.value + 1) % props.tasks.length;
}
function selectTask(i: number): void {
  activeIndex.value = i;
}

/**
 * 浮层定位：拖拽后用绝对坐标，否则默认右下角（单一浮层，不再按序号堆叠）
 */
const panelStyle = computed(() => {
  if (pos.value) {
    return { left: `${pos.value.x}px`, top: `${pos.value.y}px` };
  }
  return { right: `${GAP}px`, bottom: `${GAP}px` };
});

/**
 * 标题栏拖拽
 */
function startDrag(event: MouseEvent): void {
  const root = rootEl.value;
  if (!root) {
    return;
  }
  event.preventDefault();
  const startX = event.clientX;
  const startY = event.clientY;
  const rect = root.getBoundingClientRect();
  const origX = rect.left;
  const origY = rect.top;

  const move = (ev: MouseEvent): void => {
    const maxX = window.innerWidth - 120;
    const maxY = window.innerHeight - MIN_H;
    let nx = origX + (ev.clientX - startX);
    let ny = origY + (ev.clientY - startY);
    nx = Math.max(-PANEL_W + 120, Math.min(maxX, nx));
    ny = Math.max(0, Math.min(maxY, ny));
    pos.value = { x: nx, y: ny };
  };
  const up = (): void => {
    document.removeEventListener("mousemove", move);
    document.removeEventListener("mouseup", up);
  };
  document.addEventListener("mousemove", move);
  document.addEventListener("mouseup", up);
}

/**
 * 日志自动滚底（切换任务或有新行时）
 */
watch(
  [() => activeTask.value?.taskId, () => activeTask.value?.logs.length],
  () => {
    if (logEl.value && activeTask.value) {
      logEl.value.scrollTop = logEl.value.scrollHeight;
    }
  },
);

function onClose(): void {
  if (activeTask.value) {
    emit("close", activeTask.value.taskId);
  }
}
function closeTask(taskId: string): void {
  emit("close", taskId);
}
function toggleMinimize(): void {
  minimized.value = !minimized.value;
}

/** 从胶囊「立即查看」：切到该任务并展开完整面板 */
function viewTask(i: number): void {
  activeIndex.value = i;
  minimized.value = false;
}

/** 胶囊粗体状态文案：启动中 / 启动完成 / 启动失败 */
function pillStatusText(t: ProcessTaskData): string {
  const op = opText(t);
  if (!t.finished) {
    return `${op}中`;
  }
  return t.success ? `${op}完成` : `${op}失败`;
}

/**
 * 最小化堆叠「最多显示胶囊数」：仅渲染最近的 N 个，更早的折叠为提示胶囊
 */
const MAX_PILLS = 5;

/** 折叠后被收起的更早任务数 */
const hiddenCount = computed(() => Math.max(0, props.tasks.length - MAX_PILLS));

/** 实际渲染的胶囊（携带任务在 tasks 中的原始下标，供 viewTask 使用） */
const visiblePills = computed(() => {
  const n = props.tasks.length;
  const start = Math.max(0, n - MAX_PILLS);
  const out: { t: ProcessTaskData; i: number }[] = [];
  for (let i = start; i < n; i++) {
    out.push({ t: props.tasks[i], i });
  }
  return out;
});

/** 点击「+N 个更早」：展开面板并定位到最早任务（面板内任务条可切换全部） */
function showOldest(): void {
  activeIndex.value = 0;
  minimized.value = false;
}

/* =========================================================================
 * 自动折叠（autoCollapse）
 * 多任务最小化时只显示最新一个胶囊；鼠标悬停展开全部，移开延迟折叠。
 * ========================================================================= */

/** 堆叠是否处于悬停展开态 */
const stackHovered = ref(false);
let leaveTimer: ReturnType<typeof setTimeout> | null = null;

function onStackEnter(): void {
  if (leaveTimer) {
    clearTimeout(leaveTimer);
    leaveTimer = null;
  }
  stackHovered.value = true;
}

function onStackLeave(): void {
  if (leaveTimer) {
    clearTimeout(leaveTimer);
  }
  // 短暂延迟，避免在胶囊间隙移动时闪烁
  leaveTimer = setTimeout(() => {
    stackHovered.value = false;
    leaveTimer = null;
  }, 200);
}

/* =========================================================================
 * 最小化堆叠（图示）：最新一张完整显示，旧的向上露出边；悬停展开为完整列表
 * ========================================================================= */

/** 旧卡片每张向上露出的高度 */
const DECK_PEEK = 11;
/** 堆叠态最多露出几张，更早的用角标计数 */
const DECK_MAX = 3;
/** 卡片高度（与 .rp-pill 实际高度一致；进度条内嵌在卡片底部） */
const PILL_H = 58;

/** 堆叠态 = 最小化 + 允许自动折叠 + 未悬停 */
const deckMode = computed(() => minimized.value && props.autoCollapse && !stackHovered.value);

/** 堆叠态渲染的卡片：最新的在最前（bottom:0），最多 DECK_MAX 张 */
const deckPills = computed(() => {
  const n = props.tasks.length;
  const start = Math.max(0, n - DECK_MAX);
  const out: { t: ProcessTaskData; i: number }[] = [];
  for (let i = start; i < n; i++) {
    out.push({ t: props.tasks[i], i });
  }
  return out;
});

/** 堆叠态被收起的更早任务数（右下角 +N 角标） */
const deckHiddenCount = computed(() => Math.max(0, props.tasks.length - DECK_MAX));

/** 堆叠容器高度：一张完整卡片 + 旧卡片露出的边 */
const deckHeight = computed(() => PILL_H + Math.max(0, deckPills.value.length - 1) * DECK_PEEK);

/** 单张卡片的堆叠位移/缩放（pos 越大越靠前；depth=0 是最新一张） */
function deckStyle(pos: number): Record<string, string> {
  const depth = deckPills.value.length - 1 - pos;
  return {
    "--deck-y": String(depth * DECK_PEEK),
    "--deck-s": String(1 - depth * 0.055),
    zIndex: String(20 - depth),
  };
}

/** 卡片底部进度条宽度 */
function pillProgress(t: ProcessTaskData): number {
  return Math.max(0, Math.min(100, t.progress ?? 0));
}
</script>

<template>
  <div
    v-if="activeTask"
    ref="rootEl"
    :class="['re-process', { 're-process--min': minimized,
      're-process--running': activeTask && !activeTask.finished,
      're-process--success': activeTask && activeTask.finished && activeTask.success,
      're-process--error': activeTask && activeTask.finished && !activeTask.success }]"
    :style="panelStyle"
  >
    <!-- 紧凑操作单命令行：不再使用独立大 header，拖拽与任务控制合并在同一行。 -->
    <div v-if="!minimized" class="re-process__command" @mousedown="startDrag">
      <span class="re-process__state" :class="{ 'is-spin': activeTask && !activeTask.finished,
        'is-ok': activeTask && activeTask.finished && activeTask.success,
        'is-err': activeTask && activeTask.finished && !activeTask.success }">
        <svg v-if="!activeTask.finished" class="ic-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-6.2-8.55" /></svg>
        <svg v-else-if="activeTask.success" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5" /></svg>
        <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
      </span>
      <span class="re-process__command-main">
        <span class="re-process__command-kicker">{{ operationText }} · 过程任务</span>
        <span class="re-process__command-title" :title="activeTask.title">{{ activeTask.title }}</span>
      </span>
      <span class="re-process__command-phase">{{ activeTask.phase }}</span>

      <div class="re-process__bar-actions" @mousedown.stop>
        <!-- 多任务切换 -->
        <template v-if="tasks.length > 1">
          <button class="re-process__switch" type="button" title="上一个任务" @click="prevTask">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
          </button>
          <span class="re-process__count">{{ activeIndex + 1 }}/{{ tasks.length }}</span>
          <button class="re-process__switch" type="button" title="下一个任务" @click="nextTask">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6" /></svg>
          </button>
          <span class="re-process__switch-gap" />
        </template>
        <button class="re-process__btn" type="button" :title="minimized ? '还原' : '最小化'" @click="toggleMinimize">
          <svg v-if="!minimized" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 12h14" /></svg>
          <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 14h16" /></svg>
        </button>
        <button class="re-process__btn re-process__btn--close" type="button" title="关闭当前任务" @click="onClose">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
        </button>
      </div>
    </div>

    <!-- 多任务状态条 -->
    <div v-if="!minimized && tasks.length > 1" class="task-tabs" @mousedown.stop>
      <button
        v-for="(t, i) in tasks"
        :key="t.taskId"
        type="button"
        :class="['task-tab', { 'is-active': i === activeIndex,
          'is-run': !t.finished, 'is-ok': t.finished && t.success, 'is-err': t.finished && !t.success }]"
        :title="opText(t) + ' · ' + t.title"
        @click="selectTask(i)"
      >
        <span class="task-tab__dot" />
        <span class="task-tab__label">{{ opText(t) }} · {{ t.title }}</span>
      </button>
    </div>

    <!-- 最小化态：图示的堆叠卡片（最新一张完整、旧的向上露出边），悬停展开为完整列表 -->
    <div
      v-if="minimized"
      class="re-process__stack"
      :class="{ 're-process__stack--deck': deckMode }"
      :style="deckMode ? { height: deckHeight + 'px' } : undefined"
      @mouseenter="onStackEnter"
      @mouseleave="onStackLeave"
    >
      <!-- 超出最大显示数量：折叠为「+N 个更早」，点击展开面板（仅展开态显示） -->
      <button v-if="!deckMode && hiddenCount > 0" class="rp-pill rp-pill--more" type="button"
        :title="'还有 ' + hiddenCount + ' 个更早任务'" @click="showOldest">
        <span class="rp-pill__state rp-pill__state--muted">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M13 6l-6 6 6 6M20 6l-6 6 6 6" /></svg>
        </span>
        <span class="rp-pill__body">
          <span class="rp-pill__status">+{{ hiddenCount }} 个更早任务…</span>
          <span class="rp-pill__name">点击展开查看全部</span>
        </span>
      </button>

      <div
        v-for="(entry, pos) in deckMode ? deckPills : visiblePills"
        :key="entry.t.taskId"
        :class="['rp-pill', { 'is-run': !entry.t.finished, 'is-ok': entry.t.finished && entry.t.success, 'is-err': entry.t.finished && !entry.t.success }]"
        :style="deckMode ? deckStyle(pos) : undefined"
      >
        <!-- 堆叠态：更早任务的角标，提示还有 N 个 -->
        <span v-if="deckMode && pos === deckPills.length - 1 && deckHiddenCount > 0" class="rp-pill__count-badge">+{{ deckHiddenCount }}</span>
        <span class="rp-pill__state">
          <svg v-if="!entry.t.finished" class="ic-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-6.2-8.55" /></svg>
          <svg v-else-if="entry.t.success" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5" /></svg>
          <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
        </span>

        <span class="rp-pill__body" :title="pillStatusText(entry.t) + ' · ' + entry.t.title" @click="viewTask(entry.i)">
          <span class="rp-pill__status">{{ pillStatusText(entry.t) }}</span>
          <span class="rp-pill__name">{{ entry.t.title }}</span>
        </span>

        <button class="rp-pill__view" type="button" title="展开完整进度" @click="viewTask(entry.i)">立即查看</button>
        <button class="rp-pill__close" type="button" title="关闭" @click.stop="closeTask(entry.t.taskId)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
        </button>

        <!-- 卡片底部细进度条：与图示一致，运行中主色、完成绿、失败红 -->
        <span class="rp-pill__bar" aria-hidden="true">
          <i :style="{ width: pillProgress(entry.t) + '%' }"
            :data-tone="entry.t.finished ? (entry.t.success ? 'ok' : 'err') : 'run'" />
        </span>
      </div>
    </div>

    <!-- 展开内容：左侧证据日志，右侧固定动作面板。最小化态完全复用原堆叠实现。 -->
    <template v-else>
      <div class="re-process__content">
        <div class="re-process__sheet-grid" :class="{ 'has-actions': $slots.actions }">
          <div class="re-process__sheet-main">
            <div class="re-process__head">
              <!-- 运行中：与弹窗共用同一套「双段扫描 → 定值填充」轨道 -->
              <div v-if="!activeTask.finished" class="re-process__progress">
                <ProgressTrack class="re-process__track" :percentage="activeTask.progress" />
                <span class="re-process__pct">{{ progressPercent }}%</span>
              </div>
              <!-- 终态：保留 el-progress 的对勾 / 叉号，业务侧的终态断言依赖它 -->
              <el-progress
                v-else
                :percentage="activeTask.progress"
                :status="progressStatus"
                :stroke-width="8"
              />
              <div class="re-process__step">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9" opacity="0.4" /><path d="M12 7v5l3 2" /></svg>
                <span>{{ activeTask.currentStep }}</span>
              </div>
            </div>

            <div ref="logEl" class="re-process__terminal">
              <div class="re-process__terminal-label">执行证据</div>
              <div v-for="(line, i) in activeTask.logs" :key="i" class="re-process__log-line">{{ line || ' ' }}</div>
            </div>
          </div>

          <!-- 业务动作（取消 / 重试 / 定位…）：组件不认识业务语义，只留一个位置；
               槽内拿到当前任务，宿主据此渲染该任务注册的动作 -->
          <aside v-if="$slots.actions" class="re-process__action-panel">
            <span class="re-process__action-label">可用动作</span>
            <div class="re-process__actions">
              <slot name="actions" :task="activeTask" />
            </div>
          </aside>
        </div>

        <div v-if="activeTask.finished" class="re-process__result" :class="activeTask.success ? 'is-ok' : 'is-err'">
          <svg v-if="activeTask.success" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.1V12a10 10 0 1 1-5.9-9.1" /><path d="M22 4L12 14l-3-3" /></svg>
          <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="12" r="10" /><path d="M12 8v5M12 16h.01" /></svg>
          <span>{{ activeTask.success ? "操作成功" : "操作失败" }}<template v-if="activeTask.message">：{{ activeTask.message }}</template></span>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.re-process {
  position: fixed;
  z-index: 3000;
  width: 420px;
  height: 360px;
  display: flex;
  flex-direction: column;
  background: var(--bg-container);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-overlay);
  overflow: hidden;
}
.re-process--running { border-top: 2px solid var(--brand-500); }
.re-process--success { border-top: 2px solid var(--status-success); }
.re-process--error { border-top: 2px solid var(--status-error); }

/**
 * 最小化 / 堆叠态：根节点只承担定位（position: fixed + 拖拽坐标），
 * 不画任何外壳 —— 视觉上只剩「共 N 个任务」工具条 + 一叠胶囊。
 *
 * <p><b>必须放在状态类之后</b>：`.re-process--min` 与 `.re-process--running`
 * 特异度相同（都是一个类），普通顺序下后面的 `border-top` 会把前面 `border: none`
 * 的 top 边重新画回来，最小化时胶囊外面就残留一条 2px 品牌色描边（顶部包边）。</p>
 */
.re-process--min {
  width: auto;
  height: auto;
  background: transparent;
  border: none;
  border-top: none;
  border-radius: 0;
  box-shadow: none;
  overflow: visible;
}

.re-process__command {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: 44px;
  padding: 6px 8px 6px 12px;
  background: var(--bg-subtle);
  border-bottom: 1px solid var(--border-subtle);
  cursor: move;
  user-select: none;
  flex-shrink: 0;
}
.re-process__state {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  flex-shrink: 0;
}
.re-process__state svg { width: 18px; height: 18px; }
.re-process__state.is-spin { color: var(--brand-500); }
.re-process__state.is-ok { color: var(--status-success); }
.re-process__state.is-err { color: var(--status-error); }
.ic-spin { animation: re-spin 0.9s linear infinite; }
@keyframes re-spin { to { transform: rotate(360deg); } }

.re-process__command-main {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 1px;
}
.re-process__command-kicker {
  color: var(--text-tertiary);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: .08em;
  line-height: 1.15;
  text-transform: uppercase;
}
.re-process__command-title {
  color: var(--text-primary);
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.re-process__command-phase {
  flex: none;
  max-width: 82px;
  overflow: hidden;
  color: var(--text-secondary);
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.re-process__bar-actions { display: flex; align-items: center; gap: 1px; flex-shrink: 0; }
.re-process__switch-gap { width: 6px; }
.re-process__count {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-secondary);
  min-width: 30px;
  text-align: center;
}
.re-process__switch,
.re-process__btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border: none;
  background: transparent;
  border-radius: 6px;
  color: var(--text-secondary);
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}
.re-process__switch svg,
.re-process__btn svg { width: 15px; height: 15px; }
.re-process__switch:hover,
.re-process__btn:hover { background: var(--bg-hover); color: var(--text-primary); }
.re-process__btn--close:hover { color: var(--status-error); }

/* 多任务状态条 */
.task-tabs {
  display: flex;
  gap: 6px;
  padding: 6px 10px;
  overflow-x: auto;
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}
.task-tabs::-webkit-scrollbar { height: 0; }
.task-tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 9px;
  border: 1px solid var(--border-subtle);
  border-radius: 12px;
  background: transparent;
  font-size: 11px;
  color: var(--text-secondary);
  white-space: nowrap;
  cursor: pointer;
  transition: all 0.15s;
}
.task-tab__dot { width: 7px; height: 7px; border-radius: 50%; background: currentColor; flex-shrink: 0; }
.task-tab__label { max-width: 130px; overflow: hidden; text-overflow: ellipsis; }
.task-tab.is-run { color: var(--brand-500); border-color: var(--brand-300); }
.task-tab.is-run .task-tab__dot { animation: re-breathe 1.1s ease-in-out infinite; }
.task-tab.is-ok { color: var(--status-success); }
.task-tab.is-err { color: var(--status-error); }
.task-tab.is-active {
  background: var(--brand-50);
  border-color: var(--brand-400);
  color: var(--brand-600);
  font-weight: 600;
}
@keyframes re-breathe { 0%,100% { opacity: 1; } 50% { opacity: 0.3; } }

/* 最小化态：胶囊堆叠（彼此独立、留足间隙；不再有外层容器兜底） */
.re-process__stack {
  display: flex;
  flex-direction: column;
  gap: 14px;
  align-items: stretch;
  max-height: calc(100vh - 32px);
  /* 只允许纵向滚动：横向一旦可滚动，右上角数量角标外溢 6px 就会长出
     一条横向滚动条（截图底部那条），视觉上像多了个容器 */
  overflow-x: hidden;
  overflow-y: auto;
  padding-right: 2px;
  background: transparent;
}
/* 堆叠态（图示）：卡片重叠摆放，最新一张在底部，旧的向上露出边；
   悬停（stackHovered）后回到上面的纵向列表。 */
.re-process__stack--deck {
  position: relative;
  width: 330px;
  padding: 0;
  overflow: visible;
}
.re-process__stack--deck .rp-pill {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  width: 100%;
  transform: translate3d(0, calc(var(--deck-y, 0) * -1px), 0) scale(var(--deck-s, 1));
  transform-origin: 50% 100%;
  transition:
    transform 0.5s var(--ease-out, cubic-bezier(0.2, 0.8, 0.2, 1)),
    box-shadow 0.2s var(--ease-out, ease-out);
}
.re-process__stack--deck .rp-pill:hover {
  box-shadow: var(--shadow-md, var(--el-box-shadow-light));
}
.re-process__stack::-webkit-scrollbar { width: 6px; }
.re-process__stack::-webkit-scrollbar-thumb { background: var(--border-default); border-radius: 3px; }

/* 「+N 个更早」折叠胶囊（按钮形态，整体可点） */
.rp-pill--more { cursor: pointer; }
.rp-pill__state--muted { background: var(--bg-fill); color: var(--text-secondary); }

/* 卡片底部细进度条（图示）：运行中主色、完成绿、失败红 */
.rp-pill__bar {
  position: absolute;
  left: 12px;
  right: 8px;
  bottom: 5px;
  height: 2px;
  border-radius: 2px;
  background: var(--bg-fill, var(--el-fill-color-light));
  overflow: hidden;
}
.rp-pill__bar i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--brand-500, var(--el-color-primary));
  transition: width 0.4s var(--ease-out, ease-out);
}
.rp-pill__bar i[data-tone="ok"] {
  background: var(--status-success, var(--el-color-success));
}
.rp-pill__bar i[data-tone="err"] {
  background: var(--status-error, var(--el-color-danger));
}

/* 折叠顶胶囊数量角标 */
.rp-pill__count-badge {
  position: absolute;
  top: -8px;
  right: -6px;
  /* 明确压在胶囊之上：角标与卡片有重叠区域，不显式抬层时
     在部分层叠上下文里会被卡片本体盖住半截 */
  z-index: 2;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--brand-500);
  color: var(--text-inverse);
  font-size: 10.5px;
  font-weight: 700;
  line-height: 1;
  border-radius: 9px;
  box-shadow: var(--shadow-brand);
}
.rp-pill {
  box-sizing: border-box;
  width: 330px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 8px 14px 12px;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: 12px;
  /* 阴影收窄：原来 30px 的扩散会在 10~14px 的间隙里互相叠加，
     两个胶囊之间形成一条发灰的暗带，看着像黏成一整块 */
  box-shadow: var(--shadow-sm);
}
.rp-pill__state {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  flex-shrink: 0;
}
.rp-pill__state svg { width: 16px; height: 16px; }
.rp-pill.is-run .rp-pill__state { background: var(--brand-50); color: var(--brand-500); }
.rp-pill.is-ok .rp-pill__state { background: var(--status-success-bg, var(--sev-p3-bg)); color: var(--status-success); }
.rp-pill.is-err .rp-pill__state { background: var(--status-error-bg); color: var(--status-error); }

.rp-pill__body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
  cursor: pointer;
}
.rp-pill__status {
  font-size: 13px;
  font-weight: 700;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.rp-pill__name {
  font-size: 11.5px;
  color: var(--text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.rp-pill__view {
  flex-shrink: 0;
  border: none;
  background: transparent;
  font-size: 12px;
  font-weight: 600;
  color: var(--brand-600);
  cursor: pointer;
  padding: 4px 6px;
  border-radius: 6px;
  white-space: nowrap;
  transition: background 0.15s;
}
.rp-pill__view:hover { background: var(--brand-50); }
.rp-pill__close {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: none;
  background: transparent;
  border-radius: 6px;
  color: var(--text-secondary);
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}
.rp-pill__close svg { width: 14px; height: 14px; }
.rp-pill__close:hover { background: var(--status-error-bg); color: var(--status-error); }

.re-process__content {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 10px 12px 12px;
  gap: 8px;
}
.re-process__sheet-grid {
  display: grid;
  flex: 1;
  min-height: 0;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
}
.re-process__sheet-grid.has-actions { grid-template-columns: minmax(0, 1fr) 112px; }
.re-process__sheet-main { min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: 8px; }
.re-process__head { display: flex; flex-direction: column; gap: 6px; flex-shrink: 0; }

/* 运行中的进度行：轨道占满剩余宽度，右侧保留真实百分比读数 */
.re-process__progress { display: flex; align-items: center; gap: 8px; }
.re-process__track { flex: 1; min-width: 0; }
.re-process__pct {
  flex: none;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-secondary);
  font-variant-numeric: tabular-nums;
}
.re-process__step {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-secondary);
}
.re-process__step svg { width: 14px; height: 14px; flex-shrink: 0; }

.re-process__terminal {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 9px 10px;
  background: var(--bg-subtle);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 1.45;
  color: var(--text-secondary);
}
.re-process__terminal::-webkit-scrollbar { width: 8px; }
.re-process__terminal::-webkit-scrollbar-thumb { background: var(--border-default); border-radius: 4px; }
.re-process__terminal-label {
  margin-bottom: 6px;
  color: var(--text-tertiary);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: .08em;
  text-transform: uppercase;
}
.re-process__log-line { white-space: pre-wrap; word-break: break-all; }

.re-process__action-panel {
  min-width: 0;
  padding: 9px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-elevated);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.re-process__action-label {
  color: var(--text-tertiary);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: .08em;
  text-transform: uppercase;
}

.re-process__result {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-radius: var(--radius-md);
  font-size: 12.5px;
  font-weight: 500;
  flex-shrink: 0;
}
.re-process__result svg { width: 17px; height: 17px; flex-shrink: 0; }
.re-process__result.is-ok { background: var(--status-success-bg, var(--sev-p3-bg)); color: var(--status-success); }
.re-process__result.is-err { background: var(--status-error-bg); color: var(--status-error); }

/* 业务动作条：按钮样式由使用方在插槽内容上自行决定 */
.re-process__actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex-shrink: 0;
}

.re-process__actions :deep(.el-button),
.re-process__actions :deep(.rs-btn) {
  width: 100%;
  margin: 0;
}

@media (max-width: 560px) {
  .re-process { width: min(420px, calc(100vw - 16px)); }
  .re-process__sheet-grid.has-actions { grid-template-columns: minmax(0, 1fr); }
  .re-process__action-panel { flex-direction: row; align-items: center; flex-wrap: wrap; }
  .re-process__actions { flex-direction: row; flex-wrap: wrap; }
  .re-process__actions :deep(.el-button),
  .re-process__actions :deep(.rs-btn) { width: auto; }
}
</style>
