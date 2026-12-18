<script setup lang="ts">
/**
 * 服务节点「实时日志」面板。
 *
 * <p>数据来自节点运行时链首的采集过滤器（{@code NodeLogTapFilter}）：每个请求落一行
 * 「方法 路径 状态 耗时 来源」，进程内环形缓冲保留最近 800 行。这里按 {@code seq}
 * 增量拉取，只取新增行，因此不会因为日志变长而越来越慢。</p>
 *
 * <p>「开始 / 暂停」就是订阅开关：暂停后不再发请求（不发请求也就不产生额外负载），
 * 恢复时从上次的 {@code lastSeq} 续上，不丢中间行。「清空」只清服务端缓冲，
 * 序号继续递增，游标不回退。</p>
 *
 * @author CH
 * @since 4.0.0.51
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import ReButton from '@repo/ui/re-button';
import ReEmpty from '@repo/ui/re-empty';
import ReInput from '@repo/ui/re-input';
import ReSelect from '@repo/ui/re-select';
import { clearServerLogs, fetchServerLogs, type ServerLogLine } from '../api/serviceManage';

const props = defineProps<{
  /** 节点 ID */
  nodeId?: number | null;
  /** 节点名称（标题用） */
  nodeName?: string;
}>();

/** 面板里最多保留的行数（服务端 800，前端更小以免长时间跟随越堆越多） */
const MAX_VIEW = 400;

/** 是否在跟随（暂停即停止轮询） */
const running = ref(false);
const lines = ref<ServerLogLine[]>([]);
const lastSeq = ref(0);
const level = ref('ALL');
const keyword = ref('');
const error = ref<string | null>(null);
const autoScroll = ref(true);
const viewport = ref<HTMLElement | null>(null);

let timer: number | null = null;
let inFlight = false;

const levelOptions = [
  { label: '全部级别', value: 'ALL' },
  { label: 'INFO', value: 'INFO' },
  { label: 'WARN', value: 'WARN' },
  { label: 'ERROR', value: 'ERROR' },
];

/** 过滤后的可见行：级别 + 关键字（对整行文本匹配） */
const visible = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  return lines.value.filter(line => {
    if (level.value !== 'ALL' && line.level !== level.value) return false;
    if (!kw) return true;
    return line.text.toLowerCase().includes(kw);
  });
});

/** 时间戳 → HH:mm:ss.SSS（只做展示，不参与判定） */
function fmtTs(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

/** 拉一帧增量；失败只提示，不打断跟随 */
async function pull(): Promise<void> {
  const id = props.nodeId;
  if (!id || inFlight) return;
  inFlight = true;
  try {
    const frame = await fetchServerLogs(id, lastSeq.value, 200);
    const incoming = frame?.lines ?? [];
    if (incoming.length) {
      const merged = [...lines.value, ...incoming];
      lines.value = merged.length > MAX_VIEW ? merged.slice(merged.length - MAX_VIEW) : merged;
    }
    if (typeof frame?.lastSeq === 'number') {
      lastSeq.value = Math.max(lastSeq.value, frame.lastSeq);
    }
    error.value = null;
    await nextTick();
    if (autoScroll.value && viewport.value) {
      viewport.value.scrollTop = viewport.value.scrollHeight;
    }
  } catch (e) {
    error.value = (e as Error)?.message || String(e);
  } finally {
    inFlight = false;
  }
}

/** 开始跟随：先补一帧再起定时器 */
function start(): void {
  if (timer !== null || !props.nodeId) return;
  running.value = true;
  void pull();
  timer = window.setInterval(() => { void pull(); }, 1000);
}

/** 暂停跟随：停掉定时器，已拿到的行保留 */
function pause(): void {
  running.value = false;
  if (timer !== null) {
    window.clearInterval(timer);
    timer = null;
  }
}

/** 手动滚动离开底部时暂停自动滚动；滚回底部再恢复 */
function onScroll(): void {
  const el = viewport.value;
  if (!el) return;
  autoScroll.value = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
}

/** 清空：服务端清缓冲 + 本地清行；游标取服务端返回的最新序号 */
async function clearAll(): Promise<void> {
  const id = props.nodeId;
  if (!id) return;
  try {
    const res = await clearServerLogs(id);
    lines.value = [];
    if (typeof res?.lastSeq === 'number') lastSeq.value = res.lastSeq;
    error.value = null;
  } catch (e) {
    error.value = (e as Error)?.message || String(e);
  }
}

watch(() => props.nodeId, () => {
  pause();
  lines.value = [];
  lastSeq.value = 0;
  error.value = null;
  autoScroll.value = true;
  start();
});

onMounted(start);
onBeforeUnmount(pause);
</script>

<template>
  <div class="sllp">
    <header class="sllp__bar">
      <div class="sllp__title">
        <b>实时日志</b>
        <span>{{ nodeName || '未选中服务' }} · {{ running ? '跟随中（1s）' : '已暂停' }}</span>
      </div>
      <div class="sllp__ops">
        <ReButton v-if="!running" layout="square" icon="VideoPlay" type="success" tip="开始跟随" aria-label="开始跟随" @click="start" />
        <ReButton v-else layout="square" icon="VideoPause" tip="暂停跟随" aria-label="暂停跟随" @click="pause" />
        <ReButton layout="square" icon="Delete" type="danger" tip="清空日志" aria-label="清空日志" @click="clearAll" />
      </div>
    </header>

    <div class="sllp__filters">
      <ReSelect v-model="level" :data="levelOptions" aria-label="按级别过滤" class="sllp__level" />
      <ReInput v-model="keyword" placeholder="关键字过滤（路径 / 状态 / 来源）" clearable aria-label="关键字过滤" />
      <span class="sllp__count">{{ visible.length }} / {{ lines.length }} 行 · lastSeq {{ lastSeq }}</span>
    </div>

    <div ref="viewport" class="sllp__body" @scroll.passive="onScroll">
      <p v-if="error" class="sllp__err" role="alert">
        日志拉取失败：{{ error }}
        <ReButton layout="square" icon="Refresh" tip="重试" aria-label="重试" @click="pull" />
      </p>
      <ReEmpty v-else-if="!visible.length" description="暂无日志：节点运行后，经过它的请求会实时出现在这里" :image-size="72" />
      <ol v-else class="sllp__list">
        <li v-for="line in visible" :key="line.seq" class="sllp__row" :class="`is-${line.level.toLowerCase()}`">
          <span class="sllp__ts">{{ fmtTs(line.ts) }}</span>
          <span class="sllp__lv">{{ line.level }}</span>
          <span class="sllp__text">{{ line.text }}</span>
        </li>
      </ol>
    </div>
  </div>
</template>

<style scoped lang="scss">
.sllp {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
  gap: 8px;
}

.sllp__bar {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.sllp__title {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;

  b {
    color: var(--text-primary);
    font-size: 13px;
  }

  span {
    overflow: hidden;
    color: var(--text-tertiary);
    font-size: 12px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.sllp__ops {
  display: flex;
  flex: none;
  gap: 8px;
}

.sllp__filters {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
}

.sllp__level {
  flex: 0 0 128px;
  min-width: 0;
}

.sllp__count {
  flex: none;
  color: var(--text-tertiary);
  font-size: 12px;
  white-space: nowrap;
}

.sllp__body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 8px 10px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-fill);
}

.sllp__err {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  color: var(--sev-p2-text);
  font-size: 12px;
}

.sllp__list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.sllp__row {
  display: grid;
  grid-template-columns: 92px 56px minmax(0, 1fr);
  gap: 8px;
  padding: 2px 0;
  font-family: var(--el-font-family-mono);
  font-size: 12px;
  line-height: 1.6;

  &.is-warn .sllp__lv { color: var(--sev-p3-text); }
  &.is-error .sllp__lv { color: var(--sev-p2-text); }
}

.sllp__ts {
  color: var(--text-tertiary);
}

.sllp__lv {
  color: var(--status-success);
  font-weight: 600;
}

.sllp__text {
  color: var(--text-primary);
  overflow-wrap: anywhere;
}
</style>
