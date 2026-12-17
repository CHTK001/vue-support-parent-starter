/**
 * 链路追踪页路由（@pages/trace）。
 *
 * 单页承载「链路列表 + Span 详情 + 链路日志」，数据源为宿主后端的 `/v2/logger/**` 真实端点。
 */
import type { RouteConfigsTable } from "@repo/core";

export const traceRoutes: RouteConfigsTable[] = [
    {
        path: "/trace",
        name: "Trace",
        redirect: "/trace/chain",
        meta: {
            title: "链路追踪",
            icon: "Connection",
            showLink: true,
        },
        children: [
            {
                path: "/trace/chain",
                name: "TraceChain",
                component: () => import("../views/TraceView.vue"),
                meta: {
                    title: "链路追踪",
                    icon: "Connection",
                    showLink: true,
                    keepAlive: true,
                },
            },
        ],
    },
];
