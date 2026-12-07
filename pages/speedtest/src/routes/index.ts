/**
 * @pages/speedtest 的路由出口。
 *
 * <p>网络测速页：展示原生测速能力摘要、已配置目标与默认参数，
 * 一键发起内网/互联网测速并按「逐目标 / 总计」两种模式出报告。
 * 宿主把它作为可见入口挂进监控分组（同 @pages/monitor 的 Agent 探针口径）。</p>
 */
import type { RouteConfigsTable } from '@repo/core';

/** 网络测速路由 */
export const speedTestRoutes: RouteConfigsTable[] = [
  {
    path: '/speedtest',
    name: 'SpeedTest',
    component: () => import('../views/SpeedTestView.vue'),
    meta: {
      title: '网络测速',
      icon: 'DataLine',
      showLink: true,
      keepAlive: true,
      isVisible: '1',
      rank: 16,
    },
  },
];