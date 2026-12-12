/**
 * 生成器页签模式（@pages/generator · SSH 密钥工具）。
 *
 * <p>路由 hash → 页签的映射，与上游 `lib/toolNavigation.ts` 的 `parseToolMode`
 * 同口径（`#generate/#commands/#config/#guides`），区别仅在多语言路径前缀——
 * 本包为宿主内页面，不带语言前缀，query/hash 二选一即可深链接。</p>
 */
export type SshToolMode = 'generate' | 'commands' | 'config' | 'guides'

const TOOL_MODES: SshToolMode[] = ['generate', 'commands', 'config', 'guides']

export function parseSshToolMode(hash: string): SshToolMode | null {
  const raw = (hash || '').replace(/^#\/?/, '')
  return (TOOL_MODES as string[]).includes(raw) ? (raw as SshToolMode) : null
}

export function sshToolHash(mode: SshToolMode): string {
  return `#${mode}`
}
