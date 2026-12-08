// 极简 API 客户端（Node 原生 fetch）。
export const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:8011";

export class ApiError extends Error {
  constructor(status, data) {
    super(data?.message || `HTTP ${status}`);
    this.status = status;
    this.code = data?.code || `HTTP_${status}`;
    this.data = data || {};
  }
}

export async function api(path, options = {}) {
  const init = { method: "GET", headers: {}, ...options };
  if (init.body !== undefined && typeof init.body !== "string") {
    init.body = JSON.stringify(init.body);
    init.headers["Content-Type"] = "application/json";
  }
  const res = await fetch(`${BASE_URL}/api/delivery${path}`, init);
  const data = await res.json().catch(() => null);
  if (!res.ok || (data && data.ok === false)) throw new ApiError(res.status, data);
  return data;
}

export const apiRaw = async (path, options = {}) => {
  const res = await fetch(`${BASE_URL}${path}`, options);
  return { status: res.status, headers: res.headers, body: await res.text() };
};

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
