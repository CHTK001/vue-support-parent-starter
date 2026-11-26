/**
 * Clipboard helper with a legacy fallback for plain HTTP LAN access.
 *
 * navigator.clipboard only exists in secure contexts (HTTPS or localhost),
 * while the datasource console is commonly opened via http://192.168.x.x.
 * Keep the fallback in one place so every console page behaves the same.
 */

export async function copyToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Permission denied or unavailable context; use the legacy path.
    }
  }
  return legacyCopy(text);
}

/**
 * 非安全上下文的复制兜底：离屏 textarea + {@code execCommand('copy')}。
 *
 * <p>该命令虽已废弃，但在明文 HTTP（局域网 IP 访问控制台）下是唯一可行路径。
 * textarea 必须 {@code readonly} 且固定定位在视口内，否则移动端与 iOS Safari
 * 会拒绝复制；复制完立刻移除，别留在 DOM 里。</p>
 *
 * <p>导出给「复制失败要区分提示」的调用方复用，避免同一个兜底在各页面各写一份。</p>
 *
 * @param text 文本
 * @returns 是否复制成功
 */
export function legacyCopy(text: string): boolean {
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "true");
  area.style.position = "fixed";
  area.style.top = "0";
  area.style.left = "0";
  area.style.width = "1px";
  area.style.height = "1px";
  area.style.padding = "0";
  area.style.border = "none";
  area.style.outline = "none";
  area.style.boxShadow = "none";
  area.style.background = "transparent";
  area.style.opacity = "0";
  document.body.appendChild(area);
  try {
    area.select();
    area.setSelectionRange(0, area.value.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    document.body.removeChild(area);
  }
}
