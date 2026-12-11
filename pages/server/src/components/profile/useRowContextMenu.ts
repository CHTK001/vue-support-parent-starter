/**
 * 行右键菜单的共用状态与复制工具。
 *
 * <p>进程页已经有完整实现；服务 / 启动项 / 连接三张列表需要同一套「右键 → 菜单 →
 * 命令」的交互，这里只抽状态与复制，菜单项仍由各自组件按业务给（动作不同）。</p>
 *
 * @author CH
 * @since 4.0.0.58
 */
import { reactive } from "vue";

export interface RowMenuState<T> {
  visible: boolean;
  x: number;
  y: number;
  row: T | null;
}

/**
 * 创建行右键菜单状态。
 *
 * @returns `menu` 响应式状态，`open(e, row)` 打开，`close()` 关闭
 */
export function useRowContextMenu<T>() {
  // reactive() 会把 T 展开成 UnwrapRef<T>，行对象是后端原始数据、无需深层响应式，
  // 这里用 as 固定成 RowMenuState<T>，避免「行内嵌套对象」的类型展开告警。
  const menu = reactive({
    visible: false,
    x: 0,
    y: 0,
    row: null,
  }) as RowMenuState<T>;

  function open(event: MouseEvent, row: T): void {
    event.preventDefault();
    event.stopPropagation();
    menu.x = event.clientX;
    menu.y = event.clientY;
    menu.row = row;
    menu.visible = true;
  }

  function close(): void {
    if (!menu.visible) return;
    menu.visible = false;
    menu.row = null;
  }

  return { menu, open, close };
}

/**
 * 复制文本到剪贴板。
 *
 * <p>先走 `navigator.clipboard`；非安全上下文（http + 非 localhost）没有该 API 时
 * 退到隐藏 textarea + `execCommand("copy")`，保证远程主机页面也能复制。</p>
 *
 * @param text 要复制的文本
 * @returns 是否复制成功
 */
export async function copyText(text: string): Promise<boolean> {
  const value = String(text ?? "");
  if (!value) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    /* 继续走兜底 */
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = value;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
