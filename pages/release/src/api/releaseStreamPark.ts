import { http, unwrapResult } from '@repo/utils';

const BASE = '/ms/server/release';

export interface StreamParkConnectionStatus {
  configured: boolean;
  reachable: boolean;
  ready: boolean;
  code: string;
  message: string;
  consoleUrl?: string;
  httpStatus?: number;
}

export interface StreamParkApplication {
  id: string;
  jobName: string;
  projectName: string;
  state: number | null;
  flinkVersion: string;
}

export interface StreamParkApplicationPage {
  connection: StreamParkConnectionStatus;
  records: StreamParkApplication[];
  total: number | null;
  pageNum: number;
  pageSize: number;
}

export async function fetchStreamParkStatus(signal?: AbortSignal): Promise<StreamParkConnectionStatus> {
  const request = http().get(`${BASE}/streampark/status`);
  if (signal) request.signal(signal);
  const res = await request;
  return unwrapResult<StreamParkConnectionStatus>(res) || {
    configured: false,
    reachable: false,
    ready: false,
    code: 'EMPTY_RESPONSE',
    message: 'StreamPark 未返回连接状态',
  };
}

export async function fetchStreamParkFlinkApps(params?: {
  pageNum?: number;
  pageSize?: number;
  jobName?: string;
  signal?: AbortSignal;
}): Promise<StreamParkApplicationPage> {
  const request = http().get(`${BASE}/streampark/flink/apps`).query({
    pageNum: params?.pageNum ?? 1,
    pageSize: params?.pageSize ?? 20,
    jobName: params?.jobName || undefined,
  });
  if (params?.signal) request.signal(params.signal);
  const res = await request;
  return unwrapResult<StreamParkApplicationPage>(res) || {
    connection: {
      configured: false,
      reachable: false,
      ready: false,
      code: 'EMPTY_RESPONSE',
      message: 'StreamPark 未返回应用状态',
    },
    records: [],
    total: null,
    pageNum: params?.pageNum ?? 1,
    pageSize: params?.pageSize ?? 20,
  };
}
