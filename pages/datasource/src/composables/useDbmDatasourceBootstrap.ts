import { ref, type Ref } from "vue";
import { message } from "@repo/core";
import { DEFAULT_DATASOURCE } from "../constants/dbmConstants";
import { fetchDataSources, type DataSourceInfo } from "../api";
import { isDbManagerType } from "../jdbcTypes";

interface UseDbmDatasourceBootstrapOptions {
  datasources: Ref<DataSourceInfo[]>;
  currentDatasourceId: Ref<number>;
  resolveDatasourceId: () => number;
  /** 加载当前数据源的库 / 表树；成功返回 null，失败返回错误原因。 */
  loadTree: () => Promise<string | null>;
  embedded: boolean;
}

/** 数据源清单加载、入口解析与首屏树加载状态。 */
export function useDbmDatasourceBootstrap(options: UseDbmDatasourceBootstrapOptions) {
  const loadingDatasources = ref(false);
  const bootLoading = ref(true);
  const bootError = ref("");
  /** 数据源清单（台账）加载失败的提示；不阻断默认主数据源（宿主 DataSource Bean）。 */
  const datasourceListError = ref("");

  async function loadDatasources(): Promise<void> {
    loadingDatasources.value = true;
    bootLoading.value = true;
    bootError.value = "";
    datasourceListError.value = "";
    const requested = options.resolveDatasourceId();
    try {
      const list = await fetchDataSources();
      const jdbc = list.filter(datasource => isDbManagerType(datasource.type));
      options.datasources.value = [DEFAULT_DATASOURCE, ...jdbc];

      if (requested > 0) {
        if (jdbc.some(datasource => datasource.id === requested)) {
          options.currentDatasourceId.value = requested;
        } else {
          if (!options.embedded) {
            message.warning(`数据源 #${requested} 未登记或不是 JDBC 类型，已改用默认主数据源`);
          }
          options.currentDatasourceId.value = DEFAULT_DATASOURCE.id ?? 0;
        }
      }
    } catch (error) {
      // 数据源清单只是「可选台账数据源」的目录：默认主数据源直连宿主 DataSource Bean，
      // 根本不依赖它。清单接口失败（后端坏窗口 / 502 / 无权限）不能把主数据源拖进
      // 「加载数据源失败」的整页错误态 —— 降级为只列默认主数据源，继续拉树。
      console.error("加载数据源清单失败", error);
      options.datasources.value = [DEFAULT_DATASOURCE];
      const reason = String((error as Error)?.message ?? error);
      datasourceListError.value = `数据源清单加载失败：${reason}`;
      // 路由 / 宿主明确指定了某个台账数据源时仍按它尝试（树加载失败会给出错误态与重试）
      options.currentDatasourceId.value = requested > 0 ? requested : (DEFAULT_DATASOURCE.id ?? 0);
    }

    // Keep the guard active until the explicit tree load finishes; the ID watcher
    // queued above must not start a duplicate request.
    let treeError: string | null = null;
    try {
      treeError = await options.loadTree();
    } catch (error) {
      treeError = String((error as Error)?.message ?? error);
    } finally {
      loadingDatasources.value = false;
      bootLoading.value = false;
    }
    // 只有树本身失败才进入阻塞错误态（页面给出重试）；清单失败仅保留侧栏提示条
    bootError.value = treeError ? `加载数据库树失败：${treeError}` : "";
  }

  return { loadingDatasources, bootLoading, bootError, datasourceListError, loadDatasources };
}
