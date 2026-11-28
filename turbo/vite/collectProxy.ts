import type { ProxyOptions } from "vite";

/** 采集、调度与数据连接三路代理，供各宿主使用同一契约。 */
export function createCollectProxy(options: {
  apiTarget?: string;
  schedulerTarget?: string;
  hubTarget?: string;
  apiStripPrefix?: boolean;
  hubKeepsPrefix?: boolean;
} = {}): Record<string, ProxyOptions> {
  const apiTarget = options.apiTarget ?? process.env.COLLECT_API_TARGET ?? "http://172.16.9.194:8082";
  const schedulerTarget = options.schedulerTarget ?? process.env.COLLECT_SCHEDULER_TARGET ?? apiTarget;
  const hubTarget = options.hubTarget ?? process.env.COLLECT_HUB_TARGET ?? apiTarget;
  const apiStripPrefix = options.apiStripPrefix ?? (process.env.COLLECT_API_STRIP_PREFIX
    ? process.env.COLLECT_API_STRIP_PREFIX === "1" : !apiTarget.includes(":18190"));
  const hubKeepsPrefix = options.hubKeepsPrefix ?? (process.env.COLLECT_HUB_KEEP_PREFIX === "1" || hubTarget.includes(":18190"));
  const stripPrefix = (path: string) => path.replace(/^\/collect\/api/, "");
  const proxyTo = (target: string, strip = false): ProxyOptions => ({
    target,
    changeOrigin: true,
    timeout: 300_000,
    proxyTimeout: 300_000,
    ...(strip ? { rewrite: stripPrefix } : {}),
    configure(proxy) {
      proxy.on("proxyReq", request => {
        request.removeHeader("origin");
        request.removeHeader("referer");
      });
    },
  });
  return {
    "/collect/api/v2/scheduler": proxyTo(schedulerTarget, !schedulerTarget.includes(":18190") && !schedulerTarget.includes(":18191")),
    // 应用主库的结构与写入同属采集节点，必须先于通用 /ms 匹配。
    ...Object.fromEntries(["ddl", "tables", "table-infos", "table-exists", "columns", "mapping/resolve"]
      .map(path => [`/collect/api/ms/datasource/${path}`, proxyTo(apiTarget, apiStripPrefix)])),
    "/collect/api/ms": proxyTo(hubTarget, !hubKeepsPrefix),
    "/collect/api": proxyTo(apiTarget, apiStripPrefix),
  };
}
