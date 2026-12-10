/**
 * 进程表列定义（唯一来源）。
 *
 * <p>表头、行内单元格、列选择弹窗三处都读这一份：新增列只改这里，
 * 避免出现「弹窗里能勾、表里没渲染」的不一致。</p>
 *
 * <p>{@code source} 标记数据从哪来：{@code list} = 进程列表批量返回，可直接展示；
 * {@code detail} = 只有进程详情端点（单进程单查）才有，表格里先显示「—」并说明原因；
 * {@code trend} = 前端按采样轮次自行记录，不依赖后端。</p>
 *
 * @author CH
 * @since 4.0.0.58
 */

/** 列分类（与列选择弹窗的分组页签一一对应） */
export type ProcessColumnCategory = "basic" | "cpu" | "memory" | "disk" | "network" | "gpu";

/** 数据来源 */
export type ProcessColumnSource = "list" | "detail" | "trend";

/** 列标识 */
export type ProcessColumnId =
  | "name"
  | "pid"
  | "cpu"
  | "kernelCpu"
  | "memory"
  | "diskRead"
  | "diskWrite"
  | "io"
  | "gpu"
  | "network"
  | "threads"
  | "handles"
  | "user"
  | "start"
  | "state"
  | "path"
  | "command"
  | "cpuTrend";

/** 一列的定义 */
export interface ProcessColumnDef {
  /** 列标识 */
  id: ProcessColumnId;
  /** 显示名 */
  label: string;
  /** 弹窗里的说明 */
  desc: string;
  /** 分类 */
  category: ProcessColumnCategory;
  /** 数据来源 */
  source: ProcessColumnSource;
  /** 宽档列宽（CSS grid 片段） */
  widthWide: string;
  /** 中间档列宽 */
  widthMid: string;
  /** 默认是否显示 */
  defaultOn: boolean;
  /** 是否固定（名称列不可取消勾选） */
  fixed?: boolean;
}

/** 分类页签 */
export const PROCESS_COLUMN_CATEGORIES: Array<{ key: ProcessColumnCategory | "all"; label: string }> = [
  { key: "all", label: "全部" },
  { key: "basic", label: "基本信息" },
  { key: "cpu", label: "CPU" },
  { key: "memory", label: "内存" },
  { key: "disk", label: "磁盘与 I/O" },
  { key: "network", label: "网络" },
  { key: "gpu", label: "GPU" },
];

/**
 * 全部列定义。
 *
 * <p>顺序即弹窗「全部」页签与默认显示顺序。名称列固定在最前。</p>
 */
export const PROCESS_COLUMNS: ProcessColumnDef[] = [
  {
    id: "name",
    label: "名称",
    desc: "进程名与所属应用，点击可按名称排序",
    category: "basic",
    source: "list",
    widthWide: "minmax(120px, 220px)",
    widthMid: "minmax(100px, 1fr)",
    defaultOn: true,
    fixed: true,
  },
  {
    id: "pid",
    label: "PID",
    desc: "进程标识；同一 PID 在进程退出后可能被新进程复用",
    category: "basic",
    source: "list",
    widthWide: "72px",
    widthMid: "56px",
    defaultOn: true,
  },
  {
    id: "cpu",
    label: "CPU",
    desc: "占全部处理器能力的百分比（整机满量程 100%）",
    category: "cpu",
    source: "list",
    widthWide: "78px",
    widthMid: "64px",
    defaultOn: true,
  },
  {
    id: "cpuTrend",
    label: "趋势 · CPU",
    desc: "最近若干次采样的 CPU 占用迷你曲线，数据来自本页会话内的采样记录",
    category: "cpu",
    source: "trend",
    widthWide: "86px",
    widthMid: "72px",
    defaultOn: true,
  },
  {
    id: "kernelCpu",
    label: "内核 CPU",
    desc: "该进程进入内核态的时间占比，需要通道提供内核态与用户态时间拆分",
    category: "cpu",
    source: "detail",
    widthWide: "78px",
    widthMid: "64px",
    defaultOn: false,
  },
  {
    id: "memory",
    label: "内存",
    desc: "常驻内存（工作集）",
    category: "memory",
    source: "list",
    widthWide: "88px",
    widthMid: "76px",
    defaultOn: true,
  },
  {
    id: "diskRead",
    label: "磁盘读取",
    desc: "该进程启动至今的累计读取字节数（来自 GetProcessIoCounters / OSHI bytesRead）",
    category: "disk",
    source: "list",
    widthWide: "92px",
    widthMid: "78px",
    defaultOn: true,
  },
  {
    id: "diskWrite",
    label: "磁盘写入",
    desc: "该进程启动至今的累计写入字节数",
    category: "disk",
    source: "list",
    widthWide: "92px",
    widthMid: "78px",
    defaultOn: true,
  },
  {
    id: "io",
    label: "I/O",
    desc: "读取与写入累计合计；任一项取不到时显示「—」，不拿半份当总量",
    category: "disk",
    source: "list",
    widthWide: "86px",
    widthMid: "72px",
    defaultOn: true,
  },
  {
    id: "gpu",
    label: "GPU",
    desc: "该进程占用的显卡百分比，需要通道提供每进程 GPU 活动计数",
    category: "gpu",
    source: "detail",
    widthWide: "72px",
    widthMid: "60px",
    defaultOn: false,
  },
  {
    id: "network",
    label: "网络",
    desc: "该进程的收发速率，需要通道提供每进程网络累计计数",
    category: "network",
    source: "detail",
    widthWide: "86px",
    widthMid: "72px",
    defaultOn: false,
  },
  {
    id: "threads",
    label: "线程",
    desc: "进程当前线程数量",
    category: "basic",
    source: "list",
    widthWide: "68px",
    widthMid: "58px",
    defaultOn: true,
  },
  {
    id: "handles",
    label: "句柄",
    desc: "进程持有的句柄数量，需要进程详情端点（单进程查询）",
    category: "basic",
    source: "detail",
    widthWide: "72px",
    widthMid: "60px",
    defaultOn: false,
  },
  {
    id: "user",
    label: "用户",
    desc: "进程所属账户",
    category: "basic",
    source: "list",
    widthWide: "minmax(70px, 130px)",
    widthMid: "72px",
    defaultOn: false,
  },
  {
    id: "start",
    label: "启动时间",
    desc: "进程启动时刻",
    category: "basic",
    source: "list",
    widthWide: "minmax(96px, 140px)",
    widthMid: "92px",
    defaultOn: false,
  },
  {
    id: "state",
    label: "状态",
    desc: "进程状态（运行 / 睡眠 / 僵尸等），Windows 通道通常为空",
    category: "basic",
    source: "list",
    widthWide: "72px",
    widthMid: "62px",
    defaultOn: false,
  },
  {
    id: "path",
    label: "可执行路径",
    desc: "进程可执行文件的完整路径",
    category: "basic",
    source: "list",
    widthWide: "minmax(140px, 260px)",
    widthMid: "minmax(120px, 200px)",
    defaultOn: false,
  },
  {
    id: "command",
    label: "命令行",
    desc: "启动该进程的完整命令行",
    category: "basic",
    source: "list",
    widthWide: "minmax(140px, 260px)",
    widthMid: "minmax(120px, 200px)",
    defaultOn: false,
  },
];

/** 列标识 → 定义 */
export const PROCESS_COLUMN_BY_ID: Record<string, ProcessColumnDef> = Object.fromEntries(
  PROCESS_COLUMNS.map(c => [c.id, c]),
);

/** 默认显示的列（按定义顺序） */
export function defaultProcessColumns(): ProcessColumnId[] {
  return PROCESS_COLUMNS.filter(c => c.defaultOn).map(c => c.id);
}

/**
 * 字节数 → 可读容量（B / KB / MB / GB / TB / PB）。
 *
 * @param  v 字节数；null 或负数（采集通道以此表示「取不到」）返回「—」
 * @return   可读容量文本
 */
function fmtBytes(v: number | null): string {
  if (v == null || !Number.isFinite(v) || v < 0) return "—";
  if (v < 1024) return `${Math.round(v)} B`;
  const units = ["KB", "MB", "GB", "TB", "PB"];
  let n = v / 1024;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i += 1;
  }
  return `${Math.round(n * 10) / 10} ${units[i]}`;
}

/**
 * 取某个进程行的列值文本。
 *
 * @param row    进程行
 * @param column 列定义
 * @return 展示文本；数据源未接入时返回「—」
 */
export function processCellText(row: Record<string, any>, column: ProcessColumnDef): string {
  const num = (v: unknown): number | null => {
    const n = Number(v);
    return v == null || v === "" || !Number.isFinite(n) ? null : n;
  };
  switch (column.id) {
    case "name":
      return String(row.name ?? "—");
    case "pid":
      return row.pid == null ? "—" : String(row.pid);
    case "cpu": {
      const n = num(row.cpu);
      return n == null ? "—" : `${Math.round(n * 10) / 10}%`;
    }
    case "memory": {
      const n = num(row.memory);
      if (n == null) return "—";
      return n >= 1024 ? `${Math.round(n / 1024 * 10) / 10} GB` : `${Math.round(n * 10) / 10} MB`;
    }
    case "threads": {
      const n = num(row.threads ?? row.threadCount);
      return n == null ? "—" : String(n);
    }
    case "user":
      return String(row.user || "—");
    case "start":
      return String(row.startTime || "—");
    case "state":
      return String(row.state || "—");
    case "path":
      return String(row.path || "—");
    case "command":
      return String(row.command || "—");
    // 磁盘读取 / 写入 / I/O：列表接口批量给出的是「进程生命周期内的累计字节数」
    // （后端 ioReadBytes / ioWriteBytes），不是速率，故按可读容量展示；取不到显示「—」，
    // 不把「通道未提供」画成 0 B
    case "diskRead":
      return fmtBytes(num(row.ioReadBytes));
    case "diskWrite":
      return fmtBytes(num(row.ioWriteBytes));
    case "io": {
      const read = num(row.ioReadBytes);
      const write = num(row.ioWriteBytes);
      return read == null || write == null ? "—" : fmtBytes(read + write);
    }
    // 每进程 GPU 活动与网络收发需 PDH/ETL 与 ETW 采集，后端本轮未提供，仅保留列位
    case "handles":
    case "kernelCpu":
    case "gpu":
    case "network":
      return "—";
    case "cpuTrend":
      return "";
    default:
      return "—";
  }
}
