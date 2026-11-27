/**
 * 凭据接口字段兼容：当前源码使用 server*，194 已部署接口仍使用 msServer*。
 * 仅做传输字段映射，不参与认证规则、引用校验或绑定判定。
 */
type CredentialRow = Record<string, unknown>;
type CredentialKind = "identity" | "key";
const versions = new Map<CredentialKind, 'current' | 'legacy'>();

export function readCredentialRows<T extends CredentialRow>(rows: T[], kind: CredentialKind): T[] {
  const prefix = kind === "identity" ? "msServerIdentity" : "msServerKey";
  if (rows.some((row) => Object.keys(row).some((key) => key.startsWith(prefix)))) versions.set(kind, 'legacy');
  else if (rows.length) versions.set(kind, 'current');
  return rows.map((row) => {
    const result: CredentialRow = { ...row };
    for (const [key, value] of Object.entries(row)) {
      if (!key.startsWith(prefix)) continue;
      const currentKey = key.charAt(2).toLowerCase() + key.slice(3);
      if (!Object.prototype.hasOwnProperty.call(result, currentKey)) result[currentKey] = value;
    }
    return result as T;
  });
}

export function writeCredentialBody(body: CredentialRow, kind: CredentialKind): CredentialRow {
  const prefix = kind === "identity" ? "serverIdentity" : "serverKey";
  const result: CredentialRow = {};
  for (const [key, value] of Object.entries(body)) {
    // 空库没有返回字段可判版：同时发送两种已知字段名，服务端忽略非本版字段。
    // 读到旧版字段后只发送旧名；不通过写失败重试，避免重复创建。
    const legacyKey = key.startsWith(prefix) ? "ms" + key.charAt(0).toUpperCase() + key.slice(1) : key;
    if (versions.get(kind) !== 'current') result[legacyKey] = value;
    if (versions.get(kind) !== 'legacy') result[key] = value;
  }
  return result;
}
