/**
 * 等值面提取与网格平滑（纯函数，不依赖 three）
 *
 * 用 Surface Nets（对偶等值面）：每个「内部/外部跨越」的格子只生成 1 个顶点，
 * 面上每条跨越的棱生成 1 个四边形。相比 Marching Cubes：
 *   - 不需要 256 项三角表，代码短且没有抄表风险；
 *   - 顶点数约为 MC 的 1/3，形状更干净（每个格子只出 1 个顶点）。
 *
 * 三角面绕序统一在最后按「有向体积」校正：闭合曲面的有向体积为正即法线朝外，
 * 因此三条棱分支的绕序只要各自一致，整体正确性由体积符号兜底。
 */
import { voxelIndex } from "./carve";

export interface SurfaceNetsResult {
  positions: Float32Array;
  indices: Uint32Array;
}

/** 立方体 12 条棱的角点对（角点序号：bit0=x、bit1=y、bit2=z） */
const CUBE_EDGES: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [2, 3],
  [4, 5],
  [6, 7],
  [0, 2],
  [1, 3],
  [4, 6],
  [5, 7],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
];

/** 计算闭合网格的有向体积（法线朝外时为正） */
export function signedVolume(positions: Float32Array, indices: Uint32Array): number {
  let volume = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3;
    const b = indices[i + 1] * 3;
    const c = indices[i + 2] * 3;
    const ax = positions[a];
    const ay = positions[a + 1];
    const az = positions[a + 2];
    const bx = positions[b];
    const by = positions[b + 1];
    const bz = positions[b + 2];
    const cx = positions[c];
    const cy = positions[c + 1];
    const cz = positions[c + 2];
    // a · (b × c) / 6
    volume += (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
  }
  return volume;
}

/**
 * 从体素场提取网格。
 *
 * @param field 连续体素场（0 = 空气、1 = 实体），建议先经 blurField
 * @param n     每边格数（与 carveVolume 的 resolution 一致）
 * @param iso   等值面阈值，默认 0.5
 */
export function surfaceNets(field: Float32Array, n: number, iso = 0.5): SurfaceNetsResult {
  const cells = n - 1;
  if (cells < 1) return { positions: new Float32Array(0), indices: new Uint32Array(0) };

  const cellVertex = new Int32Array(cells * cells * cells).fill(-1);
  const positions: number[] = [];
  const corner = new Float32Array(8);
  const cellIndex = (x: number, y: number, z: number) => (z * cells + y) * cells + x;

  for (let z = 0; z < cells; z++) {
    for (let y = 0; y < cells; y++) {
      for (let x = 0; x < cells; x++) {
        let inside = 0;
        for (let i = 0; i < 8; i++) {
          const v = field[voxelIndex(x + (i & 1), y + ((i >> 1) & 1), z + ((i >> 2) & 1), n)];
          corner[i] = v;
          if (v > iso) inside++;
        }
        if (inside === 0 || inside === 8) continue;

        let sx = 0;
        let sy = 0;
        let sz = 0;
        let crossings = 0;
        for (let e = 0; e < CUBE_EDGES.length; e++) {
          const a = CUBE_EDGES[e][0];
          const b = CUBE_EDGES[e][1];
          const va = corner[a];
          const vb = corner[b];
          if (va > iso === vb > iso) continue;
          const t = (iso - va) / (vb - va);
          const ax = a & 1;
          const ay = (a >> 1) & 1;
          const az = (a >> 2) & 1;
          const bx = b & 1;
          const by = (b >> 1) & 1;
          const bz = (b >> 2) & 1;
          sx += ax + (bx - ax) * t;
          sy += ay + (by - ay) * t;
          sz += az + (bz - az) * t;
          crossings++;
        }
        if (!crossings) continue;

        cellVertex[cellIndex(x, y, z)] = positions.length / 3;
        positions.push(
          ((x + sx / crossings) / cells) * 2 - 1,
          ((y + sy / crossings) / cells) * 2 - 1,
          ((z + sz / crossings) / cells) * 2 - 1,
        );
      }
    }
  }

  if (!positions.length) return { positions: new Float32Array(0), indices: new Uint32Array(0) };

  const indices: number[] = [];
  const pushQuad = (a: number, b: number, c: number, d: number) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    indices.push(a, b, c, a, c, d);
  };
  const positive = (x: number, y: number, z: number) => field[voxelIndex(x, y, z, n)] > iso;

  // X 向棱：共享的 4 个格子在 (y-1..y, z-1..z)
  for (let z = 1; z < cells; z++) {
    for (let y = 1; y < cells; y++) {
      for (let x = 0; x < cells; x++) {
        const start = positive(x, y, z);
        if (start === positive(x + 1, y, z)) continue;
        const v0 = cellVertex[cellIndex(x, y - 1, z - 1)];
        const v1 = cellVertex[cellIndex(x, y, z - 1)];
        const v2 = cellVertex[cellIndex(x, y, z)];
        const v3 = cellVertex[cellIndex(x, y - 1, z)];
        if (start) pushQuad(v0, v1, v2, v3);
        else pushQuad(v0, v3, v2, v1);
      }
    }
  }

  // Y 向棱：格子在 (x-1..x, z-1..z)
  for (let z = 1; z < cells; z++) {
    for (let x = 1; x < cells; x++) {
      for (let y = 0; y < cells; y++) {
        const start = positive(x, y, z);
        if (start === positive(x, y + 1, z)) continue;
        const v0 = cellVertex[cellIndex(x - 1, y, z - 1)];
        const v1 = cellVertex[cellIndex(x - 1, y, z)];
        const v2 = cellVertex[cellIndex(x, y, z)];
        const v3 = cellVertex[cellIndex(x, y, z - 1)];
        if (start) pushQuad(v0, v1, v2, v3);
        else pushQuad(v0, v3, v2, v1);
      }
    }
  }

  // Z 向棱：格子在 (x-1..x, y-1..y)
  for (let y = 1; y < cells; y++) {
    for (let x = 1; x < cells; x++) {
      for (let z = 0; z < cells; z++) {
        const start = positive(x, y, z);
        if (start === positive(x, y, z + 1)) continue;
        const v0 = cellVertex[cellIndex(x - 1, y - 1, z)];
        const v1 = cellVertex[cellIndex(x, y - 1, z)];
        const v2 = cellVertex[cellIndex(x, y, z)];
        const v3 = cellVertex[cellIndex(x - 1, y, z)];
        if (start) pushQuad(v0, v1, v2, v3);
        else pushQuad(v0, v3, v2, v1);
      }
    }
  }

  const posArray = new Float32Array(positions);
  const idxArray = new Uint32Array(indices);
  // 有向体积为负 = 绕序整体反了，一次性翻回来
  if (signedVolume(posArray, idxArray) < 0) {
    for (let i = 0; i < idxArray.length; i += 3) {
      const tmp = idxArray[i];
      idxArray[i] = idxArray[i + 2];
      idxArray[i + 2] = tmp;
    }
  }
  return { positions: posArray, indices: idxArray };
}

/**
 * Laplacian 平滑（原地修改 positions）。
 *
 * 只挪顶点、不动拓扑，因此顶点数/三角面数在平滑前后一致；
 * 迭代 1~3 次即可抹掉体素台阶，过度迭代会把棱角磨圆。
 */
export function smoothMesh(positions: Float32Array, indices: Uint32Array, iterations: number, factor = 0.5): void {
  if (iterations <= 0 || !positions.length) return;
  const count = positions.length / 3;
  const neighbors: number[][] = new Array(count);
  for (let i = 0; i < count; i++) neighbors[i] = [];
  const seen = new Set<number>();
  const link = (a: number, b: number) => {
    const key = a < b ? a * count + b : b * count + a;
    if (seen.has(key)) return;
    seen.add(key);
    neighbors[a].push(b);
    neighbors[b].push(a);
  };
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i];
    const b = indices[i + 1];
    const c = indices[i + 2];
    link(a, b);
    link(b, c);
    link(c, a);
  }

  const next = new Float32Array(positions.length);
  const weight = Math.min(1, Math.max(0, factor));
  for (let it = 0; it < iterations; it++) {
    for (let v = 0; v < count; v++) {
      const adj = neighbors[v];
      const base = v * 3;
      if (!adj.length) {
        next[base] = positions[base];
        next[base + 1] = positions[base + 1];
        next[base + 2] = positions[base + 2];
        continue;
      }
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (let k = 0; k < adj.length; k++) {
        const o = adj[k] * 3;
        sx += positions[o];
        sy += positions[o + 1];
        sz += positions[o + 2];
      }
      const inv = 1 / adj.length;
      next[base] = positions[base] * (1 - weight) + sx * inv * weight;
      next[base + 1] = positions[base + 1] * (1 - weight) + sy * inv * weight;
      next[base + 2] = positions[base + 2] * (1 - weight) + sz * inv * weight;
    }
    positions.set(next);
  }
}
