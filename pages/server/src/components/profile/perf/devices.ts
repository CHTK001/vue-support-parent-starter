/**
 * 性能页左栏设备清单派生（CPU / 内存 / 磁盘 / 网卡 / GPU / 电池）。
 *
 * <p>每台设备一行：标题 + 副读数 + 76×40 缩略曲线（对齐 Argus `performance_rail_view.rs`
 * 的 `device_sub` / `device_lines`）。后端分区给不出的读数一律「—」。</p>
 */
import type { PerfDevice } from "./types";
import type {
  PerfBatteryRow,
  PerfDiskRow,
  PerfGpuRow,
  PerfHist,
  PerfInfo,
  PerfNicRow,
} from "./usePerfFeed";
import {
  MISSING,
  batteryStateText,
  fmtGhz,
  fmtMb,
  fmtRate,
  fin,
  volumeOf,
} from "./format";

/** 设备强调色（取 Argus 令牌） */
export const DEVICE_COLOR = {
  cpu: "var(--argus-cpu)",
  mem: "var(--argus-mem)",
  disk: "var(--argus-io)",
  net: "var(--argus-net)",
  gpu: "var(--argus-gpu)",
  battery: "var(--argus-net)",
} as const;

/** 设备清单入参 */
export interface DeviceSource {
  info: PerfInfo;
  disks: PerfDiskRow[];
  nics: PerfNicRow[];
  gpus: PerfGpuRow[];
  batteries: PerfBatteryRow[];
  hist: PerfHist;
}

/** 过滤掉协议过滤层伪网卡（WFP / QoS / 筛选器），保留系统真实可见的适配器 */
export function listedNics(nics: PerfNicRow[]): PerfNicRow[] {
  const kept = (nics ?? []).filter(n => {
    const text = `${n.displayName ?? ""} ${n.name ?? ""}`;
    if (/WFP|QoS Packet|Filter Driver|Native WiFi|LightWeight Filter/i.test(text)) return false;
    return true;
  });
  // 在线在前，其次有 IP，再按名称
  return [...kept].sort((a, b) => {
    const up = Number(String(b.status ?? "").toUpperCase() === "UP") - Number(String(a.status ?? "").toUpperCase() === "UP");
    if (up) return up;
    const ip = Number(!!b.ipv4) - Number(!!a.ipv4);
    if (ip) return ip;
    return String(a.displayName ?? a.name ?? "").localeCompare(String(b.displayName ?? b.name ?? ""));
  });
}

/** 主网卡下标：优先与主机当前 IP 相同，其次第一块 UP 的网卡；没有返回 -1 */
export function primaryNicIndex(nics: PerfNicRow[], hostIp?: string | null): number {
  const ip = String(hostIp ?? "").trim();
  if (ip) {
    const hit = nics.findIndex(n => String(n.ipv4 ?? "").trim() === ip);
    if (hit >= 0) return hit;
  }
  return nics.findIndex(n => String(n.status ?? "").toUpperCase() === "UP");
}

/** 网卡友好名（「以太网 / WLAN / 蓝牙网络 / iNode VPN / Wi-Fi Direct」），重名时追加序号 */
export function nicTitles(nics: PerfNicRow[]): string[] {
  const base = nics.map(n => {
    const name = String(n.displayName || n.name || "");
    if (/wi-fi direct/i.test(name)) return /#\s*2/.test(name) ? "Wi-Fi Direct #2" : "Wi-Fi Direct";
    if (/wireless|wlan|wi-fi|802\.11/i.test(name)) return "WLAN";
    if (/bluetooth/i.test(name)) return "蓝牙网络";
    const vpn = name.match(/^(.+?)\s+VPN/i);
    if (vpn) return `${vpn[1].trim()} VPN`;
    if (/gbe|ethernet|以太网/i.test(name)) return "以太网";
    return name || MISSING;
  });
  const seen = new Map<string, number>();
  return base.map(title => {
    const count = (seen.get(title) ?? 0) + 1;
    seen.set(title, count);
    return count > 1 ? `${title} ${count}` : title;
  });
}

/** 由后端返回的磁盘分区拼出的有效磁盘清单（为空但台账有总量时用总量兜底一行） */
export function listedDisks(disks: PerfDiskRow[], info: PerfInfo): PerfDiskRow[] {
  if (disks && disks.length) return disks;
  if (fin(info.diskTotalGb) && info.diskTotalGb > 0) {
    const used = fin(info.diskUsedGb) ? info.diskUsedGb : null;
    return [{
      name: "本地磁盘",
      mount: "",
      fsType: "",
      totalGb: info.diskTotalGb,
      usedGb: used ?? undefined,
      availGb: used != null ? Math.max(0, info.diskTotalGb - used) : undefined,
      usage: used != null ? (used / info.diskTotalGb) * 100 : undefined,
    }];
  }
  return [];
}

/** 生成左栏设备清单 */
export function buildDevices(src: DeviceSource): PerfDevice[] {
  const { info, gpus, batteries, hist } = src;
  const devices: PerfDevice[] = [];

  // CPU
  const cpuPct = fin(info.cpuPercent) ? `${Math.round(Math.max(0, Math.min(100, info.cpuPercent)))}%` : MISSING;
  const cpuFreq = fin(info.cpuFreqMhz) && info.cpuFreqMhz > 0 ? fmtGhz(info.cpuFreqMhz) : "";
  devices.push({
    key: "cpu",
    kind: "cpu",
    index: 0,
    title: "CPU",
    sub: [cpuPct, cpuFreq].filter(Boolean).join("  "),
    color: DEVICE_COLOR.cpu,
    preview: hist.cpu.map(s => s.v),
    previewMax: 100,
  });

  // 内存
  const totalMb = fin(info.memoryTotalMb) ? info.memoryTotalMb : null;
  const usedMb = fin(info.memoryUsedMb) ? info.memoryUsedMb : null;
  const memPct = fin(info.memoryUsage)
    ? Math.round(Math.max(0, Math.min(100, info.memoryUsage)))
    : (totalMb && usedMb != null ? Math.round((usedMb / totalMb) * 100) : null);
  // 口径对齐 Argus「28.0 / 31.9 GB (88%)」：单位只写在总量上，避免 140px 行宽被省略号截断
  const memSub = totalMb && usedMb != null
    ? `${(usedMb / 1024).toFixed(1)} / ${(totalMb / 1024).toFixed(1)} GB${memPct != null ? ` (${memPct}%)` : ""}`
    : (memPct != null ? `${memPct}%` : MISSING);
  devices.push({
    key: "mem",
    kind: "mem",
    index: 0,
    title: "内存",
    sub: memSub,
    color: DEVICE_COLOR.mem,
    preview: hist.mem.map(s => s.v),
    previewMax: totalMb,
  });

  // 磁盘（每个分区一行，对齐 Argus「磁盘 N (卷)」）
  const disks = listedDisks(src.disks, info);
  disks.forEach((d, i) => {
    const vol = volumeOf(d.mount);
    const usagePct = fin(d.usage) ? `${Math.round(Math.max(0, Math.min(100, d.usage)))}%` : MISSING;
    // 缩略行宽有限（约 140px），容量用整数 GB："78%  101/130 GB"，对齐 Argus「SSD (NVMe) 19% 37 °C」的紧凑口径
    const capText = fin(d.totalGb) && fin(d.usedGb) ? `${Math.round(d.usedGb)}/${Math.round(d.totalGb)} GB` : "";
    devices.push({
      key: `disk:${i}`,
      kind: "disk",
      index: i,
      title: `磁盘 ${i}${vol ? ` (${vol})` : ""}`,
      sub: [usagePct, capText].filter(Boolean).join("  "),
      color: DEVICE_COLOR.disk,
      preview: fin(d.usage) ? [d.usage] : [],
      previewMax: 100,
    });
  });

  // 网卡
  const nics = listedNics(src.nics);
  const titles = nicTitles(nics);
  const primary = primaryNicIndex(nics, info.privateIp);
  nics.forEach((n, i) => {
    const up = String(n.status ?? "").toUpperCase() === "UP";
    let sub: string;
    if (i === primary) {
      sub = `收 ${fmtRate(info.networkRxKb)} 发 ${fmtRate(info.networkTxKb)}`;
    } else if (up) {
      sub = "收 — 发 —";
    } else {
      sub = "已断开";
    }
    devices.push({
      key: `net:${i}`,
      kind: "net",
      index: i,
      title: titles[i],
      sub,
      color: DEVICE_COLOR.net,
      preview: i === primary ? hist.netRx.map(s => s.v) : [],
      preview2: i === primary ? hist.netTx.map(s => s.v) : null,
    });
  });

  // GPU
  const gpuModel = String(info.gpu ?? "").trim();
  const gpuList: PerfGpuRow[] = gpus.length
    ? gpus
    : (gpuModel ? [{ name: gpuModel, usage: fin(info.gpuPercent) ? info.gpuPercent : null, temperatureC: fin(info.gpuTempC) ? info.gpuTempC : null, powerW: fin(info.gpuPowerW) ? info.gpuPowerW : null }] : []);
  gpuList.forEach((g, i) => {
    const pct = fin(g.usage) ? `${Math.round(Math.max(0, Math.min(100, g.usage)))}%` : MISSING;
    const temp = fin(g.temperatureC) ? `${Math.round(g.temperatureC)} °C` : "";
    devices.push({
      key: `gpu:${i}`,
      kind: "gpu",
      index: i,
      title: `GPU ${i}`,
      sub: [pct, temp].filter(Boolean).join("  "),
      color: DEVICE_COLOR.gpu,
      preview: i === 0 ? hist.gpu.map(s => s.v) : [],
      previewMax: 100,
    });
  });

  // 电池
  batteries.forEach((b, i) => {
    const pct = fin(b.percentage) ? `${Math.round(Math.max(0, Math.min(100, b.percentage)))}%` : MISSING;
    const state = batteryStateText(b.state);
    devices.push({
      key: `battery:${i}`,
      kind: "battery",
      index: i,
      title: i === 0 ? "电池" : `电池 ${i}`,
      sub: `${pct}  ${state}`,
      color: DEVICE_COLOR.battery,
      preview: i === 0 ? hist.battery.map(s => s.v) : [],
      previewMax: 100,
    });
  });

  return devices;
}
