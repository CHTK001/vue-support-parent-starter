<script setup lang="ts">
/**
 * 磁盘视图（参考图 5–6）：概览为「活动时间 + 磁盘传输速率」两张曲线与 9 项读数；
 * 详情为「健康状况 / 设备信息 / SMART 属性」三张卡。
 *
 * <p>数据来源：perf 性能扩展快照的物理磁盘（活动时间 / 平均响应时间 / 读写速率 / 读写总量 /
 * 介质类型 / 固件 / 序列号 / 健康状态 / 卷），曲线取采样缓冲里的每盘历史；
 * 没有快照时退回分区容量口径（全机合计读写）。温度 / 剩余寿命 / 通电时间与 S.M.A.R.T. 表
 * 需管理员权限，读不到时显示「—」，不拿容量使用率冒充活动时间。</p>
 */
import { computed, ref } from "vue";
import PerfChart from "./PerfChart.vue";
import PerfHead from "./PerfHead.vue";
import type { ChartSeries, DevicePage } from "./types";
import type { PerfDiskDetail, PerfDiskIoRow, PerfDiskRow, PerfHist, PerfInfo, PerfSample } from "./usePerfFeed";
import { fmtRespMs, physDiskType } from "./devices";
import { MISSING, clamp, fin, fmt1, fmtAgo, fmtClock, fmtCount, fmtRate, fmtSpan, volumeOf } from "./format";

const props = withDefaults(defineProps<{
  disk: PerfDiskRow;
  /** perf 快照的物理磁盘（有则优先：活动时间 / 响应 / 读写速率 / 健康 / 设备信息） */
  phys?: PerfDiskDetail | null;
  index: number;
  info: PerfInfo;
  hist: PerfHist;
  spanSec: number;
  sampledAt?: number;
  diskIo?: PerfDiskIoRow[];
  diskIoError?: string;
}>(), { phys: null, sampledAt: 0, diskIo: () => [], diskIoError: "" });

const page = ref<DevicePage>("overview");
const radix = ref<"dec" | "hex">("dec");

/** perf 快照的物理磁盘（通道不支持时为 null → 退回分区口径） */
const phys = computed<PerfDiskDetail | null>(() => props.phys ?? null);
/** 物理磁盘序号（对应采样缓冲的每盘历史下标） */
const physIdx = computed(() => (fin(phys.value?.index) && phys.value.index >= 0 ? Math.round(phys.value.index) : props.index));

const vol = computed(() => volumeOf(props.disk.mount));
const title = computed(() => {
  const vols = Array.isArray(phys.value?.volumes) ? phys.value!.volumes!.filter(Boolean).join(" ") : "";
  const suffix = vols || vol.value;
  return `磁盘 ${props.index}${suffix ? ` (${suffix})` : ""}`;
});
const model = computed(() => (String(phys.value?.model ?? "").trim() || String(props.disk.name ?? "").trim()));
const spanText = computed(() => fmtSpan(props.spanSec));

const totalGb = computed(() => (fin(props.disk.totalGb) && props.disk.totalGb > 0 ? props.disk.totalGb : null));
const usedGb = computed(() => (fin(props.disk.usedGb) ? props.disk.usedGb : null));
const usagePct = computed(() => {
  if (fin(props.disk.usage)) return Math.max(0, Math.min(100, props.disk.usage));
  if (totalGb.value && usedGb.value != null) return Math.max(0, Math.min(100, (usedGb.value / totalGb.value) * 100));
  return null;
});

/** 介质类型：优先快照的 mediaType + busType（"SSD (NVMe)"）；否则按卷标名猜 */
const diskType = computed(() => {
  if (phys.value && (phys.value.mediaType || phys.value.busType)) return physDiskType(phys.value);
  const name = String(props.disk.name ?? "");
  if (/NVMe/i.test(name)) return "SSD (NVMe)";
  if (/SSD/i.test(name)) return "SSD";
  if (/HDD|机械/i.test(name)) return "HDD";
  return MISSING;
});

/** 容量字节数文本（"466 GB (500,107,862,016 字节)" 口径）：快照 sizeBytes 优先 */
const capacityBytes = computed(() => {
  const sizeB = phys.value?.sizeBytes;
  const bytes = fin(sizeB) && sizeB > 0 ? sizeB : (totalGb.value != null ? Math.round(totalGb.value * 1024 * 1024 * 1024) : null);
  if (bytes == null) return MISSING;
  return `${Math.round(bytes / 1024 / 1024 / 1024)} GB (${bytes.toLocaleString("en-US")} 字节)`;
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

/** 取曲线最后一个非空值 */
function lastOf(list: PerfSample[]): number | null {
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].v != null) return list[i].v;
  }
  return null;
}

/** 本盘历史（perf 快照的每盘缓冲；无快照时为空，改用全机合计） */
const activeHist = computed<PerfSample[]>(() => props.hist.diskActive[physIdx.value] ?? []);
const readHist = computed<PerfSample[]>(() => props.hist.diskReadByDisk[physIdx.value] ?? []);
const writeHist = computed<PerfSample[]>(() => props.hist.diskWriteByDisk[physIdx.value] ?? []);

/** 活动时间曲线：单盘活动时间（有快照才画） */
const activeSeries = computed<ChartSeries[]>(() => [{ values: activeHist.value.map(s => s.v), color: "var(--argus-io)", fill: true }]);
const hasActive = computed(() => fin(phys.value?.activePercent) || activeHist.value.some(s => s.v != null));
const activeValue = computed<number | null>(() => {
  if (fin(phys.value?.activePercent)) return clamp(phys.value.activePercent);
  const v = lastOf(activeHist.value);
  return v != null ? clamp(v) : null;
});
function activeTip(idx: number): string[] {
  const times = props.hist.times;
  const ago = times.length ? fmtAgo((times[times.length - 1] - times[Math.max(0, Math.min(times.length - 1, idx))]) / 1000) : "";
  const v = activeHist.value[idx]?.v;
  return [ago, `— 活动时间 ${fin(v) ? `${Math.round(clamp(v))}%` : MISSING}`];
}

/** 磁盘传输速率曲线：有快照按本盘读 / 写（KB/s），否则退回全机合计并注明口径 */
const rateSeries = computed<ChartSeries[]>(() => {
  if (phys.value) {
    return [
      { values: readHist.value.map(s => s.v), color: "var(--argus-io)", fill: false },
      { values: writeHist.value.map(s => s.v), color: "var(--argus-io)", dashed: true, fill: false },
    ];
  }
  return [
    { values: props.hist.diskRead.map(s => s.v), color: "var(--argus-io)", fill: false },
    { values: props.hist.diskWrite.map(s => s.v), color: "var(--argus-io)", dashed: true, fill: false },
  ];
});
const rateReadNow = computed<number | null>(() => {
  if (phys.value) return fin(phys.value.readKbps) ? phys.value.readKbps : lastOf(readHist.value);
  return fin(props.info.diskReadKbs) ? props.info.diskReadKbs : lastOf(props.hist.diskRead);
});
const rateWriteNow = computed<number | null>(() => {
  if (phys.value) return fin(phys.value.writeKbps) ? phys.value.writeKbps : lastOf(writeHist.value);
  return fin(props.info.diskWriteKbs) ? props.info.diskWriteKbs : lastOf(props.hist.diskWrite);
});
function rateTip(idx: number): string[] {
  const times = props.hist.times;
  const ago = times.length ? fmtAgo((times[times.length - 1] - times[Math.max(0, Math.min(times.length - 1, idx))]) / 1000) : "";
  const r = phys.value ? readHist.value[idx]?.v : props.hist.diskRead[idx]?.v;
  const w = phys.value ? writeHist.value[idx]?.v : props.hist.diskWrite[idx]?.v;
  return [ago, `— 读取 ${fmtRate(r)}`, `-- 写入 ${fmtRate(w)}`];
}

/** 健康状态中文（快照的 HealthStatus：Healthy / Warning / Unhealthy） */
const healthText = computed(() => {
  const h = String(phys.value?.health ?? "").trim();
  if (!h) return MISSING;
  const low = h.toLowerCase();
  if (low === "healthy" || low === "ok") return "良好";
  if (low === "warning") return "警告";
  if (low === "unhealthy") return "不良";
  return h;
});
const healthOk = computed(() => {
  const low = String(phys.value?.health ?? "").trim().toLowerCase();
  return low === "healthy" || low === "ok";
});

const stats = computed(() => {
  const p = phys.value;
  const capGb = fin(p?.sizeBytes) && p.sizeBytes > 0 ? p.sizeBytes / 1073741824 : totalGb.value;
  const usedNote = usedGb.value != null && capGb != null ? `${p && vol.value ? `${vol.value} ` : ""}已用 ${usedGb.value.toFixed(1)} GB` : "";
  const vols = Array.isArray(p?.volumes) ? p!.volumes!.filter(Boolean).join(" ") : "";
  return [
    { title: "活动时间", value: activeValue.value != null ? String(Math.round(activeValue.value)) : MISSING, unit: "%", note: "" },
    { title: "平均响应时间", value: fin(p?.avgResponseMs) ? fmt1(p!.avgResponseMs) : MISSING, unit: "毫秒", note: "" },
    { title: "读取速度", value: fmtRate(rateReadNow.value), unit: "", note: p ? "" : "全机合计" },
    { title: "写入速度", value: fmtRate(rateWriteNow.value), unit: "", note: p ? "" : "全机合计" },
    { title: "温度", value: fin(p?.temperatureC) ? String(Math.round(p!.temperatureC!)) : MISSING, unit: "°C", note: fin(p?.temperatureC) ? "" : "SMART 不可用" },
    { title: "容量", value: capGb != null ? String(Math.round(capGb)) : MISSING, unit: capGb != null ? "GB" : "", note: usedNote },
    { title: "类型", value: diskType.value, unit: "", note: "" },
    { title: "卷", value: vols || vol.value || "无", unit: "", note: "" },
    { title: "警告温度", value: fin(p?.temperatureMaxC) ? String(Math.round(p!.temperatureMaxC!)) : MISSING, unit: "°C", note: "" },
  ];
});

/** 健康卡的进度条：剩余寿命（100 − 磨损）/ 温度（含警告温度）/ 可用备用空间；SMART 计数器读不到时为「—」 */
const lifeLeft = computed<number | null>(() => (fin(phys.value?.wearPercent) ? clamp(100 - phys.value!.wearPercent!) : null));
const healthMeters = computed(() => {
  const p = phys.value;
  const temp = fin(p?.temperatureC) ? p!.temperatureC! : null;
  const maxT = fin(p?.temperatureMaxC) ? p!.temperatureMaxC! : null;
  const critT = fin(p?.criticalTemperatureC) ? p!.criticalTemperatureC! : null;
  const spare = fin(p?.sparePercent) ? p!.sparePercent! : null;
  const spareTh = fin(p?.spareThresholdPercent) ? p!.spareThresholdPercent! : null;
  return [
    {
      key: "life",
      label: "剩余寿命",
      value: lifeLeft.value != null ? `${Math.round(lifeLeft.value)}%` : MISSING,
      meter: lifeLeft.value ?? 0,
      note: lifeLeft.value != null ? `已用寿命 ${fmt1(p?.wearPercent)}%` : "需管理员权限读取 SMART",
    },
    {
      key: "temp",
      label: "温度",
      value: temp != null ? `${Math.round(temp)} °C` : MISSING,
      meter: temp != null ? clamp(temp) : 0,
      note: `警告 ${maxT != null ? `${Math.round(maxT)} °C` : MISSING} - 严重 ${critT != null ? `${Math.round(critT)} °C` : MISSING}`,
    },
    {
      key: "spare",
      label: "可用备用空间",
      value: spare != null ? `${Math.round(spare)}%` : MISSING,
      meter: spare != null ? clamp(spare) : 0,
      note: `阈值 ${spareTh != null ? `${Math.round(spareTh)}%` : MISSING}`,
    },
  ];
});
const healthPct = computed(() => {
  const v = healthText.value;
  if (v === "良好") return 100;
  if (v === "警告") return 60;
  if (v === "不良") return 20;
  return 0;
});

/** 健康卡数据行（6 项）：读写总量取快照累计字节，其次 disk-io 分区 */
const healthFacts = computed(() => {
  const p = phys.value;
  const readB = fin(p?.readTotalBytes) ? p!.readTotalBytes! : (ioRow.value && fin(ioRow.value.readBytes) ? ioRow.value.readBytes : null);
  const writeB = fin(p?.writeTotalBytes) ? p!.writeTotalBytes! : (ioRow.value && fin(ioRow.value.writtenBytes) ? ioRow.value.writtenBytes : null);
  const hours = p?.powerOnHours;
  const mediaErr = fin(p?.mediaErrors)
    ? fmtCount(p!.mediaErrors!)
    : (fin(p?.readErrorsUncorrected) || fin(p?.writeErrorsUncorrected)
      ? String((p!.readErrorsUncorrected ?? 0) + (p!.writeErrorsUncorrected ?? 0))
      : MISSING);
  return [
    { title: "读取总量", value: readB != null ? fmtBytesShort(readB) : MISSING },
    { title: "写入总量", value: writeB != null ? fmtBytesShort(writeB) : MISSING },
    { title: "通电时间", value: fin(hours) ? `${Math.round(hours)} 小时` : MISSING },
    { title: "通电次数", value: fin(p?.powerCycles) ? fmtCount(p!.powerCycles!) : MISSING },
    { title: "不安全关机", value: fin(p?.unsafeShutdowns) ? fmtCount(p!.unsafeShutdowns!) : MISSING },
    { title: "介质错误", value: mediaErr },
  ];
});

function fmtBytesShort(bytes: number): string {
  const gb = bytes / 1024 / 1024 / 1024;
  if (gb >= 1024) return `${(gb / 1024).toFixed(1)} TB`;
  return `${gb.toFixed(1)} GB`;
}

/** 设备信息两列 */
const deviceLeft = computed(() => {
  const p = phys.value;
  const vols = Array.isArray(p?.volumes) && p!.volumes!.length ? p!.volumes!.filter(Boolean).join(" ") : "";
  return [
    { label: "型号", value: model.value || MISSING },
    { label: "固件版本", value: String(p?.firmware ?? "").trim() || MISSING },
    { label: "序列号", value: String(p?.serial ?? "").trim() || MISSING },
    { label: "容量", value: capacityBytes.value },
    { label: "卷", value: vols || vol.value || "无" },
    { label: "分区样式", value: String(p?.partitionStyle ?? "").trim() || MISSING },
  ];
});
const deviceRight = computed(() => {
  const p = phys.value;
  const logical = fin(p?.logicalSectorBytes) && p!.logicalSectorBytes! > 0 ? p!.logicalSectorBytes! : null;
  const physical = fin(p?.physicalSectorBytes) && p!.physicalSectorBytes! > 0 ? p!.physicalSectorBytes! : null;
  const sector = logical != null && physical != null
    ? `${logical} / ${physical} 字节`
    : (logical != null ? `${logical} 字节` : (physical != null ? `${physical} 字节` : MISSING));
  return [
    { label: "接口", value: String(p?.busType ?? "").trim() || MISSING },
    { label: "传输模式", value: String(p?.mediaType ?? "").trim() || MISSING },
    { label: "标准", value: String(props.disk.fsType ?? "").trim() || MISSING },
    { label: "扇区大小", value: sector },
    { label: "支持的功能", value: MISSING },
  ];
});

/** SMART 表某项的（数值 / 原始值）：来自 NVMe 健康日志 / ATA SMART 属性（Linux smartctl）或存储可靠性计数器（Windows），通道未上报时保持「—」 */
function smartCell(group: string, row: string): { value: string; raw: string } {
  const p = phys.value;
  const none = { value: MISSING, raw: MISSING };
  if (!p) return none;
  const n = (v: unknown): number | null => (fin(v) ? v : null);
  const plain = (v: unknown) => (n(v) != null ? { value: fmtCount(n(v)!), raw: String(Math.round(n(v)!)) } : none);
  const deg = (v: unknown) => (n(v) != null ? { value: `${Math.round(n(v)!)} °C`, raw: String(n(v)) } : none);
  const pct = (v: unknown) => (n(v) != null ? { value: `${Math.round(n(v)!)} %`, raw: String(n(v)) } : none);
  const mins = (v: unknown) => (n(v) != null ? { value: `${fmtCount(n(v)!)} 分钟`, raw: String(Math.round(n(v)!)) } : none);
  if (group === "health") {
    if (row === "严重警告") {
      const hasSignal = n(p.mediaErrors) != null || n(p.criticalTempTimeMin) != null || (n(p.temperatureC) != null && n(p.criticalTemperatureC) != null);
      if (!hasSignal) return none;
      const bad = (n(p.mediaErrors) ?? 0) > 0 || (n(p.criticalTempTimeMin) ?? 0) > 0
        || (n(p.temperatureC) != null && n(p.criticalTemperatureC) != null && p.temperatureC! >= p.criticalTemperatureC!);
      return { value: bad ? "是" : "否", raw: bad ? "1" : "0" };
    }
    if (row === "可用备用空间") return pct(p.sparePercent);
    if (row === "可用备用空间阈值") return pct(p.spareThresholdPercent);
    if (row === "已用寿命") return pct(p.wearPercent);
    if (row === "介质与数据完整性错误") {
      if (n(p.mediaErrors) != null) return plain(p.mediaErrors);
      if (fin(p.readErrorsUncorrected) || fin(p.writeErrorsUncorrected)) {
        const t = (p.readErrorsUncorrected ?? 0) + (p.writeErrorsUncorrected ?? 0);
        return { value: String(t), raw: String(t) };
      }
      return none;
    }
    if (row === "错误日志条目") return plain(p.errorLogEntries);
    return none;
  }
  if (group === "usage") {
    if (row === "读取数据单位") return plain(p.dataUnitsRead);
    if (row === "写入数据单位") return plain(p.dataUnitsWritten);
    if (row === "主机读取命令") return plain(p.hostReadCommands);
    if (row === "主机写入命令") return plain(p.hostWriteCommands);
    if (row === "控制器忙碌时间") return mins(p.controllerBusyMinutes);
    if (row === "通电次数") return plain(p.powerCycles);
    if (row === "通电时间" && fin(p.powerOnHours)) return { value: `${fmtCount(p.powerOnHours)} h`, raw: String(Math.round(p.powerOnHours!)) };
    if (row === "不安全关机次数") return plain(p.unsafeShutdowns);
    return none;
  }
  if (group === "temp") {
    if (row === "综合温度") return deg(p.temperatureC);
    if (row === "温度传感器 1") return deg(p.sensor1C);
    if (row === "温度传感器 2") return deg(p.sensor2C);
    if (row === "警告温度时间") return mins(p.warningTempTimeMin);
    if (row === "严重温度时间") return mins(p.criticalTempTimeMin);
    if (row === "热管理温度 1 转换次数") return plain(p.thermalMgmtT1Transitions);
    if (row === "热管理温度 2 转换次数") return plain(p.thermalMgmtT2Transitions);
    if (row === "热管理温度 1 总时间") return mins(p.thermalMgmtT1TimeMin);
    if (row === "热管理温度 2 总时间") return mins(p.thermalMgmtT2TimeMin);
    return none;
  }
  return none;
}

/** SMART 三分组表（图 6：健康 / 使用情况 / 温度） */
const smartGroups = computed(() => [
  { key: "health", title: "健康", names: ["严重警告", "可用备用空间", "可用备用空间阈值", "已用寿命", "介质与数据完整性错误", "错误日志条目"] },
  { key: "usage", title: "使用情况", names: ["读取数据单位", "写入数据单位", "主机读取命令", "主机写入命令", "控制器忙碌时间", "通电次数", "通电时间", "不安全关机次数"] },
  { key: "temp", title: "温度", names: ["综合温度", "温度传感器 1", "温度传感器 2", "警告温度时间", "严重温度时间", "热管理温度 1 转换次数", "热管理温度 2 转换次数", "热管理温度 1 总时间", "热管理温度 2 总时间"] },
].map(g => ({ key: g.key, title: g.title, rows: g.names.map(name => ({ name, ...smartCell(g.key, name) })) })));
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
          <span class="pv-frame__value">{{ activeValue != null ? Math.round(activeValue) : MISSING }}<small v-if="activeValue != null">%</small></span>
        </div>
        <template v-if="hasActive">
          <div class="pv-plot">
            <span class="pv-frame__ymax">100%</span>
            <PerfChart :series="activeSeries" :times="hist.times" :max="100" :height="150" :tooltip="activeTip" aria-label="磁盘活动时间曲线" />
          </div>
          <div class="pv-frame__axis">
            <span>{{ spanText }}</span>
            <span class="pv-frame__legend"><span><i :style="{ color: 'var(--argus-io)' }"></i>活动时间</span></span>
          </div>
        </template>
        <template v-else>
          <p class="pv-empty disk-empty">通道未提供单盘活动时间</p>
          <div class="pv-frame__axis">
            <span>{{ spanText }}</span>
          </div>
        </template>
      </div>

      <!-- 磁盘传输速率：有 perf 快照按本盘读 / 写曲线，否则退回整机合计并注明口径 -->
      <div class="pv-frame disk-frame" :style="{ '--tone': 'var(--argus-io)' }">
        <div class="pv-frame__cap">
          <span class="pv-frame__label">磁盘传输速率<small v-if="!phys">全机合计</small></span>
          <span class="pv-frame__value">{{ fmtRate(rateReadNow) }}</span>
        </div>
        <PerfChart
          :series="rateSeries"
          :times="hist.times"
          :height="150"
          :tooltip="rateTip"
          :aria-label="phys ? '磁盘读写速率曲线' : '磁盘读写速率曲线（全机合计）'"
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
              <b :class="{ 'is-muted': healthText === MISSING }">{{ healthText }}</b>
            </div>
            <div class="disk-meter__track"><i :style="{ width: `${healthPct}%` }" /></div>
            <small class="disk-meter__note">{{ phys ? "物理磁盘健康状态（系统存储健康上报）" : "通道未提供物理磁盘健康状态" }}</small>
          </div>
          <div v-for="m in healthMeters" :key="m.key" class="disk-meter">
            <div class="disk-meter__cap">
              <span>{{ m.label }}</span>
              <b :class="{ 'is-muted': m.value === MISSING }">{{ m.value }}</b>
            </div>
            <div class="disk-meter__track"><i :style="{ width: `${m.meter}%` }" /></div>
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
            <div v-for="row in g.rows" :key="row.name" class="disk-smart__row">
              <span>{{ row.name }}</span>
              <span :class="{ 'is-muted': row.value === MISSING }">{{ row.value }}</span>
              <span :class="{ 'is-muted': row.raw === MISSING }">{{ row.raw }}</span>
            </div>
          </div>
        </div>
        <p class="pv-note">S.M.A.R.T. 读数来自 NVMe 健康日志 / ATA SMART 属性（Linux 经 smartctl，Windows 经 SYSTEM 级存储可靠性计数器）；固件或通道未上报的项（如支持的功能）显示「—」。</p>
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
