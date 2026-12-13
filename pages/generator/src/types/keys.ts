/**
 * SSH 密钥撤销类型（@pages/generator）。
 *
 * <p>照搬上游 Fechin/ssh-key-generator 的 `src/types/keys.ts`，仅包名注释补齐。</p>
 */
export type KeyAlgorithm = 'ed25519' | 'rsa-2048' | 'rsa-4096'

export interface KeyPair {
  publicKey: string
  privateKey: string
  algorithm: KeyAlgorithm
  comment: string
  fingerprint: string
  fingerprintMd5: string
  randomart: string
  createdAt: number
  encrypted: boolean
}

export interface KeyGenerationOptions {
  algorithm: KeyAlgorithm
  comment: string
  passphrase?: string
}

export interface KeyGenerationProgress {
  stage: 'generating' | 'formatting' | 'complete'
  message: string
}
