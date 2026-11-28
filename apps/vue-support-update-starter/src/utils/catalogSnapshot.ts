import { ref } from "vue";
import {
  getInstalled,
  getInstalledIcons,
  getProviders,
  getSoftware,
  type InstalledApp,
  type ProviderConfig,
  type SoftwareRecord,
} from "@/api/update";

export interface CatalogSnapshot {
  software: SoftwareRecord[];
  activeMap: Record<string, string>;
  installedApps: InstalledApp[];
  providers: ProviderConfig[];
}

const CACHE_MS = 1500;
let cached: { data: CatalogSnapshot; at: number } | null = null;
let pending: Promise<CatalogSnapshot> | null = null;

/** 目录页共享快照：并发与壳启动重挂载期间只请求一次，显式刷新可绕过缓存。 */
export function loadCatalogSnapshot(force = false): Promise<CatalogSnapshot> {
  if (!force && cached && Date.now() - cached.at < CACHE_MS) return Promise.resolve(cached.data);
  if (!force && pending) return pending;
  pending = Promise.all([
    getSoftware(),
    getInstalled().catch(() => []),
    getProviders().catch(() => []),
  ]).then(([manifest, installedApps, providers]) => {
    const data: CatalogSnapshot = {
      software: manifest.software || [],
      activeMap: manifest.activeVersions || {},
      installedApps,
      providers,
    };
    cached = { data, at: Date.now() };
    return data;
  }).finally(() => {
    pending = null;
  });
  return pending;
}

/** 系统图标跨目录页实例共享，重复挂载不重复调用 /api/installed/icons。 */
export const catalogIconMap = ref<Record<string, string>>({});
const iconAttempted = new Set<string>();

export async function loadCatalogSystemIcons(requests: Array<{ name: string; displayName: string }>) {
  const missing = requests.filter((item) => !iconAttempted.has(item.name));
  for (const item of missing) iconAttempted.add(item.name);
  const displayNames = [...new Set(missing.map((item) => item.displayName).filter(Boolean))];
  if (!displayNames.length) return;
  try {
    const icons = await getInstalledIcons(displayNames);
    const merged = { ...catalogIconMap.value };
    for (const item of missing) {
      const dataUrl = icons?.[item.displayName];
      if (dataUrl) merged[item.name] = dataUrl;
    }
    catalogIconMap.value = merged;
  } catch {
    // 图标失败不阻塞目录；提供商 favicon 与字母占位继续兜底。
  }
}
