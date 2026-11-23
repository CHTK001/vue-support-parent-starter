/**
 * axios 实例
 *
 * update-provider 后端（WebServerMain）返回原始 JSON：
 *   - 页面通过 /api 前缀访问，由 vite proxy 转发到 8765
 *   - 不拆包 code/data；错误时后端返回非 2xx + {error: "..."}
 */
import axios from "axios";

/** 后端 API 前缀 */
const baseURL = "/api";

export const http = axios.create({
  baseURL,
  // 联网检查/下载可能很慢（单软件发现实测可超过 80s），不设短超时
  timeout: 600_000,
});

// 响应不拆包：backend 直接返回数据对象/数组；非 2xx 统一转成带后端 error 信息的 Error
http.interceptors.response.use(
  (response) => response.data,
  (error: unknown) => {
    const err = error as {
      response?: { data?: unknown; status?: number };
      message?: string;
    };
    const data = err?.response?.data;
    let message: string;
    if (data && typeof data === "object" && "error" in data) {
      message = String((data as { error: unknown }).error);
    } else if (typeof data === "string" && data) {
      message = (err?.response?.status ?? "") + " " + data.slice(0, 200);
    } else {
      message = err?.message || "请求失败";
    }
    return Promise.reject(new Error(message));
  },
);

export type { AxiosResponse } from "axios";

/** 把未知异常转成可展示信息 */
export function errMsg(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  try {
    return JSON.stringify(e);
  } catch {
    return String(e);
  }
}
