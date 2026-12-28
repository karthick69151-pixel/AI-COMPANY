import React, { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { ShieldCheck, Lock, Cpu, ArrowRight } from 'lucide-react'
import { get, post } from '../api'
import { Button, Field, inputCls, Panel } from '../components/ui'
import { AuroraBackdrop, EASE_OUT_EXPO } from '../components/motion'

export function Auth({ onAuthenticated }: { onAuthenticated: (user: any) => void }) {
  const [configured, setConfigured] = useState<boolean | null>(null)
  const [username, setUsername] = useState('ceo')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    Promise.all([get('/auth/status'), get('/auth/me').catch(() => null)])
      .then(([st, me]) => {
        setConfigured(st.configured)
        if (me?.username) onAuthenticated(me)
      })
      .catch(() => setConfigured(true))
  }, [])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(''); setBusy(true)
    try {
      const path = configured ? '/auth/login' : '/auth/setup'
      const res = await post(path, { username, password })
      onAuthenticated({ username: res.username, role: res.role })
    } catch (err: any) {
      setError(err.message || 'Authentication failed')
    } finally { setBusy(false) }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 relative overflow-hidden">
      <AuroraBackdrop />
      <div className="hud-scan absolute inset-x-0 top-0 h-28 pointer-events-none opacity-45" aria-hidden="true" />

      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.55, ease: EASE_OUT_EXPO }}
        className="w-full max-w-md relative z-10"
      >
        <Panel className="rounded-2xl p-7 sm:p-9" glow beam>
          <div className="flex items-center gap-3.5 mb-6">
            <motion.div
              initial={{ rotate: -12, scale: 0.85 }}
              animate={{ rotate: 0, scale: 1 }}
              transition={{ duration: 0.6, ease: EASE_OUT_EXPO }}
              className="w-12 h-12 rounded-xl bg-gradient-to-br from-[#d4af6a]/22 to-[#9e7b3e]/12 border border-[#d4af6a]/45 flex items-center justify-center text-[#edd9b0] shadow-[0_0_32px_rgba(212,175,106,0.2)]"
            >
              <Cpu className="w-6 h-6" aria-hidden="true" />
            </motion.div>
            <div>
              <div className="text-[10px] tracking-[0.3em] text-[#d4af6a] uppercase font-mono-tech">AUTONOMOUS ENTERPRISE OS</div>
              <h1 className="text-xl font-display font-semibold tracking-wide text-white hud-glow">ATLAS GLOBAL TECHNOLOGIES</h1>
            </div>
          </div>

          <div className="border-l-2 border-[#d4af6a]/60 pl-3.5 mb-6">
            <p className="text-xs text-slate-400 leading-relaxed">
              {configured === null
                ? 'Verifying CEO authorization...'
                : configured
                  ? 'CEO authorization required. All sensitive agent actions are gated by your explicit approval.'
                  : 'First-run setup: create the CEO credentials. Passwords are salted and hashed with PBKDF2-SHA256.'}
            </p>
          </div>

          <form onSubmit={submit} className="space-y-4">
            <Field label="CEO Username">
              <input className={inputCls} value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" required />
            </Field>
            <Field label={configured === false ? 'Create CEO Password' : 'Password'} hint={configured === false ? 'Minimum 12 characters. Use a strong, unique password — it is not recoverable.' : undefined}>
              <input className={inputCls} type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete={configured === false ? 'new-password' : 'current-password'} minLength={configured === false ? 12 : 1} required />
            </Field>
            {error && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2"
              >
                {error}
              </motion.div>
            )}
            <Button type="submit" variant="primary" disabled={busy || configured === null} className="w-full py-2.5 text-xs">
              {configured === false ? <ShieldCheck className="w-4 h-4" aria-hidden="true" /> : <Lock className="w-4 h-4" aria-hidden="true" />}
              {configured === false ? 'INITIALISE CEO ACCESS' : 'AUTHENTICATE AS CEO'}
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Button>
          </form>

          <div className="mt-6 pt-4 border-t border-white/10 flex items-center justify-between text-[10px] font-mono-tech text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              SESSION: SECURE / HTTPONLY
            </span>
            <span>v2.0</span>
          </div>
        </Panel>
      </motion.div>
    </div>
  )
}
