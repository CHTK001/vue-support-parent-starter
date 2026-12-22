import { fileURLToPath } from "node:url";
import base from "./vite.config";

const raw: any = (base as any).resolve?.alias;
const baseList: Array<{ find: string | RegExp; replacement: string }> = Array.isArray(raw)
  ? [...raw]
  : Object.entries(raw ?? {}).map(([find, replacement]) => ({ find, replacement }));

const abs = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));

export default {
  ...base,
  resolve: {
    ...(base as any).resolve,
    alias: [
      {
        find: /^@pages\/server\/api$/,
        replacement: abs("../../pages/server/src/api/index.ts"),
      },
      {
        find: /^@pages\/server\/components\/HostFileManager\.vue$/,
        replacement: abs("../../pages/server/src/components/HostFileManager.vue"),
      },
      {
        find: /^@pages\/release\/utils\/processTasks$/,
        replacement: abs("../../pages/release/src/utils/processTasks.ts"),
      },
      ...baseList,
    ],
  },
};
