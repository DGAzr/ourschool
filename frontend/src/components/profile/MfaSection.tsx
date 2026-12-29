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

import React, { useEffect, useState } from 'react'
import { ShieldCheck, ShieldOff, Copy, Check } from 'lucide-react'

import { mfaApi, MfaSetup, MfaStatus } from '../../services/mfa'
import { getErrorMessage } from '../../services/api'
import OtpInput from '../ui/OtpInput'

const FIELD =
  'w-full bg-field-bg border border-field-border rounded-field px-3 py-2 text-[13.5px] text-ink focus:outline-none focus:ring-2 focus:ring-accent/30 focus:border-accent placeholder:text-faintest'
const PRIMARY =
  'h-[34px] px-4 rounded-field bg-btn-primary-bg text-btn-primary-fg text-[13.5px] font-semibold hover:opacity-90 disabled:opacity-50 transition-opacity inline-flex items-center gap-2'
const GHOST =
  'h-[32px] px-3 rounded-field text-[13px] font-semibold text-muted border border-line hover:text-ink hover:bg-track transition-colors'

type Mode = 'idle' | 'enrolling' | 'disabling' | 'regenerating'

/** Recovery codes, shown once in a copyable block after enroll/regenerate. */
const RecoveryCodes: React.FC<{ codes: string[]; onDone: () => void }> = ({
  codes,
  onDone,
}) => {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(codes.join('\n'))
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* clipboard unavailable; the codes are visible to copy by hand */
    }
  }
  return (
    <div className="space-y-3">
      <div className="bg-warn-bg text-warn-fg border border-warn-fg/20 rounded-field px-4 py-3 text-[13px]">
        Save these recovery codes somewhere safe. Each works once if you lose your
        authenticator. <strong>They won't be shown again.</strong>
      </div>
      <div className="grid grid-cols-2 gap-2 font-mono text-[13px] text-ink bg-panel-2 border border-line rounded-field p-4">
        {codes.map((c) => (
          <span key={c}>{c}</span>
        ))}
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={copy} className={GHOST}>
          {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
          {copied ? 'Copied' : 'Copy codes'}
        </button>
        <button type="button" onClick={onDone} className={PRIMARY}>
          Done
        </button>
      </div>
    </div>
  )
}

/**
 * Self-service TOTP two-factor: enroll (QR + confirm), view recovery-code
 * count, regenerate codes, and disable. Rendered on the profile page and
 * hidden during guided (parent-run) student sessions, mirroring the server.
 */
const MfaSection: React.FC = () => {
  const [status, setStatus] = useState<MfaStatus | null>(null)
  const [mode, setMode] = useState<Mode>('idle')
  const [setup, setSetup] = useState<MfaSetup | null>(null)
  const [code, setCode] = useState('')
  const [reauth, setReauth] = useState('')
  const [codes, setCodes] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    mfaApi
      .getStatus()
      .then((s) => live && setStatus(s))
      .catch(() => live && setError('Could not load two-factor status.'))
    return () => {
      live = false
    }
  }, [])

  const reset = () => {
    setMode('idle')
    setSetup(null)
    setCode('')
    setReauth('')
    setError(null)
  }

  const beginEnroll = async () => {
    setError(null)
    setBusy(true)
    try {
      setSetup(await mfaApi.setup())
      setMode('enrolling')
    } catch (err) {
      setError(getErrorMessage(err, 'Could not start setup.'))
    } finally {
      setBusy(false)
    }
  }

  const activate = async (submitCode?: string) => {
    const entered = (submitCode ?? code).trim()
    if (busy || !entered) return
    setError(null)
    setBusy(true)
    try {
      const result = await mfaApi.activate(entered)
      setCodes(result.recovery_codes)
      setStatus({ mfa_enabled: true, recovery_codes_remaining: result.recovery_codes.length })
      reset()
    } catch (err) {
      setError(getErrorMessage(err, 'That code did not match. Try again.'))
      setCode('')
    } finally {
      setBusy(false)
    }
  }

  const confirmEnroll = (e: React.FormEvent) => {
    e.preventDefault()
    void activate()
  }

  // Disable and regenerate both re-confirm the owner; the server accepts a
  // password or a live code, so the one field is sent as either.
  const submitReauth = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setBusy(true)
    const proof = { password: reauth.trim(), code: reauth.trim() }
    try {
      if (mode === 'disabling') {
        await mfaApi.disable(proof)
        setStatus({ mfa_enabled: false, recovery_codes_remaining: 0 })
        reset()
      } else {
        const result = await mfaApi.regenerateRecoveryCodes(proof)
        setCodes(result.recovery_codes)
        setStatus((s) =>
          s ? { ...s, recovery_codes_remaining: result.recovery_codes.length } : s
        )
        reset()
      }
    } catch (err) {
      setError(getErrorMessage(err, 'Could not verify. Check your entry and try again.'))
    } finally {
      setBusy(false)
    }
  }

  const enabled = status?.mfa_enabled === true

  return (
    <div className="bg-panel border border-line rounded-card p-6">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-[15px] font-semibold text-ink flex items-center gap-2">
          {enabled ? (
            <ShieldCheck className="w-4 h-4 text-pos-fg" />
          ) : (
            <ShieldOff className="w-4 h-4 text-faint" />
          )}
          Two-factor authentication
        </h2>
        {status && mode === 'idle' && !codes && (
          enabled ? (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => { setError(null); setMode('regenerating') }}
                className={GHOST}
              >
                Recovery codes
              </button>
              <button
                type="button"
                onClick={() => { setError(null); setMode('disabling') }}
                className={GHOST + ' text-neg-fg'}
              >
                Disable
              </button>
            </div>
          ) : (
            <button type="button" onClick={beginEnroll} disabled={busy} className={PRIMARY}>
              Enable
            </button>
          )
        )}
      </div>

      {error && (
        <div role="alert" className="mb-4 bg-neg-bg text-neg-fg px-4 py-3 rounded-field text-[13px]">
          {error}
        </div>
      )}

      {codes ? (
        <RecoveryCodes codes={codes} onDone={() => setCodes(null)} />
      ) : mode === 'enrolling' && setup ? (
        <form onSubmit={confirmEnroll} className="space-y-4">
          <p className="text-[13px] text-muted">
            Scan this with an authenticator app (Google Authenticator, Authy, 1Password…),
            then enter the 6-digit code it shows.
          </p>
          <div className="flex flex-col sm:flex-row gap-4 items-start">
            <div
              className="w-[160px] h-[160px] bg-white rounded-field p-2 flex-shrink-0 [&_svg]:w-full [&_svg]:h-full"
              /* Trusted: SVG is generated server-side by segno from the otpauth URI. */
              dangerouslySetInnerHTML={{ __html: setup.qr_svg }}
            />
            <div className="flex-1 min-w-0 space-y-2">
              <p className="text-[12px] text-faint uppercase tracking-wide font-semibold">
                Or enter this key manually
              </p>
              <code className="block break-all font-mono text-[12.5px] text-ink bg-panel-2 border border-line rounded-field px-3 py-2">
                {setup.secret}
              </code>
            </div>
          </div>
          <div>
            <span className="block text-[12px] font-semibold text-muted uppercase tracking-wide mb-1.5">
              Verification code
            </span>
            <OtpInput
              value={code}
              onChange={setCode}
              disabled={busy}
              onComplete={(filled) => void activate(filled)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={reset} className="h-[34px] px-4 text-[13px] font-semibold text-muted hover:text-ink">
              Cancel
            </button>
            <button type="submit" disabled={busy || !code.trim()} className={PRIMARY}>
              Verify and enable
            </button>
          </div>
        </form>
      ) : mode === 'disabling' || mode === 'regenerating' ? (
        <form onSubmit={submitReauth} className="space-y-4">
          <p className="text-[13px] text-muted">
            {mode === 'disabling'
              ? 'Confirm your password or a current authenticator code to turn off two-factor authentication.'
              : 'Confirm your password or a current authenticator code to generate a new set of recovery codes. Your old codes will stop working.'}
          </p>
          <div>
            <label htmlFor="mfa-reauth" className="block text-[12px] font-semibold text-muted uppercase tracking-wide mb-1.5">
              Password or authenticator code
            </label>
            <input
              id="mfa-reauth"
              type="password"
              autoComplete="current-password"
              value={reauth}
              onChange={(e) => setReauth(e.target.value)}
              className={FIELD + ' max-w-[260px]'}
              required
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={reset} className="h-[34px] px-4 text-[13px] font-semibold text-muted hover:text-ink">
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || !reauth.trim()}
              className={PRIMARY + (mode === 'disabling' ? ' !bg-neg-fg' : '')}
            >
              {mode === 'disabling' ? 'Disable' : 'Generate new codes'}
            </button>
          </div>
        </form>
      ) : (
        <p className="text-[13px] text-muted">
          {enabled
            ? `On. ${status?.recovery_codes_remaining ?? 0} recovery code${status?.recovery_codes_remaining === 1 ? '' : 's'} remaining.`
            : 'Add a second step at sign-in using an authenticator app. Recommended for accounts that can manage the school.'}
        </p>
      )}
    </div>
  )
}

export default MfaSection
