/**
 * ~/.ssh/config 主机配置类型（@pages/generator）。
 *
 * <p>照搬上游 Fechin/ssh-key-generator 的 `src/types/ssh-config.ts`（仅 SS HHost 接口）。</p>
 */
export interface SSHHost {
  id: string
  name: string
  hostname: string
  user?: string
  port?: number
  identityFile?: string
  forwardAgent?: boolean
  proxyJump?: string
  extraOptions?: Record<string, string>
}
