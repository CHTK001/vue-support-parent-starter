export interface ReButtonGroupOption {
  value: string;
  label: string;
  icon?: string;
  count?: number;
  tone?: "bad" | "warn" | "ok";
  disabled?: boolean;
}
