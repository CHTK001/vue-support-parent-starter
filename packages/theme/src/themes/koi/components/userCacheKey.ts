/**
 * 用户级 sessionStorage 缓存键
 *
 * <p>壳层装饰数据（壁纸 / 饰品）的用户级接口结果按 userId 隔离缓存，
 * 避免同一浏览器多账号切换时读到上一位用户的快照。userId 取不到时
 * 兜底 "anonymous"（未登录态），此时缓存内容本就是公共 / 空数据。</p>
 *
 * <p>键格式：{@code koi:cache:<name>:<userId>}；TTL 与失效时机由各调用方自定。</p>
 */
import { getUserInfo } from "@repo/utils";

export function userCacheKey(name: string): string {
  const info = getUserInfo<Record<string, unknown>>();
  const uid = info ? (info.userId ?? info.sysUserId) : undefined;
  const id = typeof uid === "string" || typeof uid === "number" ? String(uid) : "anonymous";
  return `koi:cache:${name}:${id}`;
}
