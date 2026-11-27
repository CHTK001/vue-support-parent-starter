/** 调度控制台传输装配；通用响应与超时处理由共享包提供。 */
import { getConfig } from "@repo/config";
import { getRouter } from "@repo/core";
import { clearAllAuthData, getAccessToken } from "@repo/utils";
import { createConsoleHttp } from "@repo/utils/console-http";

export { ConsoleError } from "@repo/utils/console-http";

export const { get, post, put, del } = createConsoleHttp({
  baseUrl: () => getConfig().http?.moduleBaseUrl?.job ?? getConfig().http?.moduleBaseUrl?.collect ?? getConfig().http?.baseUrl ?? "/collect/api",
  accessToken: getAccessToken,
  serviceName: "调度服务",
  onUnauthorized: () => {
    const router = getRouter();
    const loginPath = getConfig().route?.loginPath || "/login";
    clearAllAuthData();
    if (router.currentRoute.value.path !== loginPath) void router.replace(loginPath);
  },
});
