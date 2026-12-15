/* Sign-in module types (@pages/signin) */

/** API response wrapper */
export interface ApiResult<T = unknown> {
  code?: number;
  msg?: string;
  data?: T;
}

/** Paginated response */
export interface PageResult<T> {
  records?: T[];
  total?: number;
  page?: number;
  pageSize?: number;
}

/** Sign-in result */
export interface SignInResult {
  success: boolean;
  alreadySigned: boolean;
  msg: string;
  todayPoints: number;
  streak: number;
  totalPoints: number;
  totalDays: number;
  pointsBreakdown?: SignInPoint[];
}

/** Sign-in point breakdown */
export interface SignInPoint {
  ruleType: string;
  points: number;
  description: string;
}

/** Sign-in stats */
export interface SignInStats {
  userId: number;
  totalDays: number;
  currentStreak: number;
  maxStreak: number;
  totalPoints: number;
  signedToday: boolean;
}

/** Calendar day */
export interface SignInDay {
  date: string;
  signed: boolean;
  points: number;
}

/** Today status */
export interface TodayStatus {
  signed: boolean;
  userId: number;
}

/** User sign-in summary (admin) */
export interface UserSignInSummary {
  userId: number;
  userName?: string | null;
  nickname?: string | null;
  displayName?: string | null;
  level?: number | null;
  levelTitle?: string | null;
  currentStreak?: number | null;
  maxStreak?: number | null;
  lastSignInDate?: string | null;
  signInDays: number;
  totalPoints: number;
}

/** Level & XP state (XP = cumulative sign-in points) */
export interface SignInLevelState {
  userId: number;
  enabled: boolean;
  level: number;
  title: string;
  xp: number;
  levelStartXp: number;
  nextLevelXp: number | null;
  nextTitle: string | null;
  progress: number;
  maxLevel: boolean;
  signInXp: number;
  nextStreakDays?: number | null;
  nextStreakPoints?: number | null;
  daysToNextStreak?: number | null;
  daysToNextLevel?: number | null;
}

/** Points ledger row returned by /signin/points-page/{userId} */
export interface SignInPointsRecordItem {
  id: number;
  userId: number;
  signDate?: string | null;
  ruleType?: string | null;
  ruleDescription?: string | null;
  points?: number | null;
  balanceAfter?: number | null;
  createTime?: string | null;
}

/** Points ledger page */
export interface SignInPointsPage {
  records: SignInPointsRecordItem[];
  total: number;
  page: number;
  pageSize: number;
}

/** Period ranking row */
export interface SignInRankItem {
  rank: number;
  userId: number;
  displayName?: string | null;
  level?: number | null;
  levelTitle?: string | null;
  signInDays?: number | null;
  periodPoints?: number | null;
  totalPoints?: number | null;
  currentStreak?: number | null;
}

/** Level rule (admin) */
export interface SignInLevelRule {
  id?: number | null;
  levelNo: number;
  xpThreshold: number | null;
  title?: string | null;
  status: number;
}

/** Level configuration (admin) */
export interface SignInLevelConfig {
  enabled: boolean;
  rules: SignInLevelRule[];
}

/** Sign-in points rule (admin) */
export interface SignInPointsRule {
  id: number;
  type: string;
  points: number;
  description?: string | null;
  status: number;
}

/** Sign-in points rule update payload (admin) */
export interface SignInPointsRuleUpdate {
  points?: number;
  description?: string | null;
  status?: number;
}

/** Config audit row (admin) */
export interface SignInConfigAuditItem {
  id: number;
  operatorId?: number | null;
  operatorName?: string | null;
  action: string;
  targetId?: number | null;
  beforeJson?: string | null;
  afterJson?: string | null;
  createTime?: string | null;
}

/** Config audit page */
export interface SignInConfigAuditPage {
  records: SignInConfigAuditItem[];
  total: number;
  page: number;
  pageSize: number;
}