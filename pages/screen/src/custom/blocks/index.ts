/**
 * 区块组件映射：类型 → 异步组件（每个区块独立 chunk）。
 *
 * <p>自定义屏本身已是画廊里的懒加载 chunk；区块再按需拆分，首屏只拉取
 * 实际用到的区块实现（echarts / 地图 geojson 等重依赖随之按需加载）。</p>
 *
 * @since 4.0.0.53
 */
import { defineAsyncComponent } from "vue";
import type { Component } from "vue";
import type { BigscreenBlockType } from "../types";

/** 区块类型 → 组件（舞台与编辑器共用） */
export const blockComponents: Record<BigscreenBlockType, Component> = {
  kpi: defineAsyncComponent(() => import("./BlockKpi.vue")),
  chart: defineAsyncComponent(() => import("./BlockChart.vue")),
  table: defineAsyncComponent(() => import("./BlockTable.vue")),
  iframe: defineAsyncComponent(() => import("./BlockIframe.vue")),
  text: defineAsyncComponent(() => import("./BlockText.vue")),
  map: defineAsyncComponent(() => import("./BlockMap.vue")),
  gauge: defineAsyncComponent(() => import("./BlockGauge.vue")),
  rank: defineAsyncComponent(() => import("./BlockRank.vue")),
  "scroll-list": defineAsyncComponent(() => import("./BlockScrollList.vue")),
  image: defineAsyncComponent(() => import("./BlockImage.vue")),
  clock: defineAsyncComponent(() => import("./BlockClock.vue")),
  video: defineAsyncComponent(() => import("./BlockVideo.vue")),
};
