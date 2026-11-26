import { ref, watch } from "vue";
import { EXEC_TIMEOUT_KEY, execTimeoutOptions } from "../constants/dbmConstants";

/** SQL 执行超时的会话状态与本地持久化。 */
export function useDbmExecutionTimeout() {
  function loadExecTimeout(): number {
    // 注意：Number(localStorage.getItem(..)) 在键缺失时是 Number(null)=0，
    // 会恰好命中「不限」的 0 —— 默认值就从 120s 悄悄变成不限。必须先判空。
    const raw = localStorage.getItem(EXEC_TIMEOUT_KEY);
    if (raw == null || raw === "") return 120;
    const n = Number(raw);
    return execTimeoutOptions.some(o => o.value === n) ? n : 120;
  }
  const execTimeoutSec = ref<number>(loadExecTimeout());
  watch(execTimeoutSec, v => {
    try {
      localStorage.setItem(EXEC_TIMEOUT_KEY, String(v));
    } catch {
      // 存不了就只在本次会话生效，不打扰用户
    }
  });
  /**
   * 当前执行超时毫秒。
   *
   * @returns {number} >0 为毫秒数；0 = 不限（axios timeout 0 即不设上限）
   */
  function execTimeoutMs(): number {
    return execTimeoutSec.value > 0 ? execTimeoutSec.value * 1000 : 0;
  }

  return { execTimeoutSec, execTimeoutMs };
}
