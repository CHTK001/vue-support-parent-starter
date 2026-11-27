/**
 * 请求体编解码（对齐后端 ApiRequestDecodeRegister / Codec SPI 协议）
 *
 * 后端 `plugin.api.decode` 开启后，`ApiRequestDecodeBodyAdvice` 对携带
 * `access-control-origin-key` 头的请求体做解密：
 *  - codecType 含 "aes" → `AesCbcCodec`：aesKey = SHA-256(key)（32 字节，AES-256），
 *    iv = SHA-256(key) 前 16 字节，AES/CBC/PKCS5Padding 解密，线上载荷为 hex 字符串；
 *  - codecType 为 "hex"（或未配置密钥）→ 仅十六进制编码，属兼容路径；
 *  - keylog → k2 一次性会话密钥帧（"k2:" + hex），编排见 core 的 httpCrypto，
 *    本模块负责 aes / sm4 / hex 路径；
 *  - sm4 → SM4/ECB/PKCS7，密钥取 SHA-256(key) 前 16 字节，密文为 hex；
 *  - des 尚不支持，显式抛错。
 *
 * 载荷形态（后端 `extractEncryptedPayload`）：不以 `{` / `[` 开头的原始 body 文本
 * 即视为密文，故前端直接发送 hex 字符串即可，无需 `{"data": "..."}` 包装。
 *
 * 加密实现经 cryptoBridge 走 wasm（cryptoAesEncryptHex 与 Java AES/CBC/PKCS5Padding
 * 逐字节一致）；桥未安装时直接报错。
 */
import { requireWasmCryptoBridge } from "./cryptoBridge";

/** SHA-256 摘要（hex，与 Java MessageDigest SHA-256 一致；经 WASM，非安全上下文可用） */
export function sha256Hex(input: string): string {
  return requireWasmCryptoBridge().sha256Hex(input);
}

/** UTF-8 文本 → 小写 hex（兼容路径用，纯编码无加密） */
function utf8ToHex(text: string): string {
  return bytesToHex(new TextEncoder().encode(text));
}

/** 字节 → 小写 hex（纯编码）。 */
function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (const b of bytes) {
    out += b.toString(16).padStart(2, "0");
  }
  return out;
}

/** hex → UTF-8 文本（兼容路径用；非法 hex 抛错） */
function hexToBytes(hex: string): Uint8Array {
  if (!/^[0-9a-fA-F]*$/.test(hex) || hex.length % 2 !== 0) {
    throw new Error("非法 hex 载荷");
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

/** hex → UTF-8 文本（纯编码）。 */
function hexToUtf8(hex: string): string {
  return new TextDecoder().decode(hexToBytes(hex));
}

/** 编解码配置（与后端 plugin.api.decode.codec-type / codec-request-key 对齐） */
export interface RequestCodecOptions {
  /** 编解码类型：aes 为 AES-256-CBC；sm4 为 SM4-ECB；hex 为编码；keylog 由 core 编排 */
  type: string;
  /** 编解码密钥（后端 codec-request-key） */
  key: string;
}

/**
 * 按后端协议编码请求体，返回线上传输的 hex 字符串。
 *
 * @param plaintext JSON 明文字符串
 * @param options  编解码配置
 * @returns hex 编码的载荷（后端 decodeHex 的输入）
 */
export function encodeRequestBody(plaintext: string, options: RequestCodecOptions): string {
  const type = (options.type ?? "").toLowerCase();
  if (!type || type === "hex") {
    // 未配置密钥时的显式兼容路径：只编码，不号称加密
    return utf8ToHex(plaintext);
  }
  const sm4 = type === "sm4" || type === "sm4-ecb";
  if (!type.includes("aes") && !sm4) {
    throw new Error(`未支持的请求体加密类型: ${options.type}（后端已改为真实加密，前端需先实现对应算法）`);
  }
  if (!options.key) {
    throw new Error(`${sm4 ? "SM4" : "AES"} codec 缺少密钥`);
  }
  const bridge = requireWasmCryptoBridge();
  if (sm4) {
    const key = hexToBytes(bridge.sha256Hex(options.key).slice(0, 32));
    return bytesToHex(bridge.sm4Encrypt(new TextEncoder().encode(plaintext), key));
  }
  return bridge.codecAesEncryptHex(plaintext, options.key);
}

/**
 * 解密后端单独下发的 hex 密文（不是 codec 响应包装）。
 *
 * <p>与 {@link encodeRequestBody} 走同一套线协议：key/IV 都由 {@code SHA-256(key)}
 * 派生，AES/CBC/PKCS7，线上载荷为 hex。用于「敏感值加密下发、客户端本地解密」，
 * 避免明文出现在响应体、网关日志与浏览器网络面板里。</p>
 *
 * @param cipherHex hex 密文
 * @param key       与后端约定的口令（本项目为当前会话令牌）
 * @returns 明文；密文为空、口令为空或解不开时返回空串
 */
export function decryptAesHex(cipherHex: string, key: string): string {
  const hex = String(cipherHex ?? "").trim();
  if (!hex || !key) return "";
  const bridge = requireWasmCryptoBridge();
  try {
    return bridge.codecAesDecryptHex(hex, key);
  } catch {
    return "";
  }
}

/**
 * 解后端 {@code ApiResponseEncodeResponseBodyAdvice} 的响应包装。
 *
 * <p>后端格式：{@code 02{key}200{data}ffff}。其中 AES 分支的 data 是按
 * {@link encodeRequestBody} 同一套 key/IV 派生的 hex 密文；hex 类型则是明文十六进制。
 * AES 解不开时返回 null，不再回退 hex 把密文当明文交给业务。</p>
 *
 * <p>keylog 类型的响应解密需要请求侧留存的一次性私钥，由 core 的 httpCrypto
 * 编排（见 decodeKeylogResponse），本函数不处理 keylog。</p>
 *
 * @param payload 响应体（字符串 / ArrayBuffer / Uint8Array）
 * @param options codec 配置
 * @returns 解析后的 JSON 对象、纯文本；不是 codec 包装时返回 null
 */
export function decodeCodecResponse(
  payload: unknown,
  options: RequestCodecOptions,
): unknown | null {
  let text = "";
  if (typeof payload === "string") {
    text = payload.trim();
  } else if (payload instanceof ArrayBuffer) {
    text = new TextDecoder().decode(new Uint8Array(payload)).trim();
  } else if (payload instanceof Uint8Array) {
    text = new TextDecoder().decode(payload).trim();
  } else {
    return null;
  }

  const matched = /^02(.+?)200([0-9a-fA-F]*)ffff$/.exec(text);
  if (!matched) return null;
  const dataHex = matched[2];
  if (!dataHex) return null;

  let plain = "";
  const type = (options.type ?? "").toLowerCase();
  if (type.includes("aes") || type === "sm4" || type === "sm4-ecb") {
    if (!options.key) return null;
    const bridge = requireWasmCryptoBridge();
    try {
      if (type === "sm4" || type === "sm4-ecb") {
        const key = hexToBytes(bridge.sha256Hex(options.key).slice(0, 32));
        plain = new TextDecoder("utf-8", { fatal: true }).decode(bridge.sm4Decrypt(hexToBytes(dataHex), key));
      } else {
        plain = bridge.codecAesDecryptHex(dataHex, options.key);
      }
    } catch {
      return null;
    }
    // 解密失败不回退 hex，避免把密文当明文
    if (!plain) return null;
  } else if (!type || type === "hex") {
    // 后端在未配置密钥时显式走 hex 兼容路径，前端保持一致
    try {
      plain = hexToUtf8(dataHex);
    } catch {
      return null;
    }
  } else {
    return null;
  }
  if (!plain) return null;
  try {
    return JSON.parse(plain);
  } catch {
    return plain;
  }
}
