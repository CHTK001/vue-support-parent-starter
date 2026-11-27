import { ref, type Ref } from "vue";
import { message } from "@repo/core";
import { DEFAULT_DATASOURCE } from "../constants/dbmConstants";
import { fetchDataSources, type DataSourceInfo } from "../api";
import { isJdbcFamilyType } from "../jdbcTypes";

interface UseDbmDatasourceBootstrapOptions {
  datasources: Ref<DataSourceInfo[]>;
  currentDatasourceId: Ref<number>;
  resolveDatasourceId: () => number;
  loadTree: () => Promise<void>;
  embedded: boolean;
}

/** 数据源清单加载、入口解析与首屏树加载状态。 */
export function useDbmDatasourceBootstrap(options: UseDbmDatasourceBootstrapOptions) {
  const loadingDatasources = ref(false);
  const bootLoading = ref(true);
  const bootError = ref("");

  async function loadDatasources(): Promise<void> {
    loadingDatasources.value = true;
    bootLoading.value = true;
    bootError.value = "";
    try {
      const list = await fetchDataSources();
      const jdbc = list.filter(datasource => isJdbcFamilyType(datasource.type));
      options.datasources.value = [DEFAULT_DATASOURCE, ...jdbc];

      const requested = options.resolveDatasourceId();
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
      console.error("加载数据源失败", error);
      options.datasources.value = [DEFAULT_DATASOURCE];
      bootError.value = `加载数据源失败：${String((error as Error)?.message ?? error)}`;
      message.error(bootError.value);
    }

    // Keep the guard active until the explicit tree load finishes; the ID watcher
    // queued above must not start a duplicate request.
    try {
      await options.loadTree();
    } finally {
      loadingDatasources.value = false;
      bootLoading.value = false;
    }
  }

  return { loadingDatasources, bootLoading, bootError, loadDatasources };
}
