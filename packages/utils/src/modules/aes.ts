/**
 * AES 加解密工具（迁移自 koi/utils/aes.ts）
 *
 * <p>加解密只经 cryptoBridge 调用 wasm 的 AES/ECB/PKCS7 实现；
 * 桥未安装时直接报错。接口签名与历史存储格式保持兼容。</p>
 */
import { requireWasmCryptoBridge } from "./cryptoBridge";

/** 默认 AES 密钥 */
export const secretKey = {
  AES_PWD_SECRET_KEY: "KOIADMINyuxintao",
};

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/** AES/ECB/Pkcs7 加密（返回 base64） */
export function encrypt(data: any, key: any) {
  const keyStr = String(key);
  const plainStr = String(data ?? "");
  const cipher = requireWasmCryptoBridge().aesEcbEncrypt(
    new TextEncoder().encode(plainStr),
    new TextEncoder().encode(keyStr),
  );
  return bytesToBase64(cipher);
}

/** AES/ECB/Pkcs7 解密（输入 base64；解不开时返回空串） */
export function decrypt(data: any, key: any) {
  const keyStr = String(key);
  const cipherStr = String(data ?? "");
  const bridge = requireWasmCryptoBridge();
  if (!cipherStr) return "";
  try {
    const plain = bridge.aesEcbDecrypt(
      base64ToBytes(cipherStr),
      new TextEncoder().encode(keyStr),
    );
    return new TextDecoder().decode(plain);
  } catch {
    return "";
  }
}
