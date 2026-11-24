/**
 * 配置导入导出组合式函数（数据源运行时管理，A1 抽取自 DsHubView）。
 *
 * <p>B4：导出全部联邦与分片规则配置（管理端备份语义，文件含成员密码）；
 * 导入按自然键 upsert 并立即刷新运行时。</p>
 *
 * @author CH
 * @since 4.0.0.51
 */
import { ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import {
  exportConfig, importConfig,
  type DsCalciteFederation, type DsShardingRule,
} from "../api/dsHubApi";
import { downloadBlob, errMsg, stamp } from "../dsHubUtils";
import { useDsHubCore } from "./useDsHubCore";

export function useConfigIo() {
  const { loadAll } = useDsHubCore();

  const exporting = ref(false);
  const importing = ref(false);
  const importFileRef = ref<HTMLInputElement>();

  /** B4：导出全部联邦与分片规则配置（管理端备份语义，文件含密码） */
  async function doExportConfig() {
    exporting.value = true;
    try {
      const data = await exportConfig();
      downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
        `ds-runtime-config-${stamp()}.json`);
      ElMessage.success("配置已导出（含成员密码，请妥善保管）");
    } catch (e) {
      ElMessage.error(`导出失败：${errMsg(e)}`);
    } finally {
      exporting.value = false;
    }
  }

  function triggerImportConfig() {
    importFileRef.value?.click();
  }

  async function onImportFile(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    let payload: { federations?: DsCalciteFederation[]; rules?: DsShardingRule[] };
    try {
      payload = JSON.parse(await file.text());
    } catch {
      ElMessage.error("导入文件不是合法 JSON");
      return;
    }
    const fedCount = payload.federations?.length ?? 0;
    const ruleCount = payload.rules?.length ?? 0;
    if (!fedCount && !ruleCount) {
      ElMessage.warning("导入文件中没有联邦或分片规则数据");
      return;
    }
    try {
      await ElMessageBox.confirm(
        `将导入 ${fedCount} 条联邦配置、${ruleCount} 条分片规则（按名称覆盖同名校），并立即刷新运行时；文件中的成员密码会一并写入配置。确定继续？`,
        "导入配置", { type: "warning", confirmButtonText: "导入", cancelButtonText: "取消" },
      );
    } catch {
      return; // 用户取消
    }
    importing.value = true;
    try {
      const r = await importConfig(payload);
      ElMessage.success(
        `导入完成：联邦 ${r.federations ?? 0} 条、规则 ${r.rules ?? 0} 条；联邦刷新：${r.federationRefresh ?? "-"}；分片刷新：${r.shardingRefresh ?? "-"}`);
      await loadAll();
    } catch (e) {
      ElMessage.error(`导入失败：${errMsg(e)}`);
    } finally {
      importing.value = false;
    }
  }

  return { exporting, importing, importFileRef, doExportConfig, triggerImportConfig, onImportFile };
}
