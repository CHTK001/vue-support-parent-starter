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
