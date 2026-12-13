/**
 * Ed25519 SSH 密钥生成（@pages/generator）。
 *
 * <p>上游使用 `@noble/ed25519` 的随机种子生成；本包改走浏览器 WebCrypto 的
 * `Ed25519` 密钥对生成（公钥 raw 导出 32 字节，私钥 PKCS#8 末 32 字节为随机种子），
 * 再按上游完全一致的 OpenSSH 编码路径（seed‖pub 的 64 字节私钥块）产出。
 * 由 `ssh-keygen -y -f`/`ssh-keygen -l -f` 验收探针证明与 OpenSSH 互通。</p>
 */
import {
  formatEd25519PublicKey,
  formatEd25519PrivateKey,
  extractPublicKeyBlob,
} from './openssh'
import {
  calculateFingerprint,
  calculateFingerprintMd5,
  generateRandomart,
} from './fingerprint'
import type { KeyPair, KeyGenerationOptions } from '../../types/keys'

/**
 * 从 WebCrypto `Ed25519` 私钥对导出 OpenSSH 所需的 32 字节种子与 32 字节公钥。
 * PKCS#8 编码为 16 字节头部 + 32 字节种子（RFC 8410）；公钥走 raw 导出。
 */
export async function generateEd25519KeyPair(
  options: KeyGenerationOptions,
): Promise<KeyPair> {
  const { comment, passphrase } = options

  const keyPair = await globalThis.crypto.subtle.generateKey(
    { name: 'Ed25519' },
    true,
    ['sign', 'verify'],
  )
  const [pkcs8, rawPublic] = await Promise.all([
    globalThis.crypto.subtle.exportKey('pkcs8', keyPair.privateKey),
    globalThis.crypto.subtle.exportKey('raw', keyPair.publicKey),
  ])

  const pkcs8Bytes = new Uint8Array(pkcs8)
  if (pkcs8Bytes.length < 32) {
    throw new Error('Unexpected Ed25519 PKCS#8 encoding')
  }
  const privateKeySeed = pkcs8Bytes.slice(pkcs8Bytes.length - 32)
  const publicKey = new Uint8Array(rawPublic)
  if (publicKey.length !== 32) {
    throw new Error('Unexpected Ed25519 public key length')
  }

  const privateKeyFull = new Uint8Array(64)
  privateKeyFull.set(privateKeySeed, 0)
  privateKeyFull.set(publicKey, 32)

  const publicKeyString = formatEd25519PublicKey(publicKey, comment)
  const privateKeyString = await formatEd25519PrivateKey(
    publicKey,
    privateKeyFull,
    comment,
    passphrase,
  )

  const publicKeyBlob = extractPublicKeyBlob(publicKeyString)
  const fingerprint = calculateFingerprint(publicKeyBlob)
  const fingerprintMd5 = calculateFingerprintMd5(publicKeyBlob)
  const randomart = generateRandomart(publicKeyBlob, 'ED25519 256')

  return {
    publicKey: publicKeyString,
    privateKey: privateKeyString,
    algorithm: 'ed25519',
    comment,
    fingerprint,
    fingerprintMd5,
    randomart,
    createdAt: Date.now(),
    encrypted: Boolean(passphrase),
  }
}
