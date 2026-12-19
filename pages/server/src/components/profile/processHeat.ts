/**
 * 进程表单元格热度阈值（与进程页 ArgusProcesses 完全同源同口径）。
 *
 * <p>阈值 / 颜色由进程页「颜色阈值…」弹窗写入 `localStorage["argus:process-heat"]`；
 * 历史页进程表读取同一份配置，所以两处单元格底色一致。默认值：
 * CPU ≥1% 淡色、≥20% 深色；内存 ≥1GB 着色。</p>
 */
export interface HeatConfig {
  cpuLow: number;
  cpuHigh: number;
  cpuColor: string;
  cpuLowPct: number;
  cpuHighPct: number;
  memGb: number;
  memColor: string;
  memPct: number;
}

export const HEAT_STORAGE = "argus:process-heat";

export const DEFAULT_HEAT: HeatConfig = {
  cpuLow: 1, cpuHigh: 20, cpuColor: "#f0a020", cpuLowPct: 14, cpuHighPct: 30,
  memGb: 1, memColor: "#e6c84a", memPct: 20,
};

/** 从进程页同款存储读取阈值配置；无存储 / 解析失败回退默认值 */
export function loadHeat(): HeatConfig {
  try {
    const raw = localStorage.getItem(HEAT_STORAGE);
    const j = raw ? JSON.parse(raw) : null;
    return j ? { ...DEFAULT_HEAT, ...j } : { ...DEFAULT_HEAT };
  } catch {
    return { ...DEFAULT_HEAT };
  }
}

export function heatMix(color: string, pct: number): string {
  return `color-mix(in srgb, ${color} ${pct}%, transparent)`;
}

/** CPU 单元格底色：≥cpuHigh 高阈值色、≥cpuLow 低阈值色、否则无 */
export function cpuHeatStyle(heat: HeatConfig, cpu: number | null | undefined): Record<string, string> | undefined {
  if (cpu == null) return undefined;
  if (cpu >= heat.cpuHigh) return { background: heatMix(heat.cpuColor, heat.cpuHighPct) };
  if (cpu >= heat.cpuLow) return { background: heatMix(heat.cpuColor, heat.cpuLowPct) };
  return undefined;
}

/** 内存单元格底色：≥memGb(GB) 着色（memMb 单位 MB），否则无 */
export function memHeatStyle(heat: HeatConfig, memMb: number | null | undefined): Record<string, string> | undefined {
  if (memMb == null) return undefined;
  return memMb >= heat.memGb * 1024 ? { background: heatMix(heat.memColor, heat.memPct) } : undefined;
}
