const BASE = '/api'

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) { super(message); this.status = status }
}

export async function api<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(BASE + path, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  })
  if (res.status === 401 && !path.startsWith('/auth/')) {
    window.dispatchEvent(new CustomEvent('aic:unauthorized'))
  }
  let data: any = null
  try { data = await res.json() } catch { /* empty response */ }
  if (!res.ok) throw new ApiError(data?.detail || `Request failed (${res.status})`, res.status)
  return data as T
}

export const get = <T = any>(p: string) => api<T>(p)
export const post = <T = any>(p: string, body?: any) => api<T>(p, { method: 'POST', body: JSON.stringify(body ?? {}) })
export const patch = <T = any>(p: string, body?: any) => api<T>(p, { method: 'PATCH', body: JSON.stringify(body ?? {}) })
export const del = <T = any>(p: string) => api<T>(p, { method: 'DELETE' })
