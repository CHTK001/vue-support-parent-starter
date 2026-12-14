/**
 * ~/.ssh/config 主机列表 store（@pages/generator）。
 *
 * <p>移植自上游 `src/store/sshConfigStore.ts`（zustand → Vue ref + localStorage）；
 * 生成的 config 文本逐行与上游 `generateConfig()` 一致。</p>
 */
import { computed, ref } from 'vue'
import type { SSHHost } from '../types/sshConfig'

const STORAGE_KEY = 'ssh-key-generator-ssh-config'

function getStoredHosts(): SSHHost[] {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored) return JSON.parse(stored) as SSHHost[]
  } catch {
    // Ignore localStorage errors
  }
  return []
}

function persistHosts(hosts: SSHHost[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(hosts))
  } catch {
    // Ignore localStorage errors
  }
}

export const sshHosts = ref<SSHHost[]>(getStoredHosts())

export const sshConfigText = computed(() => generateConfig())

export function addHost(host: Omit<SSHHost, 'id'>): void {
  const newHost: SSHHost = { ...host, id: `h-${Date.now()}-${Math.random().toString(36).slice(2, 9)}` }
  const hosts = [...sshHosts.value, newHost]
  sshHosts.value = hosts
  persistHosts(hosts)
}

interface ParsedSSHConfigHost {
  name: string
  hostname?: string
  user?: string
  port?: number
  identityFile?: string
  forwardAgent?: boolean
  proxyJump?: string
}

const IMPORT_HOST_ALIAS_PATTERN = /^[^\s*?!]+$/u
const IMPORT_FORBIDDEN_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u

function importValueIsClean(value: string | undefined): boolean {
  return !value || (!IMPORT_FORBIDDEN_CHARS.test(value) && !/\s/u.test(value))
}

export function parseSSHConfigText(text: string): ParsedSSHConfigHost[] {
  const hosts: ParsedSSHConfigHost[] = []
  let current: ParsedSSHConfigHost | null = null

  const flush = () => {
    if (current) hosts.push(current)
    current = null
  }

  for (const rawLine of text.split(/\r?\n/u)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue

    const hostMatch = /^Host\s+(.+)$/iu.exec(line)
    if (hostMatch) {
      flush()
      const name = hostMatch[1].trim()
      if (name && !name.includes('*') && !name.includes('?') && !name.includes('!')) {
        current = { name }
      }
      continue
    }

    if (!current) continue
    const kv = /^([A-Za-z][A-Za-z0-9]*)\s+(.+)$/u.exec(line)
    if (!kv) continue
    const key = kv[1].toLocaleLowerCase()
    const value = kv[2].trim()
    if (key === 'hostname') current.hostname = value
    else if (key === 'user') current.user = value
    else if (key === 'port') {
      const port = Number(value)
      if (Number.isInteger(port)) current.port = port
    } else if (key === 'identityfile') current.identityFile = value
    else if (key === 'proxyjump') current.proxyJump = value
    else if (key === 'forwardagent') {
      const normalized = value.toLocaleLowerCase()
      if (normalized === 'yes' || normalized === 'true' || normalized === '1') current.forwardAgent = true
    }
  }
  flush()
  return hosts
}

export function importSSHConfigText(text: string): { imported: number; skipped: number } {
  const parsed = parseSSHConfigText(text)
  const existingNames = new Set(sshHosts.value.map((host) => host.name.toLocaleLowerCase()))
  const nextHosts = [...sshHosts.value]
  let skipped = 0

  for (const host of parsed) {
    const name = host.name.trim()
    const hostname = host.hostname?.trim()
    const valid =
      IMPORT_HOST_ALIAS_PATTERN.test(name) &&
      Boolean(hostname) &&
      importValueIsClean(name) &&
      importValueIsClean(hostname) &&
      importValueIsClean(host.user) &&
      importValueIsClean(host.identityFile) &&
      importValueIsClean(host.proxyJump) &&
      (host.port === undefined || (Number.isInteger(host.port) && host.port >= 1 && host.port <= 65535))

    if (!valid || existingNames.has(name.toLocaleLowerCase())) {
      skipped += 1
      continue
    }

    existingNames.add(name.toLocaleLowerCase())
    nextHosts.push({
      id: `h-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      name,
      hostname: hostname as string,
      user: host.user?.trim() || undefined,
      port: host.port,
      identityFile: host.identityFile?.trim() || undefined,
      forwardAgent: host.forwardAgent || undefined,
      proxyJump: host.proxyJump?.trim() || undefined,
    })
  }

  if (nextHosts.length !== sshHosts.value.length) {
    sshHosts.value = nextHosts
    persistHosts(nextHosts)
  }
  return { imported: nextHosts.length - sshHosts.value.length + skipped - skipped + (nextHosts.length - sshHosts.value.length ? 0 : 0), skipped }
}

export function updateHost(id: string, updates: Partial<SSHHost>): void {
  const hosts = sshHosts.value.map((h) => (h.id === id ? { ...h, ...updates } : h))
  sshHosts.value = hosts
  persistHosts(hosts)
}

export function removeHost(id: string): void {
  const hosts = sshHosts.value.filter((h) => h.id !== id)
  sshHosts.value = hosts
  persistHosts(hosts)
}

export function generateConfig(): string {
  const hosts = sshHosts.value
  const lines: string[] = []

  for (const host of hosts) {
    lines.push(`Host ${host.name}`)
    lines.push(`    HostName ${host.hostname}`)

    if (host.user) {
      lines.push(`    User ${host.user}`)
    }

    if (host.port && host.port !== 22) {
      lines.push(`    Port ${host.port}`)
    }

    if (host.identityFile) {
      lines.push(`    IdentityFile ${host.identityFile}`)
    }

    if (host.forwardAgent) {
      lines.push(`    ForwardAgent yes`)
    }

    if (host.proxyJump) {
      lines.push(`    ProxyJump ${host.proxyJump}`)
    }

    if (host.extraOptions) {
      for (const [key, value] of Object.entries(host.extraOptions)) {
        lines.push(`    ${key} ${value}`)
      }
    }

    lines.push('')
  }

  return lines.join('\n')
}
