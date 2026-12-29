/*
 * OurSchool - Homeschool Management System
 * Copyright (C) 2025 Dustan Ashley
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

import React, { useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { Eye, EyeOff, GraduationCap, ShieldCheck } from 'lucide-react'
import { config } from '../config/env'
import { SessionState } from '../types/session'
import OtpInput from '../components/ui/OtpInput'

const Login: React.FC = () => {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState('')
  // When set, the password step passed and TOTP is required: the second step
  // exchanges this short-lived challenge token plus a code for a session.
  const [mfaToken, setMfaToken] = useState<string | null>(null)
  const [code, setCode] = useState('')
  // Recovery codes aren't 6 digits, so switch to a plain field for them.
  const [recoveryMode, setRecoveryMode] = useState(false)

  const { login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()

  const complete = (data: { access_token: string; session: SessionState }) => {
    login(data.access_token, data.session.user, data.session)
    navigate('/', { replace: true })
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsLoading(true)
    setError('')

    try {
      const formData = new FormData()
      formData.append('username', username)
      formData.append('password', password)

      const response = await fetch(`${config.api.baseUrl}/auth/login`, {
        method: 'POST',
        body: formData,
      })
      const data = await response.json()

      if (!response.ok) {
        setError(data.detail || 'Login failed')
        return
      }
      if (data.mfa_required) {
        setMfaToken(data.mfa_token)
        setError('')
      } else {
        complete(data)
      }
    } catch {
      setError('Network error. Please try again.')
    } finally {
      setIsLoading(false)
    }
  }

  const submitMfa = async (submitCode?: string) => {
    const entered = (submitCode ?? code).trim()
    if (isLoading || !entered) return
    setIsLoading(true)
    setError('')

    try {
      const response = await fetch(`${config.api.baseUrl}/auth/login/mfa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mfa_token: mfaToken, code: entered }),
      })
      const data = await response.json()
      if (!response.ok) {
        setError(data.detail || 'Verification failed')
        setCode('')
        return
      }
      complete(data)
    } catch {
      setError('Network error. Please try again.')
    } finally {
      setIsLoading(false)
    }
  }

  const handleVerify = (e: React.FormEvent) => {
    e.preventDefault()
    void submitMfa()
  }

  const cancelMfa = () => {
    setMfaToken(null)
    setCode('')
    setPassword('')
    setError('')
    setRecoveryMode(false)
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-bg px-4">
      <div className="w-full max-w-[360px]">
        {/* Wordmark */}
        <div className="flex flex-col items-center mb-8">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center text-btn-primary-fg mb-4"
            style={{ background: 'var(--btn-primary-bg)' }}
          >
            <GraduationCap size={22} />
          </div>
          <h1 className="text-[22px] font-semibold text-ink tracking-[-0.02em]">Sign in to OurSchool</h1>
          <p className="mt-1 text-[13px] text-muted">Homeschool Management System</p>
        </div>

        {location.state?.message && !mfaToken && <p role="status" className="mb-4 text-sm text-muted">{location.state.message}</p>}

        {mfaToken ? (
          <form onSubmit={handleVerify} className="space-y-4">
            <div className="flex flex-col items-center text-center gap-1.5 mb-1">
              <ShieldCheck size={20} className="text-accent" />
              <h2 className="text-[15px] font-semibold text-ink">Two-factor verification</h2>
              <p className="text-[13px] text-muted">
                {recoveryMode
                  ? 'Enter one of your recovery codes.'
                  : 'Enter the 6-digit code from your authenticator app.'}
              </p>
            </div>
            {error && (
              <div role="alert" className="px-4 py-3 rounded-card text-[13px] text-neg-fg bg-neg-bg border border-neg-fg/20">
                {error}
              </div>
            )}
            {recoveryMode ? (
              <div>
                <label htmlFor="login-recovery-code" className="block text-[11px] font-semibold text-faint uppercase tracking-[.06em] mb-1.5">
                  Recovery code
                </label>
                <input
                  id="login-recovery-code"
                  name="recovery-code"
                  type="text"
                  autoComplete="one-time-code"
                  autoFocus
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="xxxxx-xxxxx"
                  className="w-full bg-field-bg border border-field-border text-ink text-[15px] text-center font-mono rounded-field px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-accent/30 focus:border-accent transition-colors placeholder:text-faintest"
                />
              </div>
            ) : (
              <div className="flex justify-center">
                <OtpInput
                  value={code}
                  onChange={setCode}
                  autoFocus
                  disabled={isLoading}
                  onComplete={(filled) => void submitMfa(filled)}
                />
              </div>
            )}
            <button
              type="submit"
              disabled={isLoading || !code.trim()}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-field text-[13.5px] font-semibold bg-btn-primary-bg text-btn-primary-fg hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed transition-opacity mt-2"
            >
              {isLoading ? <Spinner /> : 'Verify'}
            </button>
            <button
              type="button"
              onClick={() => { setRecoveryMode((m) => !m); setCode(''); setError('') }}
              className="w-full text-[13px] text-muted hover:text-ink transition-colors"
            >
              {recoveryMode ? 'Use your authenticator app instead' : "I don't have my authenticator — use a recovery code"}
            </button>
            <button
              type="button"
              onClick={cancelMfa}
              className="w-full text-[13px] text-faint hover:text-ink transition-colors"
            >
              Back to sign in
            </button>
          </form>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div role="alert" className="px-4 py-3 rounded-card text-[13px] text-neg-fg bg-neg-bg border border-neg-fg/20">
                {error}
              </div>
            )}

            <div>
              <label htmlFor="login-username" className="block text-[11px] font-semibold text-faint uppercase tracking-[.06em] mb-1.5">
                Username
              </label>
              <input
                id="login-username"
                name="username"
                type="text"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter your username"
                className="w-full bg-field-bg border border-field-border text-ink text-[13.5px] rounded-field px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-accent/30 focus:border-accent transition-colors placeholder:text-faintest"
              />
            </div>

            <div>
              <label htmlFor="login-password" className="block text-[11px] font-semibold text-faint uppercase tracking-[.06em] mb-1.5">
                Password
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full bg-field-bg border border-field-border text-ink text-[13.5px] rounded-field px-3 py-2.5 pr-10 focus:outline-none focus:ring-2 focus:ring-accent/30 focus:border-accent transition-colors placeholder:text-faintest"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-faint hover:text-muted"
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-field text-[13.5px] font-semibold bg-btn-primary-bg text-btn-primary-fg hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed transition-opacity mt-2"
            >
              {isLoading ? <Spinner /> : 'Sign in'}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}

const Spinner: React.FC = () => (
  <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
  </svg>
)

export default Login
