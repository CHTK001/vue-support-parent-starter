/**
 * 底部通用栏（任务栏监控样式）的设置模型与读数定义。
 *
 * <p>样式四选一（对齐参考图：标签 / 曲线 / 胶囊 / 大数字）；读数按指标组勾选，
 * 选择结果与位置（距托盘像素）一并持久化到 localStorage，刷新后恢复。</p>
 *
 * @author CH
 * @since 4.0.0.59
 */

/** 栏样式：标签=纯文字 / 曲线=卡片带迷你曲线 / 胶囊=圆角胶囊 / 大数字=大号数值 */
export type DockStyle = "label" | "curve" | "capsule" | "big";

/** 指标分组（决定颜色与设置分组） */
export type MetricGroup = "cpu" | "mem" | "gpu" | "disk" | "net" | "other";

/** 详情弹层类型（与指标分组对应，可弹出查看详情的组） */
export type DockPopKind = "cpu" | "mem" | "disk" | "net" | "gpu";

/** 设置面板：读数分组与选项 */
export interface SettingsGroupItem {
  key: string;
  label: string;
  checked: boolean;
}
export interface SettingsGroupDef {
  key: MetricGroup;
  label: string;
  color: string;
  items: SettingsGroupItem[];
}

/** 单个读数定义 */
export interface DockReadingDef {
  key: string;
  label: string;
  group: MetricGroup;
}

export interface DockSettings {
  /** 关闭任务栏监控后底部栏不再渲染指标块（保留一个「开启」入口） */
  enabled: boolean;
  style: DockStyle;
  /** 读数开关（key → 是否显示）；网络用 net.all / net:<adapterKey> */
  readings: Record<string, boolean>;
  /**
   * 距托盘（底部条右缘）的像素；null = 默认贴右（紧邻 Dock 开关）。
   * 只在调整位置并完成后写入。
   */
  trayPx: number | null;
}

export const DOCK_STORAGE_KEY = "server:host-metrics-dock:v1";

export const DOCK_STYLES: Array<{ key: DockStyle; label: string }> = [
  { key: "label", label: "标签" },
  { key: "curve", label: "曲线" },
  { key: "capsule", label: "胶囊" },
  { key: "big", label: "大数字" },
];

/** 固定读数（网络网卡项随主机动态生成，见 DockSettings 的 groups） */
export const DOCK_READINGS: DockReadingDef[] = [
  { key: "cpu.usage", label: "利用率", group: "cpu" },
  { key: "cpu.temp", label: "温度", group: "cpu" },
  { key: "cpu.freq", label: "频率", group: "cpu" },
  { key: "cpu.power", label: "功耗", group: "cpu" },
  { key: "mem.usage", label: "占比", group: "mem" },
  { key: "mem.used", label: "用量", group: "mem" },
  { key: "gpu.usage", label: "利用率", group: "gpu" },
  { key: "gpu.temp", label: "温度", group: "gpu" },
  { key: "gpu.vmem", label: "显存", group: "gpu" },
  { key: "gpu.freq", label: "频率", group: "gpu" },
  { key: "gpu.power", label: "功耗", group: "gpu" },
  { key: "gpu.fan", label: "风扇", group: "gpu" },
  { key: "disk.io", label: "读写速度", group: "disk" },
  { key: "disk.active", label: "活动时间", group: "disk" },
  { key: "disk.temp", label: "温度", group: "disk" },
  { key: "other.uptime", label: "正常运行时间", group: "other" },
];

export const DOCK_GROUP_LABEL: Record<MetricGroup, string> = {
  cpu: "CPU",
  mem: "内存",
  gpu: "GPU",
  disk: "磁盘",
  net: "网络",
  other: "其他",
};

/** 分组对应的颜色令牌（全部来自 tokens.css 的 Argus 复刻色板，明暗自适应） */
export const DOCK_GROUP_COLOR: Record<MetricGroup, string> = {
  cpu: "var(--argus-cpu)",
  mem: "var(--argus-mem)",
  gpu: "var(--argus-gpu)",
  disk: "var(--argus-io)",
  net: "var(--argus-net)",
  other: "var(--text-tertiary)",
};

/** 默认设置（与参考图默认勾选一致：CPU 利用率 / 内存占比 / GPU 显存 / 磁盘读写速度；网络未显式选时取主机主网卡） */
export const DOCK_DEFAULTS: DockSettings = {
  enabled: true,
  style: "curve",
  readings: {
    "cpu.usage": true,
    "mem.usage": true,
    "gpu.vmem": true,
    "disk.io": true,
  },
  trayPx: null,
};

const STYLE_SET = new Set<string>(DOCK_STYLES.map(s => s.key));

/** 读取持久化设置：非法/损坏时回落默认（逐字段校验，不整体丢弃） */
export function loadDockSettings(): DockSettings {
  const base: DockSettings = {
    ...DOCK_DEFAULTS,
    readings: { ...DOCK_DEFAULTS.readings },
  };
  if (typeof localStorage === "undefined") return base;
  try {
    const raw = localStorage.getItem(DOCK_STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return base;
    if (typeof parsed.enabled === "boolean") base.enabled = parsed.enabled;
    if (typeof parsed.style === "string" && STYLE_SET.has(parsed.style)) {
      base.style = parsed.style as DockStyle;
    }
    if (typeof parsed.trayPx === "number" && Number.isFinite(parsed.trayPx) && parsed.trayPx >= 0) {
      base.trayPx = Math.round(parsed.trayPx);
    }
    if (parsed.readings && typeof parsed.readings === "object") {
      base.readings = {};
      for (const [k, v] of Object.entries(parsed.readings)) {
        if (typeof v === "boolean") base.readings[k] = v;
      }
      // 兼容旧数据：没存任何读数时回落默认
      if (!Object.keys(base.readings).length) base.readings = { ...DOCK_DEFAULTS.readings };
    }
    return base;
  } catch {
    return base;
  }
}

/** 写回持久化（写失败静默：无痕/禁存储时仍以内存态工作） */
export function saveDockSettings(s: DockSettings): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(DOCK_STORAGE_KEY, JSON.stringify({
      enabled: s.enabled,
      style: s.style,
      readings: s.readings,
      trayPx: s.trayPx,
    }));
  } catch {
    /* 存储不可用：忽略 */
  }
}

/** 当前设置的默认值恢复（保留 enabled） */
export function resetDockSettings(s: DockSettings): void {
  s.style = DOCK_DEFAULTS.style;
  s.readings = { ...DOCK_DEFAULTS.readings };
  s.trayPx = null;
}
