<script setup lang="ts">
/**
 * 磁盘 IO 分区（按物理驱动器统计累计读写）。
 *
 * <p>Windows 侧经 `PhysicalDrive` 查询性能计数器，普通会话通常拿不到，后端会返回
 * 「未能打开任何 PhysicalDrive 查询性能；通常需要管理员权限」。这属于权限缺口，
 * 由外壳按「权限不足」呈现，不伪造一行零读数。</p>
 *
 * <p>行字段按后端可能给出的键取值：`device / readBytes / writeBytes / readCount /
 * writeCount / busyPercent / queueDepth`。</p>
 *
 * @author CH
 * @since 4.0.0.58
 */
import { computed } from "vue";
import ProfileSectionShell from "./ProfileSectionShell.vue";
import type { StripItem } from "./types";

interface Props {
  rows: Record<string, any>[];
  keyword?: string;
  loading?: boolean;
  error?: string;
}

const props = withDefaults(defineProps<Props>(), {
  keyword: "",
  loading: false,
  error: "",
});

const emit = defineEmits<{
  (e: "search", keyword: string): void;
  (e: "commit", keyword: string): void;
  (e: "refresh"): void;
}>();

interface DiskIoRow {
  key: string;
  device: string;
  read: string;
  write: string;
  readOps: string;
  writeOps: string;
  busy: number | null;
  queue: string;
}

/** 字节 → 人类可读 */
function fmtBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${i === 0 ? Math.round(v) : Math.round(v * 10) / 10} ${units[i]}`;
}

function fmtCount(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "—";
  return n.toLocaleString("zh-CN");
}

const items = computed<DiskIoRow[]>(() => {
  const kw = String(props.keyword || "").trim().toLowerCase();
  return (props.rows || [])
    .map((r, i) => {
      const busy = Number(r.busyPercent ?? r.busy ?? r.utilization);
      const queue = Number(r.queueDepth ?? r.queue);
      return {
        key: String(r.device ?? r.name ?? i) + "#" + i,
        device: String(r.device ?? r.name ?? r.disk ?? `PhysicalDrive${i}`).trim(),
        read: fmtBytes(Number(r.readBytes ?? r.bytesRead ?? 0)),
        write: fmtBytes(Number(r.writeBytes ?? r.bytesWritten ?? 0)),
        readOps: fmtCount(Number(r.readCount ?? r.reads ?? 0)),
        writeOps: fmtCount(Number(r.writeCount ?? r.writes ?? 0)),
        busy: Number.isFinite(busy) ? Math.max(0, Math.min(100, busy)) : null,
        queue: Number.isFinite(queue) ? String(Math.round(queue * 10) / 10) : "—",
      };
    })
    .filter(r => !kw || r.device.toLowerCase().includes(kw));
});

const totalRead = computed(() => (props.rows || []).reduce((s, r) => s + Number(r.readBytes ?? r.bytesRead ?? 0), 0));
const totalWrite = computed(() => (props.rows || []).reduce((s, r) => s + Number(r.writeBytes ?? r.bytesWritten ?? 0), 0));

const strip = computed<StripItem[]>(() => [
  { label: "物理驱动器", value: `${items.value.length} 块` },
  { label: "累计读取", value: items.value.length ? fmtBytes(totalRead.value) : "—" },
  { label: "累计写入", value: items.value.length ? fmtBytes(totalWrite.value) : "—" },
]);
</script>

<template>
  <ProfileSectionShell
    :strip="strip"
    :keyword="keyword"
    :loading="loading"
    :error="error"
    :has-rows="items.length > 0"
    :total="items.length"
    unit="块"
    keyword-placeholder="设备名"
    empty-text="该主机没有回传物理驱动器性能计数"
    @search="emit('search', $event)"
    @commit="emit('commit', $event)"
    @refresh="emit('refresh')"
  >
    <div class="dio-table" role="table" aria-label="磁盘 IO">
      <div class="dio-row dio-row--head" role="row">
        <span role="columnheader">设备</span>
        <span role="columnheader">读取</span>
        <span role="columnheader">写入</span>
        <span role="columnheader">读次数</span>
        <span role="columnheader">写次数</span>
        <span role="columnheader">忙闲</span>
        <span role="columnheader">队列</span>
      </div>
      <div v-for="r in items" :key="r.key" class="dio-row" role="row">
        <span class="dio-dev pf-mono" role="cell" :title="r.device">{{ r.device }}</span>
        <span class="pf-mono" role="cell">{{ r.read }}</span>
        <span class="pf-mono" role="cell">{{ r.write }}</span>
        <span class="pf-mono" role="cell">{{ r.readOps }}</span>
        <span class="pf-mono" role="cell">{{ r.writeOps }}</span>
        <span class="dio-busy" role="cell">
          <span class="dio-busy__bar" aria-hidden="true"><i :style="{ width: (r.busy ?? 0) + '%' }" /></span>
          <span class="pf-mono">{{ r.busy == null ? "—" : r.busy + "%" }}</span>
        </span>
        <span class="pf-mono" role="cell">{{ r.queue }}</span>
      </div>
    </div>
  </ProfileSectionShell>
</template>

<style scoped lang="scss">
@use "./_profile-kit.scss";

.dio-table {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  overflow: hidden;
  background: var(--bg-container);
}
.dio-row {
  display: grid;
  grid-template-columns: minmax(120px, 1.3fr) repeat(2, minmax(80px, 1fr)) repeat(2, 70px) minmax(110px, 1fr) 60px;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border-top: 1px solid var(--border-subtle);
  font-size: var(--font-size-small);
  color: var(--text-secondary);
}
.dio-row:first-child { border-top: 0; }
.dio-row--head {
  background: var(--bg-fill);
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
  font-weight: 600;
}
.dio-row:not(.dio-row--head):hover { background: var(--bg-hover); }
.dio-dev {
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dio-busy {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.dio-busy__bar {
  flex: 1 1 auto;
  height: 4px;
  border-radius: 2px;
  background: var(--bg-fill);
  overflow: hidden;
}
.dio-busy__bar i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--brand-500);
}
@media (max-width: 860px) {
  .dio-row {
    grid-template-columns: 1fr 1fr;
    row-gap: var(--space-1);
  }
  .dio-row--head { display: none; }
}
</style>
