// 验收专用：独立端口 + 独立 cacheDir
import base from "./vite.config";

const cfg = {
  ...base,
  cacheDir: "D:/ch/project/temp/oauth-prod/vite-cache",
  server: {
    ...(base.server || {}),
    host: "127.0.0.1",
    port: 15733,
    strictPort: true,
  },
};

export default cfg;
