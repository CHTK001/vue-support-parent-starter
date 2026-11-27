/**
 * wasm 加密桥（crypto bridge）
 *
 * <p>职责：把 wasm（CryptoModule）的加密实现注入到 {@code @repo/utils} 内部，
 * 使 codec.ts / aes.ts / queryCrypto.ts 等纯工具模块不再依赖第三方 JavaScript 加密实现，
 * 满足「前端所有加解密全部归 wasm」的口径。</p>
 *
 * <p>为何需要桥：{@code @repo/utils} 是最底层工具包，不能反向依赖 core 的
 * wasm 加载链路；core 在 createApp 第①步拿到 CryptoModule 实例后立即调用
 * {@link setWasmCryptoBridge} 安装桥，后续所有加解密经桥走 wasm。</p>
 *
 * <p>桥未安装时立即报错，禁止切换到 JavaScript 加密实现。
 * createApp 必须在任何加密存储或请求使用之前安装桥。</p>
 */

/** wasm 侧加密能力（与 core 的 CryptoModule 对应方法的子集） */
export interface WasmCryptoBridge {
  /** SHA-256 摘要（hex） */
  sha256Hex(input: string): string;
  /** codec AES-256-CBC 加密（key/iv=SHA-256(keyStr)，返回 hex，对齐后端 AesCbcCodec） */
  codecAesEncryptHex(plaintext: string, keyStr: string): string;
  /** codec AES-256-CBC 解密（hex 密文 → UTF-8 明文） */
  codecAesDecryptHex(cipherHex: string, keyStr: string): string;
  /** AES/ECB/PKCS7 加密 */
  aesEcbEncrypt(data: Uint8Array, key: Uint8Array): Uint8Array;
  /** AES/ECB/PKCS7 解密 */
  aesEcbDecrypt(data: Uint8Array, key: Uint8Array): Uint8Array;
  /** SM4/ECB/PKCS7 加密 */
  sm4Encrypt(data: Uint8Array, key: Uint8Array): Uint8Array;
  /** SM4/ECB/PKCS7 解密 */
  sm4Decrypt(data: Uint8Array, key: Uint8Array): Uint8Array;
}

let bridge: WasmCryptoBridge | null = null;

/** 安装 wasm 加密桥（createApp 装配链路中调用一次；重复安装以最后一次为准） */
export function setWasmCryptoBridge(impl: WasmCryptoBridge): void {
  bridge = impl;
}

/** 读取当前桥（未安装时为 null） */
export function getWasmCryptoBridge(): WasmCryptoBridge | null {
  return bridge;
}

/** 获取必需的 wasm 加密桥；未安装时终止当前操作。 */
export function requireWasmCryptoBridge(): WasmCryptoBridge {
  if (!bridge) {
    throw new Error("WASM 加密桥未安装，请先完成加密模块初始化");
  }
  return bridge;
}
