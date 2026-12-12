/**
 * SSH 密钥核心生成入口（@pages/generator）。
 *
 * <p>上游 `crypto/generators/index.ts` 的路由表；实现按算法分发到 WebCrypto，
 * passphrase 路径由 openssh.ts 的 bcrypt-pbkdf + aes256-ctr 编码承担。</p>
 */
import { generateEd25519KeyPair } from './ed25519'
import { generateRsaKeyPair } from './rsa'
import type { KeyPair, KeyGenerationOptions } from '../../types/keys'

export async function generateKeyPair(
  options: KeyGenerationOptions,
): Promise<KeyPair> {
  switch (options.algorithm) {
    case 'ed25519':
      return generateEd25519KeyPair(options)
    case 'rsa-2048':
    case 'rsa-4096':
      return generateRsaKeyPair(options)
    default:
      throw new Error(`Unsupported algorithm: ${options.algorithm}`)
  }
}

export { generateEd25519KeyPair } from './ed25519'
export { generateRsaKeyPair } from './rsa'
