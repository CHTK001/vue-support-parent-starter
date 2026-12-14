<script setup lang="ts">
/**
 * ReTable 骨架比例/行数 + load-more 时间戳 验收台（临时验收载体，验收后删除）
 *
 * 覆盖：
 *  - 骨架行宽按列宽比例（宽列骨架条宽、窄列窄）
 *  - 骨架行数按表体高度估算（高表多行）
 *  - element 引擎骨架同口径
 *  - load-more 载荷 requestedAt/loadedAt（远程滚动追加 + 本地切片追加）
 *  - 虚拟表下骨架交互（数据落地后行数/虚表正常）
 */
import { onMounted, ref } from "vue";
import ReTable from "@repo/ui/re-table";
import type { RePageResult, ReTableColumn, ReTableLoadParams } from "@repo/ui/re-table";

defineOptions({ name: "ReTableSkel2Lab" });

interface TimingRecord {
  zone: string;
  shellAt: number | null;
  firstRowAt: number | null;
  loadingGoneAt: number | null;
}

const counts = ref<Record<string, number>>({ shell: 0, rows: 0, loadingGone: 0 });
const timings = ref<TimingRecord[]>([]);
const loadStamps = ref<Record<string, { requestedAt?: number; loadedAt?: number; total?: number }>>({});
const moreStamps = ref<Array<{ page: number; requestedAt?: number; loadedAt?: number; total: number }>>([]);

function onZoneLoad(zone: string, payload: { requestedAt?: number; loadedAt?: number; total?: number }): void {
  loadStamps.value = { ...loadStamps.value, [zone]: { requestedAt: payload.requestedAt, loadedAt: payload.loadedAt, total: payload.total } };
}
function onMore(payload: { page: number; requestedAt?: number; loadedAt?: number; total: number }): void {
  moreStamps.value = [...moreStamps.value, { page: payload.page, requestedAt: payload.requestedAt, loadedAt: payload.loadedAt, total: payload.total }];
}

function makeRows(page: number, size: number): Array<Record<string, unknown>> {
  const rows: Array<Record<string, unknown>> = [];
  const base = ((page ?? 1) - 1) * size;
  for (let i = 0; i < size; i += 1) {
    const n = base + i + 1;
    rows.push({ id: n, name: `验收行-${n}`, status: n % 2 ? "启用" : "停用", memo: "骨架比例与追加时间戳验收数据" });
  }
  return rows;
}

const PAGE = 60;
const localRows = makeRows(1, PAGE);

const syncLoader = (params: ReTableLoadParams): RePageResult => {
  const size = params.pageSize ?? PAGE;
  const page = params.page ?? 1;
  return { records: makeRows(page, size), total: PAGE };
};

const asyncLoader = async (params: ReTableLoadParams): Promise<RePageResult> => {
  await new Promise((resolve) => setTimeout(resolve, 350));
  const size = params.pageSize ?? PAGE;
  const page = params.page ?? 1;
  return { records: makeRows(page, size), total: PAGE };
};

/** 列宽差异明显：窄列 60、宽列 240，骨架条应同比例 */
const wideCols: ReTableColumn[] = [
  { prop: "id", label: "ID", width: 60 },
  { prop: "name", label: "名称", width: 240 },
  { prop: "status", label: "状态", width: 90 },
  { prop: "memo", label: "说明", minWidth: 260 },
];

const ZONES = ["wide-skel", "tall-skel", "element-skel", "scroll-more", "virt-skel", "local-more"] as const;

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
</script>

<template>
  <div class="minlab">
    <h1>ReTable 骨架行比例/行数 + load-more 时间戳 验收台</h1>
    <p class="minlab__note">
      wide-skel 看骨架按列宽比例；tall-skel 看骨架行数随高度；element-skel 看 element 引擎骨架；
      scroll-more 滚到底触发追加并回显时间戳；virt-skel 看虚拟表数据落地；local-more 看本地切片追加时间戳。
    </p>

    <section data-zone="wide-skel">
      <h2>wide-skel：本地 :data + 门闸 3000 + 骨架（列宽 60/240/90）</h2>
      <ReTable
        :data="localRows"
        :columns="wideCols"
        row-key="id"
        :min-loading-time="8000"
        :loading-skeleton="true"
        :layout-table="{ fill: false, height: 280 }"
        :config="{ selection: { enable: false }, pagination: { enable: false } }"
        @load="(p) => onZoneLoad('wide-skel', p)"
      />
    </section>

    <section data-zone="tall-skel">
      <h2>tall-skel：本地 :data + 门闸 3000 + 骨架（高 560）</h2>
      <ReTable
        :data="localRows"
        :columns="wideCols"
        row-key="id"
        :min-loading-time="8000"
        :loading-skeleton="true"
        :layout-table="{ fill: false, height: 560 }"
        :config="{ selection: { enable: false }, pagination: { enable: false } }"
        @load="(p) => onZoneLoad('tall-skel', p)"
      />
    </section>

    <section data-zone="element-skel">
      <h2>element-skel：本地 :data（element 引擎）+ 门闸 3000 + 骨架</h2>
      <ReTable
        :data="localRows"
        :columns="wideCols"
        row-key="id"
        engine="element"
        :min-loading-time="8000"
        :loading-skeleton="true"
        :layout-table="{ fill: false, height: 280 }"
        :config="{ selection: { enable: false }, pagination: { enable: false } }"
        @load="(p) => onZoneLoad('element-skel', p)"
      />
    </section>

    <section data-zone="scroll-more">
      <h2>scroll-more：异步 loader + 滚动分页（追加带时间戳）</h2>
      <ReTable
        :loader="asyncLoader"
        :columns="wideCols"
        row-key="id"
        :min-loading-time="400"
        :loading-skeleton="true"
        :layout-table="{ fill: false, height: 320 }"
        :config="{ selection: { enable: false }, pagination: { enable: true, pageSize: 20, mode: 'scroll' } }"
        @load="(p) => onZoneLoad('scroll-more', p)"
        @load-more="onMore"
      />
    </section>

    <section data-zone="local-more">
      <h2>local-more：本地 :data + 滚动分页（切片追加时间戳）</h2>
      <ReTable
        :data="localRows"
        :columns="wideCols"
        row-key="id"
        :loading-skeleton="true"
        :layout-table="{ fill: false, height: 320 }"
        :config="{ selection: { enable: false }, pagination: { enable: true, pageSize: 20, mode: 'scroll' } }"
        @load-more="onMore"
      />
    </section>

    <section data-zone="ctrl-a">
      <h2>ctrl-a：本地 :data + 常驻选择（Ctrl+A 全选当前页 / 再按取消）</h2>
      <input data-ctrl-a-input type="text" placeholder="在此输入后按 Ctrl+A 应全选文本（不拦截）" style="width: 380px; padding: 6px 8px; margin-bottom: 8px" />
      <ReTable
        :data="localRows"
        :columns="wideCols"
        row-key="id"
        :show-selection="true"
        :layout-table="{ fill: false, height: 280 }"
        :config="{ selection: { enable: true }, pagination: { enable: false } }"
        @selection-change="(rows) => onZoneLoad('ctrl-a', { total: rows.length })"
      />
    </section>

    <section data-zone="virt-skel">
      <h2>virt-skel：同步 loader + 门闸 3000 + 骨架 + 虚拟滚动</h2>
      <ReTable
        :loader="syncLoader"
        :columns="wideCols"
        row-key="id"
        :min-loading-time="8000"
        :loading-skeleton="true"
        :virtual-scroll="true"
        :layout-table="{ fill: false, height: 320 }"
        :config="{ selection: { enable: false }, pagination: { enable: false } }"
        @load="(p) => onZoneLoad('virt-skel', p)"
      />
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
