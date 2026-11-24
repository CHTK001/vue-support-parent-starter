/**
 * 参考图缩放：File → dataURL。
 *
 * <p>创建生成任务的 referenceImage 要 data URI / 裸 base64，大图直接上传会
 * 拖慢提交与落库，这里按长边缩放到 maxEdge 内（与 pages/ai 的提交口径一致），
 * 同时保留**原始**像素宽高随任务一起提交（referenceWidth/Height，用于前端
 * 渲染还原比例）。</p>
 *
 * @param file 用户选择的图片文件
 * @param maxEdge 长边上限（像素）
 * @returns dataURL 与原始宽高
 */
export function scaleImageFile(
  file: File,
  maxEdge = 1024,
): Promise<{ dataUrl: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("参考图读取失败"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("参考图解析失败"));
      img.onload = () => {
        const width = img.naturalWidth;
        const height = img.naturalHeight;
        const scale = Math.min(1, maxEdge / Math.max(width, height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("canvas 不可用"));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        // png 保留透明通道，其余统一 jpeg 控制体积
        const type = file.type === "image/png" ? "image/png" : "image/jpeg";
        resolve({ dataUrl: canvas.toDataURL(type, 0.92), width, height });
      };
      img.src = String(reader.result ?? "");
    };
    reader.readAsDataURL(file);
  });
}
