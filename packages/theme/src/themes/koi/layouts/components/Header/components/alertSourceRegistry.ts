/**
 * 顶栏告警数据源注册表（koi Header）
 *
 * <p>ReAlerts 组件封装了顶栏告警角标的全部 UI 与运行机制（挂载、轮询、
 * 角标/色调、tooltip 明细、点击跳转）；业务应用接入只需要「注册一个数据源」，
 * 不需要写任何组件、Teleport 或轮询代码。</p>
 *
 * <p>数据源契约：{@link HeaderAlertSource.load} 拉取一批告警并归一化为
 * {@link HeaderAlertSnapshot}（未处理数 + 最高级别色调 + 明细行）。
 * 未注册时 ReAlerts 回落内置 APM 告警源（getApmAlerts），存量应用行为不变。</p>
 *
 * @author CH
 * @since 4.0.0
 */

/** 顶栏告警明细行（tooltip 内展示，组件内截取前 5 条） */
export interface HeaderAlertItem {
  /** 稳定 key（列表渲染用） */
  id: string | number;
  /** 一行摘要（如「主机名 · 指标名」） */
  message: string;
  /** 触发时间（毫秒时间戳；无法解析时给 0，组件按 HH:mm 展示） */
  time: number;
  /** 级别：critical=红 / warning=橙 / info=中性 */
  severity: "critical" | "warning" | "info";
}

/** 一次拉取的归一化快照 */
export interface HeaderAlertSnapshot {
  /** 未处理告警数（角标数字，0 时隐藏角标） */
  count: number;
  /** 角标色调：任一 critical 行 → critical；否则任一 warning → warning；否则 idle */
  tone: "critical" | "warning" | "idle";
  /** 明细行（按时间倒序，组件内截前 5 条展示） */
  items: HeaderAlertItem[];
}

/** 顶栏告警数据源：应用侧只实现「取数 + 字段归一化」 */
export interface HeaderAlertSource {
  /**
   * 可选：点击顶栏铃铛要去的路由（如 monitor 的 {@code /alarms}）。
   *
   * <p>业务最清楚自己的告警页在哪，注册时一并声明即可让角标可点；
   * app.yaml 的 {@code other.toolbar.items[].options.to} 优先级更高，可覆盖它。
   * 两者都没有时角标只做展示，不劫持点击。</p>
   */
  readonly to?: string;
  /**
   * 拉取告警并归一化。
   *
   * @param limit 建议拉取条数（来自 app.yaml `other.toolbar.items[].options.limit`，默认 50）
   * @returns 归一化快照
   */
  load(limit: number): Promise<HeaderAlertSnapshot> | HeaderAlertSnapshot;
}

let currentSource: HeaderAlertSource | null = null;

/**
 * 注册当前应用的顶栏告警数据源（应用入口 main.ts 调用一次即可）。
 *
 * <p>注册后 alerts 条目无需 app.yaml `other.toolbar.items` 声明即会出现在
 * 顶栏（见 headerItems.ts 的 autoEnabledExtraItems）；未注册的应用不受影响。</p>
 */
export function registerHeaderAlertSource(source: HeaderAlertSource): void {
  currentSource = source;
}

/** 是否已注册自定义数据源 */
export function hasHeaderAlertSource(): boolean {
  return currentSource != null;
}

/** @internal 仅供 ReAlerts 取数使用 */
export function readHeaderAlertSource(): HeaderAlertSource | null {
  return currentSource;
}
