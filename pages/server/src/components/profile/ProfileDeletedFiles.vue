<script setup lang="ts">
/**
 * 已删除文件分区 —— 文件已 unlink、空间仍被进程句柄占着。
 *
 * <p>设计意图：这一屏回答的是「磁盘满了但 du 找不到大文件」这个经典问题。
 * 因此每一行必须同时给出「谁占着（pid / ppid / 进程名 / 属主）」和
 * 「占了多少」，路径只作为定位线索。释放动作是把该 fd 截断为 0，
 * 不是杀进程，行内的按钮文案也按这个语义写。</p>
 *
 * <p>平台不支持时（Windows 未接入句柄枚举）展示原因，而不是一张空表 ——
 * 「采不到」和「没有这种文件」是两件事。</p>
 *
 * <p>字段来自 {@code DeletedFileRowVO}：pid / ppid / process / user / fd /
 * path / sizeBytes / sizeText。</p>
 *
 * @author CH
 * @since 4.0.0.51
 */
import { computed } from "vue";
import HostRecordWorkspace from '../HostRecordWorkspace.vue';
import type { HostRecord } from '../HostRecordWorkspace.types';
import ProfileSectionShell from "./ProfileSectionShell.vue";
import type { StripItem } from "./types";

interface Props {
  rows: Record<string, any>[];
  keyword?: string;
  loading?: boolean;
  error?: string;
  supported?: boolean;
  reason?: string;
  busyKey?: string;
}

const props = withDefaults(defineProps<Props>(), {
  keyword: "",
  loading: false,
  error: "",
  supported: true,
  reason: "",
  busyKey: "",
});

const emit = defineEmits<{
  (e: "search", keyword: string): void;
  (e: "commit", keyword: string): void;
  (e: "refresh"): void;
  (e: "release", row: Record<string, any>): void;
}>();
const records = computed<HostRecord[]>(() => props.rows.map(r => ({ key: `${r.pid}-${r.fd}-${r.path}`, title: String(r.path || '未采集路径'), subtitle: `${r.process || '未知进程'} · PID ${r.pid ?? '—'}`, icon: 'DocumentDelete', status: size(r), tone: 'warn', raw: r,
  fields: [{ label: '文件路径', value: r.path, mono: true }, { label: '占用进程', value: r.process }, { label: '进程 PID', value: r.pid, mono: true }, { label: '父进程 PPID', value: r.ppid, mono: true }, { label: '属主', value: r.user }, { label: '文件描述符 fd', value: r.fd, mono: true }, { label: '占用空间', value: size(r) }], note: '释放会把该文件描述符截断为 0，回收空间，进程继续运行。正在读取该文件的进程可能读到空内容。',
})));

function size(row: Record<string, any>): string {
  const text = String(row.sizeText ?? "").trim();
  if (text) return text;
  const n = Number(row.sizeBytes);
  if (!Number.isFinite(n) || n < 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  let value = n;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${unit === 0 ? value : value.toFixed(1)} ${units[unit]}`;
}

/** 聚合条：文件数、占用总量、涉及进程、最大单文件 */
const strip = computed<StripItem[]>(() => {
  const rows = props.rows;
  let total = 0;
  let max = 0;
  const pids = new Set<number>();
  for (const r of rows) {
    const n = Number(r.sizeBytes);
    if (Number.isFinite(n) && n > 0) total += n;
    if (Number.isFinite(n) && n > max) max = n;
    const pid = Number(r.pid);
    if (Number.isFinite(pid)) pids.add(pid);
  }
  const fmt = (n: number): string => {
    const units = ["B", "KB", "MB", "GB", "TB", "PB"];
    let value = n;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
      value /= 1024;
      unit += 1;
    }
    return `${unit === 0 ? value : value.toFixed(1)} ${units[unit]}`;
  };
  return [
    { label: "被占用文件", value: `${rows.length} 个`, tone: rows.length ? "warn" : "ok" },
    { label: "可释放空间", value: fmt(total), sub: "截断后回收" },
    { label: "涉及进程", value: `${pids.size} 个` },
    { label: "最大单文件", value: fmt(max) },
  ];
});
</script>

<template>
  <ProfileSectionShell
    class="pfs--record"
    :strip="strip"
    :keyword="keyword"
    keyword-placeholder="路径 / 进程名 / PID"
    :loading="loading"
    :error="error"
    :has-rows="supported && rows.length > 0"
    :empty-text="supported ? '没有被进程占用却已删除的文件' : '当前平台未接入该能力'"
    unit="个文件"
    :total="rows.length"
    @search="(kw: string) => emit('search', kw)"
    @commit="(kw: string) => emit('commit', kw)"
    @refresh="emit('refresh')"
  >
    <template #empty><ReIcon :name="supported ? 'DocumentChecked' : 'InfoFilled'" :size="30" /><strong>{{ supported ? '没有被占用的已删除文件' : '当前平台暂不支持文件句柄枚举' }}</strong><span>{{ reason || (supported ? '主机当前没有上报此类文件' : '采集通道尚未接入该能力') }}</span></template>
    <HostRecordWorkspace :records="records" label="占用文件"><template #actions="{ row }"><ReButton layout="square" type="danger" icon="Delete" :show-text="false" tip="释放占用空间" aria-label="释放占用空间" :loading="busyKey === `deleted-${row.pid}-${row.fd}`" :disabled="!!busyKey" @click="emit('release', row)" /></template></HostRecordWorkspace>
  </ProfileSectionShell>
</template>

