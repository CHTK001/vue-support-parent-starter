/**
 * 上传组件共享的粘贴/accept 工具（ReUpload / ReUploadChunk 共用）
 */

/**
 * 判断粘贴事件目标是否处于可编辑元素内（输入框/文本域/富文本）。
 * 这类粘贴应交还给原生行为或编辑器自身处理，上传组件不应拦截，
 * 否则会破坏页面任意输入框的正常文本粘贴。
 */
export const isEditablePasteTarget = (ev: ClipboardEvent): boolean => {
  const target = ev.target as HTMLElement | null;
  if (!target || !target.tagName) return false;
  return (
    target.isContentEditable === true ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)
  );
};

/**
 * 按 accept 属性匹配文件。原生 input 的 accept 过滤对粘贴路径不生效，需手动匹配。
 * 支持 ".png" 扩展名、"image/png" MIME、"image/*" 通配三种写法（与原生 accept 一致）。
 */
export const matchAccept = (file: File, accept: string): boolean => {
  if (!accept) return true;
  const items = accept
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  if (!items.length) return true;
  const name = file.name.toLowerCase();
  const type = (file.type || "").toLowerCase();
  return items.some((item) => {
    if (item.startsWith(".")) return name.endsWith(item);
    if (item.endsWith("/*")) return type.startsWith(item.slice(0, -1));
    return type === item;
  });
};
