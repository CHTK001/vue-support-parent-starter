/**
 * @pages/datasource 的 F2 页面命令（命令面板「当前页面快捷方式」）。
 *
 * <p>契约：{@code @repo/theme/koi/layouts/components/Header/components/paletteRegistry}
 * 的 {@link PageCommandsConfig}；本文件只声明数据，由应用壳在 main.ts 经
 * {@code definePageCommandsContribution([...])} 注册，按 matchPaths 匹配当前路由展示。
 * path 一律为本包真实路由路径，禁止臆造死链。</p>
 *
 * <p>「数据中心」分组三页进侧边栏；各类数据源管理页（Kafka / Redis / Nginx 等）
 * 是 {@code createDatasourceManageRoutes} 产出的隐藏路由，从数据源中心
 * 「打开管理」进入 —— 正适合作为 F2 的直达快捷方式。</p>
 */
import type { PageCommandsConfig } from "@repo/theme/koi/layouts/components/Header/components/paletteRegistry";

/** 数据中心的页面命令 */
export const datasourceCommands: PageCommandsConfig = {
  key: "datasource",
  groupLabel: "数据中心",
  groupLabelKey: "pageCommands.datasource.groupLabel",
  icon: "Coin",
  matchPaths: [
    "/datasource",
    "/sync-tasks",
    "/sync-task-logs",
    "/kafka",
    "/db-manager",
    "/redis-manage",
    "/influxdb",
    "/neo4j",
    "/nacos",
    "/zookeeper",
    "/etcd",
    "/nginx",
    "/prometheus",
    "/mongodb",
    "/skywalking",
    "/elasticsearch",
  ],
  commands: [
    { id: "datasource", title: "数据源中心", titleKey: "pageCommands.datasource.datasource", path: "/datasource", icon: "DataLine" },
    { id: "sync-tasks", title: "数据同步", titleKey: "pageCommands.datasource.sync-tasks", path: "/sync-tasks", icon: "Refresh" },
    { id: "sync-task-logs", title: "同步日志", titleKey: "pageCommands.datasource.sync-task-logs", path: "/sync-task-logs", icon: "Tickets" },
    { id: "kafka", title: "Kafka 管理", titleKey: "pageCommands.datasource.kafka", path: "/kafka", icon: "Coin" },
    { id: "db-manager", title: "数据库管理", titleKey: "pageCommands.datasource.db-manager", path: "/db-manager", icon: "Coin" },
    { id: "redis-manage", title: "Redis 管理", titleKey: "pageCommands.datasource.redis-manage", path: "/redis-manage", icon: "Coin" },
    { id: "influxdb", title: "InfluxDB 管理", titleKey: "pageCommands.datasource.influxdb", path: "/influxdb", icon: "DataAnalysis" },
    { id: "neo4j", title: "Neo4j 管理", titleKey: "pageCommands.datasource.neo4j", path: "/neo4j", icon: "Share" },
    { id: "nacos", title: "Nacos 管理", titleKey: "pageCommands.datasource.nacos", path: "/nacos", icon: "Setting" },
    { id: "zookeeper", title: "ZooKeeper 管理", titleKey: "pageCommands.datasource.zookeeper", path: "/zookeeper", icon: "Share" },
    { id: "etcd", title: "etcd 管理", titleKey: "pageCommands.datasource.etcd", path: "/etcd", icon: "Coin" },
    { id: "nginx", title: "Nginx 管理", titleKey: "pageCommands.datasource.nginx", path: "/nginx", icon: "Connection" },
    { id: "prometheus", title: "Prometheus 管理", titleKey: "pageCommands.datasource.prometheus", path: "/prometheus", icon: "DataLine" },
    { id: "mongodb", title: "MongoDB 管理", titleKey: "pageCommands.datasource.mongodb", path: "/mongodb", icon: "Coin" },
    { id: "skywalking", title: "SkyWalking 管理", titleKey: "pageCommands.datasource.skywalking", path: "/skywalking", icon: "DataLine" },
    { id: "elasticsearch", title: "Elasticsearch 管理", titleKey: "pageCommands.datasource.elasticsearch", path: "/elasticsearch", icon: "Coin" },
  ],
};

export default datasourceCommands;
