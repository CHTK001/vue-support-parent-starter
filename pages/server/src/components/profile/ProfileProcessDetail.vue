<script setup lang="ts">
/**
 * 进程详情面板（复刻 Argus 右侧检视栏）。
 *
 * <p>数据分两段取用：列表行已带的字段（名称 / CPU / 内存 / 路径）先渲染，随后再拉
 * 单进程详情端点补齐优先级、完整性、架构、运行时长、工作集与磁盘计数。详情未回来
 * 之前这些行显示「读取中…」，取不到显示「通道未提供」——不用列表值冒充详情值。</p>
 *
 * <p>本通道确实没有的指标（内核/用户 CPU 拆分、上下文切换、每进程网络与 GPU、效率模式、
 * IO 与内存优先级、电源使用情况）保留同样的行位并明确标注「通道未提供」，让读者知道
 * 是数据源缺口而不是页面漏做。</p>
 *
 * @author CH
 * @since 4.0.0.58
 */
import { computed, ref, watch } from "vue";
import { message } from "@repo/core";
import { fetchProcessDetail, type ProcessDetailInfo } from "../../api/hostRuntime";
import { fmt1, fmtMemory, numOf } from "../../utils/hostProfileUi";

const props = withDefaults(defineProps<{
  /** 列表行原始数据 */
  row: Record<string, any>;
  /** 目标主机 */
  hostId?: number | null;
  /** 该进程是否处于挂起态 */
  paused?: boolean;
  /** 子进程数量（由列表按 ppid 关系算出，父级传进来） */
  childCount?: number | null;
  /** CPU 迷你曲线点串（来自列表会话内采样） */
  cpuSpark?: string;
  /** 是否有批量动作在跑，按钮据此禁用 */
  busy?: boolean;
}>(), { hostId: null, paused: false, childCount: null, cpuSpark: "", busy: false });

const emit = defineEmits<{
  (e: "close"): void;
  (e: "kill"): void;
  /** 结束进程树（含子进程） */
  (e: "kill-tree"): void;
  (e: "props"): void;
}>();

const pid = computed(() => numOf(props.row?.pid));

/** 单进程详情（未拉到时为 null） */
const detail = ref<ProcessDetailInfo | null>(null);
const loading = ref(false);
const failed = ref(false);

/**
 * 拉取进程详情。
 *
 * <p>切进程时先清空上一份，避免把 A 的详情错配到 B 的行上。</p>
 */
async function load(): Promise<void> {
  const id = pid.value;
  if (id <= 0 || props.hostId == null) {
    detail.value = null;
    failed.value = false;
    return;
  }
  loading.value = true;
  failed.value = false;
  try {
    detail.value = await fetchProcessDetail(id, props.hostId);
    failed.value = detail.value == null;
  } catch {
    detail.value = null;
    failed.value = true;
  } finally {
    loading.value = false;
  }
}

watch(() => [pid.value, props.hostId], () => {
  detail.value = null;
  void load();
}, { immediate: true });

/* ---------- 文本格式 ---------- */

/** 字节数 → 可读容量；未采集回落「—」 */
function fmtBytes(v: unknown): string {
  const raw = Number(v);
  if (v == null || !Number.isFinite(raw) || raw < 0) return "—";
  if (raw === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  let value = raw;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i += 1;
  }
  return `${i === 0 ? Math.round(value) : Math.round(value * 10) / 10} ${units[i]}`;
}

/** 秒 → 「N 小时 M 分」这类时长 */
function fmtDuration(sec: unknown): string {
  const raw = Number(sec);
  if (sec == null || !Number.isFinite(raw) || raw < 0) return "—";
  const n = Math.floor(raw);
  const d = Math.floor(n / 86400);
  const h = Math.floor((n % 86400) / 3600);
  const m = Math.floor((n % 3600) / 60);
  if (d) return `${d} 天 ${h} 小时`;
  if (h) return `${h} 小时 ${m} 分`;
  if (m) return `${m} 分 ${n % 60} 秒`;
  return `${n} 秒`;
}

/** 原生优先级类 → 中文 */
function priorityLabel(v?: string | null): string {
  const raw = String(v ?? "").trim();
  if (!raw) return "—";
  const map: Record<string, string> = {
    idle: "低",
    below_normal: "低于标准",
    normal: "标准",
    above_normal: "高于标准",
    high: "高",
    realtime: "实时",
  };
  return map[raw.toLowerCase()] ?? raw;
}

/** 提权态 → 完整性级别文案 */
const integrityText = computed(() => {
  const d = detail.value;
  if (!d) return loading.value ? "读取中…" : "—";
  if (d.protectedProcess) return "受保护进程";
  if (d.elevated == null) return "通道未提供";
  return d.elevated ? "高（已提升）" : "中";
});

/** 架构文案 */
const archText = computed(() => {
  const d = detail.value;
  if (!d || d.wow64 == null) return "—";
  return d.wow64 ? "32 位（WOW64）" : "64 位 (x64)";
});

/** 启动时刻毫秒 → 本地时间文本 */
function formatStart(ms?: number | null): string {
  if (ms == null || !Number.isFinite(Number(ms))) return "—";
  const d = new Date(Number(ms));
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** 详情优先、列表兜底的取值 */
function pick<T>(fromDetail: T | undefined | null, fromRow: unknown): T | string {
  if (fromDetail != null) return fromDetail;
  if (fromRow != null && fromRow !== "") return fromRow as T;
  return "—";
}

const cpuText = computed(() => {
  const v = detail.value?.cpuUsage ?? props.row?.cpu;
  return v == null ? "—" : `${fmt1(v)}%`;
});

/** 工作集：详情给字节，列表给 MB */
const workSetText = computed(() => {
  if (detail.value?.rss != null) return fmtBytes(detail.value.rss);
  return props.row?.memory == null ? "—" : fmtMemory(props.row.memory);
});

const exeName = computed(() => {
  const path = String(detail.value?.exePath ?? props.row?.path ?? "");
  const base = path.split(/[\\/]/).filter(Boolean).pop();
  return base || String(props.row?.name ?? "");
});

const filePath = computed(() => String(detail.value?.exePath ?? props.row?.path ?? "").trim() || "未采集");

/** 复制可执行路径 */
async function copyPath(): Promise<void> {
  try {
    await navigator.clipboard.writeText(filePath.value);
    message.success("已复制可执行路径");
  } catch {
    message.warning("浏览器拒绝了剪贴板访问");
  }
}
</script>

<template>
  <div class="pd">
    <!-- 头部：图标 + 名称 + 可执行文件名 + 操作 -->
    <header class="pd-head">
      <span class="pd-tile" :style="{ background: row.tileBg || 'var(--brand-500)' }">
        {{ (row.name ? String(row.name).charAt(0).toUpperCase() : "?") }}
      </span>
      <div class="pd-head__id">
        <strong class="pd-head__name" :title="String(row.name ?? '')">{{ row.name || "未命名进程" }}</strong>
        <small class="pd-head__exe" :title="exeName">{{ exeName }}</small>
      </div>
      <div class="pd-head__acts">
        <button type="button" class="pd-icon" title="复制可执行路径" aria-label="复制可执行路径" @click="copyPath">
          <ReIcon name="CopyDocument" :size="15" />
        </button>
        <button type="button" class="pd-icon" title="完整属性" aria-label="打开完整属性" @click="emit('props')">
          <ReIcon name="Setting" :size="15" />
        </button>
        <button type="button" class="pd-icon" title="收起详情" aria-label="收起进程详情" @click="emit('close')">
          <ReIcon name="Close" :size="15" />
        </button>
      </div>
    </header>

    <div class="pd-body">
      <!-- CPU / 内存 两枚读数卡 -->
      <div class="pd-cards">
        <div class="pd-card">
          <span class="pd-card__cap">CPU</span>
          <b class="pd-card__val">{{ cpuText }}</b>
          <svg class="pd-spark" viewBox="0 0 60 16" preserveAspectRatio="none" aria-hidden="true">
            <polyline
              :points="cpuSpark"
              fill="none"
              stroke="currentColor"
              stroke-width="1.3"
              stroke-linejoin="round"
              stroke-linecap="round"
            />
          </svg>
        </div>
        <div class="pd-card">
          <span class="pd-card__cap">内存</span>
          <b class="pd-card__val">{{ workSetText }}</b>
        </div>
      </div>

      <!-- 进程信息 -->
      <section class="pd-sec">
        <h3>进程</h3>
        <dl class="pd-kv">
          <div><dt>PID</dt><dd>{{ pid > 0 ? pid : "—" }}</dd></div>
          <div>
            <dt>父进程</dt>
            <dd>{{ pick(detail?.ppid, row.ppid) }}</dd>
          </div>
          <div><dt>子进程</dt><dd>{{ childCount == null ? "—" : childCount }}</dd></div>
          <div>
            <dt>启动时间</dt>
            <dd>{{ pick(formatStart(detail?.startTimeMs), row.startTime) }}</dd>
          </div>
          <div><dt>运行时长</dt><dd>{{ fmtDuration(detail?.runTimeSec) }}</dd></div>
          <div><dt>用户</dt><dd :title="String(row.user ?? '')">{{ pick(detail?.user, row.user) }}</dd></div>
          <div><dt>完整性</dt><dd>{{ integrityText }}</dd></div>
          <div><dt>架构</dt><dd>{{ archText }}</dd></div>
          <div><dt>优先级</dt><dd>{{ priorityLabel(detail?.priorityClass) }}</dd></div>
          <div><dt>IO 优先级</dt><dd class="pd-na">通道未提供</dd></div>
          <div><dt>内存优先级</dt><dd class="pd-na">通道未提供</dd></div>
          <div><dt>效率模式</dt><dd class="pd-na">通道未提供</dd></div>
          <div><dt>已暂停</dt><dd>{{ paused ? "是" : "否" }}</dd></div>
          <div><dt>会话</dt><dd>{{ pick(detail?.sessionId, null) }}</dd></div>
        </dl>
      </section>

      <!-- 资源占用 -->
      <section class="pd-sec">
        <h3>资源</h3>
        <dl class="pd-kv">
          <div><dt>内核 CPU</dt><dd class="pd-na">通道未提供</dd></div>
          <div><dt>用户 CPU</dt><dd class="pd-na">通道未提供</dd></div>
          <div>
            <dt>线程</dt>
            <dd>{{ pick(detail?.threadCount, row.threads) }}</dd>
          </div>
          <div><dt>句柄</dt><dd>{{ pick(detail?.handleCount, row.handles) }}</dd></div>
          <div><dt>上下文切换</dt><dd class="pd-na">通道未提供</dd></div>
          <div><dt>专用工作集</dt><dd>{{ fmtBytes(detail?.privateBytes) }}</dd></div>
          <div><dt>工作集</dt><dd>{{ workSetText }}</dd></div>
          <div><dt>共享工作集</dt><dd>{{ fmtBytes(detail?.sharedBytes) }}</dd></div>
          <div><dt>提交大小</dt><dd>{{ fmtBytes(detail?.virtualMemory) }}</dd></div>
        </dl>
      </section>

      <!-- 磁盘与网络 -->
      <section class="pd-sec">
        <h3>磁盘与网络</h3>
        <dl class="pd-kv">
          <div>
            <dt>磁盘读取</dt>
            <dd>
              {{ fmtBytes(detail?.ioReadBytes) }}
              <small v-if="detail?.ioReadCount != null" class="pd-dim">（{{ detail.ioReadCount }} 次）</small>
            </dd>
          </div>
          <div>
            <dt>磁盘写入</dt>
            <dd>
              {{ fmtBytes(detail?.ioWrittenBytes) }}
              <small v-if="detail?.ioWriteCount != null" class="pd-dim">（{{ detail.ioWriteCount }} 次）</small>
            </dd>
          </div>
          <div><dt>网络</dt><dd class="pd-na">通道未提供每进程收发计数</dd></div>
          <div><dt>GPU</dt><dd class="pd-na">通道未提供每进程占用</dd></div>
        </dl>
      </section>

      <!-- 文件位置 -->
      <section class="pd-sec">
        <h3>文件位置</h3>
        <div class="pd-path">
          <p :title="filePath">{{ filePath }}</p>
          <button type="button" class="pd-icon" title="复制路径" aria-label="复制可执行路径" @click="copyPath">
            <ReIcon name="CopyDocument" :size="14" />
          </button>
        </div>
      </section>

      <p v-if="loading" class="pd-note" role="status">正在读取进程详情…</p>
      <p v-else-if="failed" class="pd-note pd-note--bad" role="alert">
        进程详情读取失败（进程可能已退出，或当前通道不支持单进程查询）。列表值仍按最后一次采集显示。
      </p>
    </div>

    <!-- 底部固定动作：与 Argus 一致，主操作结束进程、次操作结束进程树 -->
    <footer class="pd-foot">
      <button
        type="button"
        class="pd-btn pd-btn--danger"
        :disabled="pid <= 0 || busy"
        @click="emit('kill')"
      >结束进程</button>
      <button
        type="button"
        class="pd-btn"
        :disabled="pid <= 0 || busy"
        @click="emit('kill-tree')"
      >结束进程树</button>
    </footer>
  </div>
</template>

<style scoped lang="scss">
.pd {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
  background: var(--bg-elevated);
}

/* 头部 */
.pd-head {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex: none;
  padding: var(--space-3) var(--space-3) var(--space-2);
  border-bottom: 1px solid var(--border-subtle);
}
.pd-tile {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: var(--radius-md);
  color: var(--text-inverse);
  font-size: 12px;
  font-weight: 700;
  flex: none;
}
.pd-head__id {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  flex: 1;
}
.pd-head__name {
  font-size: var(--font-size-small);
  font-weight: 600;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pd-head__exe {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pd-head__acts {
  display: flex;
  gap: 2px;
  flex: none;
}
.pd-icon {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-sm);
  color: var(--text-tertiary);
  background: transparent;
  cursor: pointer;
}
.pd-icon:hover {
  color: var(--text-primary);
  background: var(--bg-hover);
}

/* 主体：独立滚动，底部动作条常驻 */
.pd-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: var(--space-3);
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.pd-cards {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-2);
}
.pd-card {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: var(--space-2);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-container);
}
.pd-card__cap {
  font-size: 10.5px;
  color: var(--text-tertiary);
}
.pd-card__val {
  font-size: var(--font-size-body);
  font-weight: 600;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}
.pd-spark {
  display: block;
  width: 100%;
  height: 14px;
  color: var(--metric-cpu);
  overflow: visible;
}

/* 分段 */
.pd-sec {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}
.pd-sec h3 {
  margin: 0 0 var(--space-1);
  font-size: var(--font-size-caption);
  font-weight: 600;
  color: var(--text-secondary);
}
.pd-kv {
  margin: 0;
  display: flex;
  flex-direction: column;
}
.pd-kv > div {
  display: grid;
  grid-template-columns: 82px minmax(0, 1fr);
  gap: var(--space-2);
  padding: 3px 0;
  font-size: var(--font-size-caption);
  line-height: 1.5;
}
.pd-kv dt {
  color: var(--text-tertiary);
}
.pd-kv dd {
  margin: 0;
  color: var(--text-primary);
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}
.pd-kv dd.pd-na {
  color: var(--text-tertiary);
}
.pd-dim {
  color: var(--text-tertiary);
}

/* 文件位置 */
.pd-path {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  padding: var(--space-2);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-container);
}
.pd-path p {
  margin: 0;
  flex: 1;
  min-width: 0;
  font-size: var(--font-size-caption);
  color: var(--text-secondary);
  overflow-wrap: anywhere;
  font-family: var(--font-family-mono);
}

.pd-note {
  margin: 0;
  padding: var(--space-2);
  font-size: var(--font-size-caption);
  line-height: 1.7;
  color: var(--text-tertiary);
  border: 1px dashed var(--border-default);
  border-radius: var(--radius-md);
}
.pd-note--bad {
  color: var(--status-error-text);
  border-color: var(--status-error-text);
}

/* 底部动作条：按钮右对齐 */
.pd-foot {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
  flex: none;
  padding: var(--space-3);
  border-top: 1px solid var(--border-subtle);
  background: var(--bg-elevated);
}
.pd-btn {
  min-height: var(--control-height-md);
  padding: 0 var(--space-4);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md);
  background: var(--bg-container);
  color: var(--text-primary);
  font: inherit;
  font-size: var(--font-size-small);
  cursor: pointer;
}
.pd-btn:hover {
  background: var(--bg-hover);
}
.pd-btn:disabled {
  opacity: .55;
  cursor: not-allowed;
}
.pd-btn--danger {
  border-color: var(--status-error-text);
  background: var(--status-error-text);
  color: var(--text-inverse);
}
.pd-btn--danger:hover {
  filter: brightness(.94);
  background: var(--status-error-text);
}
</style>
