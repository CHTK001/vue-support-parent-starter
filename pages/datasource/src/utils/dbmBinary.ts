/**
 * BLOB / 二进制单元格的编解码。
 *
 * <p>从 {@code DatabaseManagerView.vue} 抽出的纯函数：base64 与字节数组互转、
 * 十六进制预览、UTF-8 文本预览、图片魔数嗅探与可读字节数。全部只依赖入参，
 * 不抛异常 —— 解码失败返回空值，让网格显示「无法解码」而不是整表报错。</p>
 *
 * @author CH
 * @since 4.0.0
 */
import { formatBytes as formatBytesBase } from "@repo/utils";

/** base64 解码成字节，失败返回空数组（宁可显示「无法解码」也不抛） */
export function base64ToBytes(b64: string): Uint8Array {
  try {
    const raw = atob((b64 || "").replace(/\s+/g, ""));
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  } catch {
    return new Uint8Array(0);
  }
}

/** 字节的十六进制全文（连续大写） */
export function bytesToHex(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += b.toString(16).padStart(2, "0").toUpperCase();
  return s;
}

/** 字节按 UTF-8 解码（不可解码的字节用替换符，不抛） */
export function bytesToText(bytes: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

/** 按 MIME 魔数猜图片类型，不是图片返回空串 */
export function sniffImageMime(bytes: Uint8Array): string {
  if (bytes.length < 4) return "";
  const sig = (a: number, b: number, c: number, d: number) =>
    bytes[0] === a && bytes[1] === b && bytes[2] === c && bytes[3] === d;
  if (sig(0xff, 0xd8, 0xff, 0xe0) || sig(0xff, 0xd8, 0xff, 0xe1)) return "image/jpeg";
  if (sig(0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (sig(0x47, 0x49, 0x46, 0x38)) return "image/gif";
  if (sig(0x42, 0x4d, 0x00, 0x00)) return "image/bmp";
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    return "image/webp";
  }
  return "";
}

/** 人类可读的字节数 */
export function formatBytes(n: number): string {
  return formatBytesBase(n, { digits: { KB: 1, MB: 2 } });
}

/** 字节数组 → base64（分块喂给 btoa，避免超长参数爆栈） */
export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}
