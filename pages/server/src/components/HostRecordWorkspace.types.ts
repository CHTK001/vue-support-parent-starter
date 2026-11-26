/** 主机对象检查视图；字段与状态由各业务页面提供。 */
export interface HostRecord extends Record<string, unknown> {
  key: string;
  title: string;
  subtitle?: string;
  icon?: string;
  status?: string;
  tone?: 'ok' | 'warn' | 'bad' | 'mute' | 'brand';
  fields?: { label: string; value: unknown; mono?: boolean }[];
  note?: string;
  raw: Record<string, any>;
}
