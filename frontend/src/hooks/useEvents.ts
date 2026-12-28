import { useEffect, useRef } from 'react'

export function useEvents(onEvent: (ev: any) => void, onUnauthorized: () => void, enabled = true) {
  const cb = useRef(onEvent)
  cb.current = onEvent
  const unauth = useRef(onUnauthorized)
  unauth.current = onUnauthorized

  useEffect(() => {
    let es: EventSource | null = null
    let retry: number | undefined
    let closed = !enabled
    if (!enabled) return

    const connect = () => {
      if (closed) return
      es = new EventSource('/api/events', { withCredentials: true })
      es.onmessage = (m) => {
        try { cb.current(JSON.parse(m.data)) } catch { /* ignore */ }
      }
      es.onerror = () => {
        es?.close()
        if (!closed) retry = window.setTimeout(connect, 3000)
      }
    }
    const handleUnauth = () => { closed = true; es?.close(); if (retry) clearTimeout(retry); unauth.current() }
    window.addEventListener('aic:unauthorized', handleUnauth)
    connect()
    return () => {
      closed = true
      es?.close()
      if (retry) clearTimeout(retry)
      window.removeEventListener('aic:unauthorized', handleUnauth)
    }
  }, [enabled])
}
