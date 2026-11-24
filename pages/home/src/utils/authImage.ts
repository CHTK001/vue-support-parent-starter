/**
 * 带鉴权的媒体加载器。
 *
 * <p>后端下发的内联媒体地址（{@code /v2/ai/generate/tasks/{id}/media/{i}}）
 * <b>不含令牌</b>，而 {@code <img>} 标签带不了请求头，所以这里用 fetch 附
 * Authorization 头取回字节、转成 objectURL 给 {@code <img>} 用。</p>
 *
 * <p>供应商本来就给的 http/https 地址（非内联路径）原样返回，不走本加载器。
 * objectURL 按地址做模块级缓存（同一张图多处显示只请求一次）；页面卸载时
 * 调 {@link revokeAllAuthImages} 统一释放。</p>
 */
import { getAccessToken } from "@repo/utils";

/** 后端内联媒体地址前缀（与 api 层同源；已含 /v2，不能再拼 baseURL） */
export const INLINE_MEDIA_PREFIX = "/v2/ai/generate/tasks/";

/** 判断一个媒体值是不是后端下发的内联媒体路径（而非供应商给的真实地址） */
export function isInlineMedia(value: string | null | undefined): boolean {
  return !!value && value.startsWith(INLINE_MEDIA_PREFIX);
}

/** 已创建的 objectURL 缓存：内联地址 → blob objectURL */
const objectUrls = new Map<string, string>();

/**
 * 把媒体地址解析成可直接放进 {@code img.src} 的地址。
 *
 * @param src 媒体地址（内联路径或供应商真实地址）
 * @returns objectURL（内联）或原地址（外链）
 */
export async function loadAuthImage(src: string): Promise<string> {
  if (!src) {
    return "";
  }
  if (!isInlineMedia(src)) {
    return src;
  }
  const cached = objectUrls.get(src);
  if (cached) {
    return cached;
  }
  const res = await fetch(src, {
    headers: { Authorization: `Bearer ${getAccessToken()}` },
  });
  if (!res.ok) {
    throw new Error(`媒体加载失败（HTTP ${res.status}）`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  objectUrls.set(src, url);
  return url;
}

/** 释放全部缓存的 objectURL（页面卸载时调用，避免内存泄漏） */
export function revokeAllAuthImages(): void {
  objectUrls.forEach((url) => URL.revokeObjectURL(url));
  objectUrls.clear();
}
