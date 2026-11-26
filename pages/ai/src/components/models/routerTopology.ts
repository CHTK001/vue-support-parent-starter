import type { ReChartTopologyData, TopologyNode } from '@repo/ui/re-chart'

/** 仅把路由接口快照映射成共享图表契约，不参与选路与配额判定。 */
export interface RouterGraphMember {
  provider_id: string
  provider_name?: string
  model: string
  label?: string
  alias?: string | null
  platform?: string
  enabled?: boolean
  context_window?: number | null
  free?: boolean
  effort?: string | null
  weight?: number
  hits?: number
  success_hits?: number
}
/** 后端入站快照的展示契约；每个入口保留独立节点与连线。 */
export interface RouterGraphInbound {
  id: string
  name: string
  detail: string
  active: boolean
  color?: string
}

export function buildRouterTopology(options: {
  id: string
  name: string
  strategy: string
  members: RouterGraphMember[]
  activeLabel?: string | null
  failed?: boolean
  activeText?: string
  inbound?: RouterGraphInbound[]
}): ReChartTopologyData {
  const providers = new Map<string, TopologyNode>()
  for (const member of options.members) {
    const id = `provider:${member.provider_id}`
    let provider = providers.get(id)
    if (!provider) {
      provider = {
        id, kind: 'provider', label: member.provider_name || member.provider_id,
        detail: member.platform || member.provider_id, children: [], status: 'idle',
      }
      providers.set(id, provider)
    }
    const active = (member.label || `${member.provider_id}:${member.model}`) === options.activeLabel
    provider.children!.push({
      id: `${id}:${member.label || member.model}`, label: member.alias || member.model,
      detail: member.model, status: member.enabled === false ? 'offline' : active ? (options.failed ? 'limited' : 'active') : 'idle',
      statusText: member.enabled === false ? '已停用' : active ? (options.activeText || '命中') : '待命',
      meta: [
        member.context_window ? `上下文 ${Math.round(member.context_window / 1000)}K` : '',
        member.free ? '免费' : '', member.effort || '',
        member.weight ? `权重 ${member.weight}` : '',
        member.hits ? `命中 ${member.hits} · 成功率 ${Math.round((Number(member.success_hits || 0) / member.hits) * 100)}%` : '',
      ].filter(Boolean),
    })
    if (active) provider.status = options.failed ? 'limited' : 'active'
  }
  const inbound: TopologyNode[] = (options.inbound || []).map((item) => ({
    id: `inbound:${item.id}`, kind: 'client', label: item.name, detail: item.detail,
    status: item.active ? 'active' : 'idle',
    color: item.color,
  }))
  const gateway: TopologyNode = {
    id: `gateway:${options.id}`, kind: 'gateway', label: options.name || '路由组',
    detail: options.id, badge: options.strategy, status: options.activeLabel ? 'active' : 'idle',
  }
  return {
    nodes: [...inbound, gateway, ...providers.values()],
    edges: [
      ...inbound.map((node) => ({ from: node.id, to: gateway.id, active: node.status === 'active' })),
      ...[...providers.values()].flatMap(provider => (provider.children ?? []).map(node => ({
        from: gateway.id, to: node.id, active: node.status === 'active' || node.status === 'limited',
        status: node.status,
      }))),
    ],
  }
}
