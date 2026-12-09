/** 图表数据聚合与 ECharts 配置生成（全部来自真实接口数据，无 mock）。 */

export interface NamedValue {
  name: string;
  value: number;
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** 去掉 ECharts 内置标题：面板标题由 ChartGrid 统一渲染，避免窄容器下与轴名重叠。 */
export function stripTitle(option: Record<string, unknown>): Record<string, unknown> {
  const rest: Record<string, unknown> = { ...option };
  delete rest.title;
  return rest;
}

export function aggregateByDay<T>(
  rows: T[],
  dateGetter: (row: T) => string | null | undefined,
  valueGetter: (row: T) => number = () => 1,
): { dates: string[]; values: number[]; counts: number[] } {
  const amount = new Map<string, number>();
  const counts = new Map<string, number>();
  for (const row of rows) {
    const raw = dateGetter(row);
    if (!raw) continue;
    const day = String(raw).slice(0, 10);
    amount.set(day, (amount.get(day) ?? 0) + valueGetter(row));
    counts.set(day, (counts.get(day) ?? 0) + 1);
  }
  const dates = [...amount.keys()].sort();
  return {
    dates,
    values: dates.map((day) => round2(amount.get(day) ?? 0)),
    counts: dates.map((day) => counts.get(day) ?? 0),
  };
}

export function groupByName<T>(rows: T[], nameGetter: (row: T) => string, valueGetter: (row: T) => number): NamedValue[] {
  const map = new Map<string, number>();
  for (const row of rows) {
    const key = nameGetter(row) || "未命名";
    map.set(key, (map.get(key) ?? 0) + valueGetter(row));
  }
  return [...map.entries()].map(([name, value]) => ({ name, value: round2(value) })).sort((a, b) => b.value - a.value);
}

/** 简单移动平均预测（窗口 3，向后 7 天），仅基于真实历史序列。 */
export function forecast(values: number[], days = 7, window = 3): number[] {
  if (!values.length) return [];
  const tail = values.slice(-window);
  const base = tail.reduce((sum, value) => sum + value, 0) / tail.length;
  return Array.from({ length: days }, (_, index) => round2(base * (1 + index * 0.01)));
}

/** 只保留前 N 项，其余合并为「其他」，避免小图饼图标签重叠。 */
export function topNWithOther(items: NamedValue[], n = 8): NamedValue[] {
  if (items.length <= n) return items;
  const top = items.slice(0, n);
  const other = round2(items.slice(n).reduce((sum, item) => sum + item.value, 0));
  return other > 0 ? [...top, { name: "其他", value: other }] : top;
}

export function barOption(categories: string[], values: number[], title = "排行", name = "金额"): Record<string, unknown> {
  return {
    title: { text: title, left: "center", textStyle: { fontSize: 14 } },
    tooltip: { trigger: "axis" },
    grid: { left: 48, right: 20, bottom: 40, top: 32 },
    xAxis: { type: "category", data: categories, axisLabel: { rotate: 30, interval: 0, fontSize: 10 } },
    yAxis: { type: "value", name },
    series: [{ name, type: "bar", barMaxWidth: 26, data: values }],
  };
}

export function pieOption(items: NamedValue[], title = "占比"): Record<string, unknown> {
  return {
    title: { text: title, left: "center", textStyle: { fontSize: 14 } },
    tooltip: { trigger: "item", formatter: "{b}<br/>{c} ({d}%)" },
    // 窄面板下长名称会压到饼图上：图例限定宽度并截断，完整名称走 tooltip
    legend: {
      type: "scroll",
      orient: "vertical",
      right: 6,
      top: 34,
      itemWidth: 10,
      itemHeight: 10,
      itemGap: 8,
      textStyle: { fontSize: 10, width: 88, overflow: "truncate" },
    },
    series: [{
      type: "pie",
      radius: ["32%", "60%"],
      center: ["34%", "54%"],
      data: items,
      // 窄容器下外部标签会互相遮挡，默认只留图例，悬停时再显示单项标签
      label: { show: false },
      labelLine: { show: false },
      emphasis: { label: { show: true, fontSize: 12 } },
    }],
  };
}

export function lineOption(dates: string[], values: number[], name = "数值", title = "趋势"): Record<string, unknown> {
  return {
    title: { text: title, left: "center", textStyle: { fontSize: 14 } },
    tooltip: { trigger: "axis" },
    grid: { left: 48, right: 20, bottom: 30, top: 40 },
    xAxis: { type: "category", data: dates, axisLabel: { rotate: 30 } },
    yAxis: { type: "value" },
    series: [{ name, type: "line", smooth: true, showSymbol: false, data: values }],
  };
}

export function barLineOption(categories: string[], bars: number[], line: number[], title = "分类对比"): Record<string, unknown> {
  return {
    title: { text: title, left: "center", textStyle: { fontSize: 14 } },
    tooltip: { trigger: "axis" },
    legend: { data: ["数量", "金额"], top: 28 },
    grid: { left: 48, right: 48, bottom: 34, top: 64 },
    xAxis: { type: "category", data: categories },
    yAxis: [{ type: "value", name: "数量" }, { type: "value", name: "金额" }],
    series: [
      { name: "数量", type: "bar", data: bars },
      { name: "金额", type: "line", yAxisIndex: 1, smooth: true, data: line },
    ],
  };
}

export function radarOption(indicators: Array<{ name: string; max: number }>, values: number[], title = "商品画像"): Record<string, unknown> {
  return {
    title: { text: title, left: "center", textStyle: { fontSize: 14 } },
    tooltip: {},
    radar: { indicator: indicators, radius: "65%" },
    series: [{ type: "radar", data: [{ value: values, name: title, areaStyle: {} }] }],
  };
}

export function forecastOption(dates: string[], actual: number[], predicted: number[], title = "预测"): Record<string, unknown> {
  const labels = [...dates, ...predicted.map((_, index) => `+${index + 1}`)];
  return {
    title: { text: title, left: "center", textStyle: { fontSize: 14 } },
    tooltip: { trigger: "axis" },
    legend: { data: ["实际", "预测"], top: 28 },
    grid: { left: 48, right: 20, bottom: 30, top: 64 },
    xAxis: { type: "category", data: labels, axisLabel: { rotate: 30 } },
    yAxis: { type: "value" },
    series: [
      { name: "实际", type: "line", data: actual, smooth: true },
      { name: "预测", type: "line", data: [...actual.slice(0, -1), ...predicted], smooth: true, lineStyle: { type: "dashed" } },
    ],
  };
}
