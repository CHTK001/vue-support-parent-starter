<script setup lang="ts">
/**
 * ReTable 虚拟表骨架不重现 + 缓存浅拷贝 验收台（临时验收载体，验收后删除）
 *
 * 覆盖：
 *  - virt-scroll：虚拟滚动长数据（500 条）滚动到底触发追加时，骨架单元格不重现，
 *    且追加行数真实增加（走 scrollLoadingMore 而非表体空）。
 *  - cache-hit：同一 loader 第二次取数命中缓存时，load 载荷 requestedAt 为本次时刻，
 *    且缓存存档对象不被改写（第二次命中时间戳与第一次不同、可序列化、total 一致）。
 */
import { onMounted, ref } from "vue";
import ReTable from "@repo/ui/re-table";
import type { RePageResult, ReTableColumn, ReTableLoadParams } from "@repo/ui/re-table";

defineOptions({ name: "ReTableVirtCacheLab" });

const cacheTableRef = ref<InstanceType<typeof ReTable> | null>(null);

async function refreshCacheTable(): Promise<void> {
  await cacheTableRef.value?.reload?.();
}

interface TimingRecord {
  zone: string;
  shellAt: number | null;
  firstRowAt: number | null;
  loadingGoneAt: number | null;
}

const counts = ref<Record<string, number>>({ shell: 0, rows: 0, loadingGone: 0 });
const timings = ref<TimingRecord[]>([]);
const loadStamps = ref<Record<string, Array<{ requestedAt?: number; loadedAt?: number; total?: number }>>>({});
const moreStamps = ref<Array<{ page: number; requestedAt?: number; loadedAt?: number; total: number }>>([]);

function onZoneLoad(zone: string, payload: { requestedAt?: number; loadedAt?: number; total?: number }): void {
  const prev = loadStamps.value[zone] ?? [];
  loadStamps.value = { ...loadStamps.value, [zone]: [...prev, { requestedAt: payload.requestedAt, loadedAt: payload.loadedAt, total: payload.total }] };
}
function onMore(payload: { page: number; requestedAt?: number; loadedAt?: number; total: number }): void {
  moreStamps.value = [...moreStamps.value, { page: payload.page, requestedAt: payload.requestedAt, loadedAt: payload.loadedAt, total: payload.total }];
}

function makeRows(page: number, size: number, total = 500): Array<Record<string, unknown>> {
  const rows: Array<Record<string, unknown>> = [];
  const base = ((page ?? 1) - 1) * size;
  for (let i = 0; i < size && base + i < total; i += 1) {
    const n = base + i + 1;
    rows.push({ id: n, name: `验收行-${n}`, status: n % 2 ? "启用" : "停用", memo: "虚拟表追加与缓存命中验收数据" });
  }
  return rows;
}

const TOTAL = 500;
const virtLoader = async (params: ReTableLoadParams): Promise<RePageResult> => {
  await new Promise((resolve) => setTimeout(resolve, 350));
  const size = params.pageSize ?? 100;
  const page = params.page ?? 1;
  return { records: makeRows(page, size, TOTAL), total: TOTAL };
};

const cacheLoader = async (params: ReTableLoadParams): Promise<RePageResult> => {
  await new Promise((resolve) => setTimeout(resolve, 120));
  const size = params.pageSize ?? 50;
  const page = params.page ?? 1;
  return { records: makeRows(page, size, 60), total: 60 };
};

const columns: ReTableColumn[] = [
  { prop: "id", label: "ID", width: 90 },
  { prop: "name", label: "名称", width: 180 },
  { prop: "status", label: "状态", width: 120 },
  { prop: "memo", label: "说明", minWidth: 260 },
];

const ZONES = ["virt-scroll", "cache-hit"] as const;

function observeZone(zone: string): void {
  const box = document.querySelector(`[data-zone="${zone}"]`);
  if (!box) return;
  const t0 = performance.now();
  const record: TimingRecord = { zone, shellAt: null, firstRowAt: null, loadingGoneAt: null };
  const sample = () => {
    const rows = box.querySelectorAll(".vxe-body--row, .el-table__row").length;
    const loading = (box.textContent ?? "").includes("正在加载") || !!box.querySelector(".re-table__loading");
    const shellShown = !!box.querySelector(".re-table__wrap, .re-table, .vxe-table, .el-table") || loading || rows > 0;
    if (record.shellAt === null && shellShown) { record.shellAt = performance.now() - t0; counts.value.shell += 1; }
    if (record.firstRowAt === null && rows > 0) { record.firstRowAt = performance.now() - t0; counts.value.rows += 1; }
    if (record.firstRowAt !== null && record.loadingGoneAt === null && !loading && rows > 0) {
      record.loadingGoneAt = performance.now() - t0; counts.value.loadingGone += 1;
    }
  };
  sample();
  const timer = window.setInterval(sample, 20);
  const finish = () => {
    sample(); window.clearInterval(timer);
    timings.value = [...timings.value.filter((t) => t.zone !== zone), record];
  };
  const poll = window.setInterval(() => { if (record.loadingGoneAt !== null) finish(); }, 100);
  window.setTimeout(() => { window.clearInterval(poll); finish(); }, 8000);
  void poll;
}

onMounted(() => { ZONES.forEach((zone) => observeZone(zone)); });

function round(value: number | null): number { return value === null ? -1 : Math.round(value); }

defineExpose({ loadStamps, moreStamps });
</script>

<template>
  <div class="minlab">
    <h1>ReTable 虚拟表骨架不重现 + 缓存浅拷贝 验收台</h1>
    <p class="minlab__note">
      virt-scroll：虚拟滚动长数据，滚到底触发追加时骨架不应重现；cache-hit：开缓存，第二次取数应命中且时间戳为本次时刻。
    </p>

    <section data-zone="virt-scroll">
      <h2>virt-scroll：500 条 + 虚拟滚动 + 滚动分页追加</h2>
      <ReTable
        :loader="virtLoader"
        :columns="columns"
        row-key="id"
        :min-loading-time="400"
        :loading-skeleton="true"
        :virtual-scroll="true"
        :layout-table="{ fill: false, height: 320 }"
        :config="{ selection: { enable: false }, pagination: { enable: true, pageSize: 100, mode: 'scroll' } }"
        @load="(p) => onZoneLoad('virt-scroll', p)"
        @load-more="onMore"
      />
    </section>

    <section data-zone="cache-hit">
      <h2>cache-hit：异步 loader + 开缓存（命中走浅拷贝时间戳）</h2>
      <ReTable
        ref="cacheTableRef"
        :loader="cacheLoader"
        :columns="columns"
        row-key="id"
        :min-loading-time="400"
        :loading-skeleton="true"
        :cache="true"
        table-id="virt-cache-lab"
        :cache-key="'virt-cache-lab'"
        :layout-table="{ fill: false, height: 280 }"
        :config="{ selection: { enable: false }, pagination: { enable: false } }"
        @load="(p) => onZoneLoad('cache-hit', p)"
      />
      <button data-cache-refresh type="button" style="margin-top: 8px" @click="refreshCacheTable">刷新（绕过缓存再取一次）</button>
    </section>

    <pre data-timings>{{ JSON.stringify({ counts, loadStamps, moreStamps, timings: timings.map((t) => ({ zone: t.zone, shellAt: round(t.shellAt), firstRowAt: round(t.firstRowAt), loadingGoneAt: round(t.loadingGoneAt) })) }, null, 2) }}</pre>
  </div>
</template>

<style scoped>
.minlab { display: grid; gap: 24px; padding: 16px; }
.minlab h1 { margin: 0; font-size: 20px; }
.minlab h2 { margin: 0 0 8px; font-size: 15px; }
.minlab__note { margin: 0; color: var(--el-text-color-secondary); }
[data-timings] { margin: 0; padding: 12px; border: 1px solid var(--el-border-color-lighter); border-radius: 6px; overflow: auto; font-size: 12px; }
</style>
