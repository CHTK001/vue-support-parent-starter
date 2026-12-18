<script setup lang="ts">
/**
 * 磁盘视图（参考图 5–6）：概览为「活动时间 + 磁盘传输速率」两张曲线与 9 项读数；
 * 详情为「健康状况 / 设备信息 / SMART 属性」三张卡。
 *
 * <p>后端当前只提供分区容量（totalGb / usedGb / usage）与整机读写速率，
 * 单盘活动时间、响应时间、温度与 S.M.A.R.T. 表通道未提供，统一显示「—」或通道说明，
 * 不拿容量使用率冒充活动时间。</p>
 */
import { computed, ref } from "vue";
import PerfChart from "./PerfChart.vue";
import PerfHead from "./PerfHead.vue";
import type { ChartSeries, DevicePage } from "./types";
import type { PerfDiskIoRow, PerfDiskRow, PerfHist, PerfInfo } from "./usePerfFeed";
import { MISSING, fin, fmtAgo, fmtClock, fmtRate, fmtSpan, volumeOf } from "./format";

const props = withDefaults(defineProps<{
  disk: PerfDiskRow;
  index: number;
  info: PerfInfo;
  hist: PerfHist;
  spanSec: number;
  sampledAt?: number;
  diskIo?: PerfDiskIoRow[];
  diskIoError?: string;
}>(), { sampledAt: 0, diskIo: () => [], diskIoError: "" });

const page = ref<DevicePage>("overview");
const radix = ref<"dec" | "hex">("dec");

const vol = computed(() => volumeOf(props.disk.mount));
const title = computed(() => `磁盘 ${props.index}${vol.value ? ` (${vol.value})` : ""}`);
const model = computed(() => String(props.disk.name ?? "").trim());
const spanText = computed(() => fmtSpan(props.spanSec));

const totalGb = computed(() => (fin(props.disk.totalGb) && props.disk.totalGb > 0 ? props.disk.totalGb : null));
const usedGb = computed(() => (fin(props.disk.usedGb) ? props.disk.usedGb : null));
const usagePct = computed(() => {
  if (fin(props.disk.usage)) return Math.max(0, Math.min(100, props.disk.usage));
  if (totalGb.value && usedGb.value != null) return Math.max(0, Math.min(100, (usedGb.value / totalGb.value) * 100));
  return null;
});

/** 介质类型：后端只给卷标名，能识别就写，识别不了留「—」 */
const diskType = computed(() => {
  const name = String(props.disk.name ?? "");
  if (/NVMe/i.test(name)) return "SSD (NVMe)";
  if (/SSD/i.test(name)) return "SSD";
  if (/HDD|机械/i.test(name)) return "HDD";
  return MISSING;
});

/** 容量字节数文本（"466 GB (500,107,862,016 字节)" 口径） */
const capacityBytes = computed(() => {
  if (totalGb.value == null) return MISSING;
  const bytes = Math.round(totalGb.value * 1024 * 1024 * 1024);
  return `${Math.round(totalGb.value)} GB (${bytes.toLocaleString("en-US")} 字节)`;
});

/** 与当前盘匹配的磁盘 IO 累计行（名称含盘符或序号；只有一块盘时取首行） */
const ioRow = computed<PerfDiskIoRow | null>(() => {
  const rows = props.diskIo ?? [];
  if (!rows.length) return null;
  const letter = vol.value.replace(":", "");
  const hit = rows.find(r => {
    const name = String(r.name ?? "");
    return (letter && name.toUpperCase().includes(letter)) || name.includes(String(props.index));
  });
  return hit ?? (rows.length === 1 ? rows[0] : null);
});

/** 全机磁盘读写曲线（单盘速率未提供，图上以「全机合计」小字注明口径） */
const rateSeries = computed<ChartSeries[]>(() => [
  { values: props.hist.diskRead.map(s => s.v), color: "var(--argus-io)", fill: false },
  { values: props.hist.diskWrite.map(s => s.v), color: "var(--argus-io)", dashed: true, fill: false },
]);
function rateTip(idx: number): string[] {
  const times = props.hist.times;
  const ago = times.length ? fmtAgo((times[times.length - 1] - times[Math.max(0, Math.min(times.length - 1, idx))]) / 1000) : "";
  return [
    ago,
    `— 读取 ${fmtRate(props.hist.diskRead[idx]?.v)}`,
    `-- 写入 ${fmtRate(props.hist.diskWrite[idx]?.v)}`,
  ];
}

const stats = computed(() => [
  { title: "活动时间", value: MISSING, unit: "%", note: "" },
  { title: "平均响应时间", value: MISSING, unit: "毫秒", note: "" },
  { title: "读取速度", value: fmtRate(props.info.diskReadKbs), unit: "", note: "全机合计" },
  { title: "写入速度", value: fmtRate(props.info.diskWriteKbs), unit: "", note: "全机合计" },
  { title: "温度", value: MISSING, unit: "°C", note: "" },
  { title: "容量", value: totalGb.value != null ? String(Math.round(totalGb.value)) : MISSING, unit: totalGb.value != null ? "GB" : "", note: totalGb.value != null && usedGb.value != null ? `已用 ${usedGb.value.toFixed(1)} GB` : "" },
  { title: "类型", value: diskType.value, unit: "", note: "" },
  { title: "卷", value: vol.value || "无", unit: "", note: "" },
  { title: "警告温度", value: MISSING, unit: "°C", note: "" },
]);

/** 健康卡的三条进度条：状态 / 剩余寿命 / 温度 / 可用备用空间（值均未提供，仅保留版式） */
const healthMeters = computed(() => [
  { key: "life", label: "剩余寿命", value: MISSING, note: "" },
  { key: "temp", label: "温度", value: MISSING, note: "警告 — °C - 严重 — °C" },
  { key: "spare", label: "可用备用空间", value: MISSING, note: "阈值 —" },
]);

/** 健康卡数据行（6 项） */
const healthFacts = computed(() => [
  { title: "读取总量", value: ioRow.value && fin(ioRow.value.readBytes) ? fmtBytesShort(ioRow.value.readBytes) : MISSING },
  { title: "写入总量", value: ioRow.value && fin(ioRow.value.writtenBytes) ? fmtBytesShort(ioRow.value.writtenBytes) : MISSING },
  { title: "通电时间", value: MISSING },
  { title: "通电次数", value: MISSING },
  { title: "不安全关机", value: MISSING },
  { title: "介质错误", value: MISSING },
]);

function fmtBytesShort(bytes: number): string {
  const gb = bytes / 1024 / 1024 / 1024;
  if (gb >= 1024) return `${(gb / 1024).toFixed(1)} TB`;
  return `${gb.toFixed(1)} GB`;
}

/** 设备信息两列 */
const deviceLeft = computed(() => [
  { label: "型号", value: model.value || MISSING },
  { label: "固件版本", value: MISSING },
  { label: "序列号", value: MISSING },
  { label: "容量", value: capacityBytes.value },
  { label: "卷", value: vol.value || "无" },
]);
const deviceRight = computed(() => [
  { label: "接口", value: MISSING },
  { label: "传输模式", value: MISSING },
  { label: "标准", value: String(props.disk.fsType ?? "").trim() || MISSING },
  { label: "扇区大小", value: MISSING },
  { label: "支持的功能", value: MISSING },
]);

/** SMART 三分组表头（图 6：健康 / 使用情况 / 温度） */
const smartGroups = [
  { key: "health", title: "健康", rows: ["严重警告", "可用备用空间", "可用备用空间阈值", "已用寿命", "介质与数据完整性错误", "错误日志条目"] },
  { key: "usage", title: "使用情况", rows: ["读取数据单位", "写入数据单位", "主机读取命令", "主机写入命令", "控制器忙碌时间", "通电次数", "通电时间", "不安全关机次数"] },
  { key: "temp", title: "温度", rows: ["综合温度", "温度传感器 1", "温度传感器 2", "警告温度时间", "严重温度时间", "热管理温度 1 转换次数", "热管理温度 2 转换次数", "热管理温度 1 总时间", "热管理温度 2 总时间"] },
];
</script>

<template>
  <div class="pv disk-view" :data-page="page">
    <PerfHead :title="title" :model="model" :page="page" @update:page="page = $event" />

    <!-- ============ 概览 ============ -->
    <template v-if="page === 'overview'">
      <!-- 活动时间 -->
      <div class="pv-frame disk-frame" :style="{ '--tone': 'var(--argus-io)' }">
        <div class="pv-frame__cap">
          <span class="pv-frame__label">活动时间</span>
          <span class="pv-frame__value">{{ MISSING }}<small>%</small></span>
        </div>
        <p class="pv-empty disk-empty">通道未提供单盘活动时间</p>
        <div class="pv-frame__axis">
          <span>{{ spanText }}</span>
        </div>
      </div>

      <!-- 磁盘传输速率（单盘速率通道未提供，按整机读写曲线标注口径） -->
      <div class="pv-frame disk-frame" :style="{ '--tone': 'var(--argus-io)' }">
        <div class="pv-frame__cap">
          <span class="pv-frame__label">磁盘传输速率<small>全机合计</small></span>
          <span class="pv-frame__value">{{ fmtRate(info.diskReadKbs) }}</span>
        </div>
        <PerfChart
          :series="rateSeries"
          :height="150"
          :tooltip="rateTip"
          aria-label="磁盘读写速率曲线（全机合计）"
        />
        <div class="pv-frame__axis">
          <span>{{ spanText }}</span>
          <span class="pv-frame__legend">
            <span><i :style="{ color: 'var(--argus-io)' }"></i>读取</span>
            <span><i class="is-dashed" :style="{ color: 'var(--argus-io)' }"></i>写入</span>
          </span>
        </div>
      </div>

      <!-- 读数 -->
      <div class="pv-stats">
        <div class="pv-figures disk-figures">
          <div v-for="s in stats" :key="s.title" class="pv-stat">
            <span class="pv-stat__title">{{ s.title }}</span>
            <span class="pv-stat__value">{{ s.value }}<small v-if="s.unit && s.value !== MISSING">{{ s.unit }}</small></span>
            <span v-if="s.note" class="pv-stat__note">{{ s.note }}</span>
          </div>
        </div>
      </div>
    </template>

    <!-- ============ 详情 ============ -->
    <template v-else>
      <!-- 健康状况 -->
      <section class="pv-card">
        <div class="pv-card__head">
          <h4 class="pv-card__title">健康状况</h4>
          <span class="pv-card__note">读取于 {{ sampledAt ? fmtClock(sampledAt) : MISSING }}</span>
        </div>
        <div class="disk-meters">
          <div class="disk-meter">
            <div class="disk-meter__cap">
              <span>状态</span>
              <b class="is-muted">{{ MISSING }}</b>
            </div>
            <div class="disk-meter__track"><i style="width: 0%" /></div>
            <small class="disk-meter__note">通道未提供 S.M.A.R.T. 状态</small>
          </div>
          <div v-for="m in healthMeters" :key="m.key" class="disk-meter">
            <div class="disk-meter__cap">
              <span>{{ m.label }}</span>
              <b class="is-muted">{{ m.value }}</b>
            </div>
            <div class="disk-meter__track"><i style="width: 0%" /></div>
            <small class="disk-meter__note">{{ m.note || "通道未提供" }}</small>
          </div>
        </div>
        <div class="disk-facts">
          <div v-for="f in healthFacts" :key="f.title" class="disk-fact">
            <span>{{ f.title }}</span>
            <b :class="{ 'is-muted': f.value === MISSING }">{{ f.value }}</b>
          </div>
        </div>
        <p v-if="diskIoError" class="pv-note">磁盘 IO 通道：{{ diskIoError }}</p>
      </section>

      <!-- 设备信息 -->
      <section class="pv-card">
        <div class="pv-card__head"><h4 class="pv-card__title">设备信息</h4></div>
        <div class="pv-grid2">
          <dl class="disk-info">
            <template v-for="r in deviceLeft" :key="r.label">
              <dt>{{ r.label }}</dt>
              <dd :class="{ 'is-muted': r.value === MISSING }">{{ r.value }}</dd>
            </template>
          </dl>
          <dl class="disk-info">
            <template v-for="r in deviceRight" :key="r.label">
              <dt>{{ r.label }}</dt>
              <dd :class="{ 'is-muted': r.value === MISSING }">{{ r.value }}</dd>
            </template>
          </dl>
        </div>
      </section>

      <!-- SMART 属性 -->
      <section class="pv-card">
        <div class="pv-card__head">
          <h4 class="pv-card__title">SMART 属性 <small>NVMe 健康日志</small></h4>
          <div class="pv-tabs" role="group" aria-label="数值进制">
            <button type="button" class="pv-tabs__btn" :class="{ 'is-on': radix === 'dec' }" :aria-pressed="radix === 'dec'" @click="radix = 'dec'">十进制</button>
            <button type="button" class="pv-tabs__btn" :class="{ 'is-on': radix === 'hex' }" :aria-pressed="radix === 'hex'" @click="radix = 'hex'">十六进制</button>
          </div>
        </div>
        <div class="disk-smart">
          <div v-for="g in smartGroups" :key="g.key" class="disk-smart__col">
            <div class="disk-smart__head"><span>{{ g.title }}</span><span>数值</span><span>原始值</span></div>
            <div v-for="row in g.rows" :key="row" class="disk-smart__row">
              <span>{{ row }}</span><span class="is-muted">{{ MISSING }}</span><span class="is-muted">{{ MISSING }}</span>
            </div>
          </div>
        </div>
        <p class="pv-note">当前采集通道未提供 S.M.A.R.T. / NVMe 健康日志（需管理员权限或厂商驱动），表中数值显示「—」。</p>
      </section>
    </template>
  </div>
</template>

<style scoped lang="scss">
@use "./_perf-kit.scss";

.disk-frame + .disk-frame { margin-top: 12px; }
.disk-empty { min-height: 118px; }
.disk-figures { grid-template-columns: repeat(auto-fill, minmax(128px, 1fr)); }

/* 健康卡：四条进度条 */
.disk-meters {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(168px, 1fr));
  gap: 12px 18px;
}
.disk-meter { min-width: 0; }
.disk-meter__cap {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  color: var(--argus-ink-2);
}
.disk-meter__cap b { font-size: 15px; font-weight: 600; color: var(--argus-ink); font-variant-numeric: tabular-nums; }
.disk-meter__cap b.is-muted { color: var(--argus-ink-3); }
.disk-meter__track {
  height: 6px;
  margin: 5px 0 4px;
  border-radius: 3px;
  overflow: hidden;
  background: var(--argus-hover);
}
.disk-meter__track i { display: block; height: 100%; border-radius: 3px; background: var(--argus-io); }
.disk-meter__note { display: block; font-size: 11px; color: var(--argus-ink-3); }

.disk-facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(104px, 1fr));
  gap: 10px 16px;
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--argus-stroke);
}
.disk-fact { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.disk-fact span { font-size: 12px; color: var(--argus-ink-2); }
.disk-fact b { font-size: 15px; font-weight: 600; color: var(--argus-ink); font-variant-numeric: tabular-nums; }
.disk-fact b.is-muted { color: var(--argus-ink-3); }

/* 设备信息：两列标签-数值 */
.disk-info {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 6px 16px;
  margin: 0;
  align-items: baseline;
}
.disk-info dt { font-size: 13px; color: var(--argus-ink-2); white-space: nowrap; }
.disk-info dd { margin: 0; min-width: 0; font-size: 13px; color: var(--argus-ink); overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.disk-info dd.is-muted { color: var(--argus-ink-3); }

/* SMART 三列表 */
.pv-card__title small { margin-left: 6px; font-size: 12px; font-weight: 400; color: var(--argus-ink-3); }
.disk-smart {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px 14px;
  min-width: 0;
}
.disk-smart__col {
  min-width: 0;
  border: 1px solid var(--argus-stroke);
  border-radius: 6px;
  overflow: hidden;
}
.disk-smart__head,
.disk-smart__row {
  display: grid;
  grid-template-columns: minmax(0, 1.5fr) minmax(0, 0.9fr) minmax(0, 0.9fr);
  gap: 6px;
  align-items: center;
  padding: 5px 8px;
  font-size: 12px;
  line-height: 1.35;
}
.disk-smart__head {
  background: var(--argus-hover);
  color: var(--argus-ink-2);
  font-weight: 600;
}
.disk-smart__head span:not(:first-child),
.disk-smart__row span:not(:first-child) { text-align: right; font-variant-numeric: tabular-nums; }
.disk-smart__row { border-top: 1px solid var(--argus-stroke); color: var(--argus-ink); }
.disk-smart__row span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.disk-smart .is-muted { color: var(--argus-ink-3); }

@container pf (max-width: 900px) {
  .disk-smart { grid-template-columns: minmax(0, 1fr); }
}
</style>
