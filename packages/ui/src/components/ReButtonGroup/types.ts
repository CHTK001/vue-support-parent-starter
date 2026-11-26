export interface ReButtonGroupOption {
  value: string;
  label: string;
  title?: string;
  icon?: string;
  count?: number;
  testId?: string;
  tone?: "bad" | "warn" | "ok";
  disabled?: boolean;
}
