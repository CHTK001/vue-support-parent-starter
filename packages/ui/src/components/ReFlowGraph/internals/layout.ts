/** DAG 最长路径分层：汇合节点必须在全部前驱之后，交替重心排序减少分支交叉。 */
export function flowLayers(
  nodes: ReadonlyArray<{ id: string; x: number }>,
  edges: ReadonlyArray<{ from: string; to: string }>,
): string[][] {
  const incoming = new Map(nodes.map(node => [node.id, new Set<string>()]));
  const outgoing = new Map(nodes.map(node => [node.id, new Set<string>()]));
  for (const edge of edges) {
    if (edge.from === edge.to || !incoming.has(edge.to) || !outgoing.has(edge.from)) continue;
    incoming.get(edge.to)!.add(edge.from);
    outgoing.get(edge.from)!.add(edge.to);
  }
  const remaining = new Map([...incoming].map(([id, parents]) => [id, parents.size]));
  const depth = new Map(nodes.map(node => [node.id, 0]));
  const queue = nodes.filter(node => !remaining.get(node.id)).map(node => node.id);
  const visited = new Set<string>();
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const id = queue[cursor];
    visited.add(id);
    for (const to of outgoing.get(id) ?? []) {
      depth.set(to, Math.max(depth.get(to) ?? 0, (depth.get(id) ?? 0) + 1));
      const count = (remaining.get(to) ?? 1) - 1;
      remaining.set(to, count);
      if (count === 0) queue.push(to);
    }
  }
  const layers: string[][] = [];
  const ordered = [...nodes].sort((a, b) => a.x - b.x);
  for (const node of ordered.filter(node => visited.has(node.id))) {
    (layers[depth.get(node.id) ?? 0] ??= []).push(node.id);
  }
  const unresolved = ordered.filter(node => !visited.has(node.id)).map(node => node.id);
  if (unresolved.length) layers.push(unresolved);
  const compact = layers.filter(layer => layer.length);
  const positions = new Map<string, number>();
  const index = () => compact.forEach(layer => layer.forEach((id, col) => positions.set(id, col)));
  index();
  for (let sweep = 0; sweep < 4; sweep++) {
    const down = sweep % 2 === 0;
    const order = down ? [...compact.keys()] : [...compact.keys()].reverse();
    for (const row of order) {
      const adjacency = down ? incoming : outgoing;
      const score = (id: string) => {
        const peers = [...(adjacency.get(id) ?? [])];
        return peers.length ? peers.reduce((sum, peer) => sum + (positions.get(peer) ?? 0), 0) / peers.length : positions.get(id) ?? 0;
      };
      compact[row].sort((a, b) => score(a) - score(b));
      index();
    }
  }
  return compact;
}
