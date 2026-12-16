import { toast } from '@heroui/react';

export interface ApiError extends Error {
  status?: number;
  code?: string;
}

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit & { silent?: boolean } = {}
): Promise<T> {
  const { silent, headers, ...rest } = options;
  const res = await fetch(url, {
    credentials: 'include',
    headers: {
      ...(rest.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    ...rest,
  });

  const text = await res.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { message: text };
  }

  if (!res.ok) {
    const errObj = data as { error?: string; message?: string };
    const err: ApiError = new Error(errObj.message || errObj.error || `HTTP ${res.status}`);
    err.status = res.status;
    err.code = errObj.error;
    if (!silent) {
      toast.danger(err.message);
    }
    throw err;
  }

  return data as T;
}
