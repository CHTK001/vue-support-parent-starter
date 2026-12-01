import { ref } from "vue";
import {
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
  if (pending) return pending;
  if (!force && cached && Date.now() - cached.at < CACHE_MS) return Promise.resolve(cached.data);
  const request = Promise.all([
    getSoftware(),
    getProviders(),
  ]).then(([manifest, providers]) => {
    const data: CatalogSnapshot = {
      software: manifest.software || [],
      activeMap: manifest.activeVersions || {},
      // 已安装枚举在 Windows 上可能耗时数十秒，由页面后台补齐，先让目录可用。
      installedApps: [],
      providers,
    };
    cached = { data, at: Date.now() };
    return data;
  });
  pending = request;
  request.then(
    () => { if (pending === request) pending = null; },
    () => { if (pending === request) pending = null; },
  );
  return request;
}

/** 系统图标跨目录页实例共享，重复挂载不重复调用 /api/installed/icons。 */
export const catalogIconMap = ref<Record<string, string>>({});
const iconAttempted = new Set<string>();
const iconPending = new Set<string>();

export async function loadCatalogSystemIcons(requests: Array<{ name: string; displayName: string }>) {
  const missing = requests.filter((item) => item.displayName && !iconAttempted.has(item.name) && !iconPending.has(item.name));
  for (const item of missing) iconPending.add(item.name);
  const displayNames = [...new Set(missing.map((item) => item.displayName).filter(Boolean))];
  if (!displayNames.length) return;
  try {
    const icons = await getInstalledIcons(displayNames);
    const merged = { ...catalogIconMap.value };
    for (const item of missing) {
      const dataUrl = icons?.[item.displayName];
      if (dataUrl) merged[item.name] = dataUrl;
      iconAttempted.add(item.name);
    }
    catalogIconMap.value = merged;
  } catch {
    // 图标失败不阻塞目录；提供商 favicon 与字母占位继续兜底。
  } finally {
    for (const item of missing) iconPending.delete(item.name);
  }
}
