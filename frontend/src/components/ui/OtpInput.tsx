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

import React, { useRef } from 'react'

interface OtpInputProps {
  value: string
  onChange: (value: string) => void
  /** Number of digit boxes (default 6). */
  length?: number
  autoFocus?: boolean
  disabled?: boolean
  /** Fired once the last box is filled — e.g. to auto-submit. */
  onComplete?: (value: string) => void
  ariaLabel?: string
}

/**
 * Segmented one-time-code input: one digit per box with auto-advance,
 * backspace-to-previous, arrow navigation, paste, and authenticator autofill
 * (a full code dropped into any box is distributed across the boxes). The
 * value is the single source of truth — a plain digit string.
 */
const OtpInput: React.FC<OtpInputProps> = ({
  value,
  onChange,
  length = 6,
  autoFocus,
  disabled,
  onComplete,
  ariaLabel = 'Verification code',
}) => {
  const refs = useRef<Array<HTMLInputElement | null>>([])

  const boxes = (v: string) => Array.from({ length }, (_, i) => v[i] ?? '')

  const focus = (i: number) => {
    const el = refs.current[Math.max(0, Math.min(length - 1, i))]
    el?.focus()
    el?.select()
  }

  const commit = (next: string) => {
    const clean = next.replace(/\D/g, '').slice(0, length)
    onChange(clean)
    if (clean.length === length) onComplete?.(clean)
  }

  const fillFrom = (start: number, digits: string) => {
    const chars = boxes(value)
    const incoming = digits.replace(/\D/g, '').split('')
    for (let k = 0; k < incoming.length && start + k < length; k++) {
      chars[start + k] = incoming[k]
    }
    commit(chars.join(''))
    focus(Math.min(start + incoming.length, length - 1))
  }

  const handleChange = (i: number, raw: string) => {
    const digits = raw.replace(/\D/g, '')
    if (!digits) {
      // The box was cleared (e.g. Delete).
      const chars = boxes(value)
      chars[i] = ''
      commit(chars.join(''))
      return
    }
    // A full code pasted or autofilled into one box spreads across the boxes.
    if (digits.length >= length) {
      commit(digits.slice(0, length))
      focus(length - 1)
      return
    }
    if (digits.length > 1) {
      fillFrom(i, digits)
      return
    }
    const chars = boxes(value)
    chars[i] = digits
    commit(chars.join(''))
    if (i < length - 1) focus(i + 1)
  }

  const handleKeyDown = (i: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      e.preventDefault()
      const chars = boxes(value)
      if (chars[i]) {
        chars[i] = ''
        commit(chars.join(''))
      } else if (i > 0) {
        chars[i - 1] = ''
        commit(chars.join(''))
        focus(i - 1)
      }
    } else if (e.key === 'ArrowLeft' && i > 0) {
      e.preventDefault()
      focus(i - 1)
    } else if (e.key === 'ArrowRight' && i < length - 1) {
      e.preventDefault()
      focus(i + 1)
    }
  }

  const handlePaste = (i: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault()
    fillFrom(i, e.clipboardData.getData('text'))
  }

  return (
    <div role="group" aria-label={ariaLabel} className="flex items-center gap-2">
      {Array.from({ length }, (_, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el
          }}
          type="text"
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          aria-label={`Digit ${i + 1}`}
          disabled={disabled}
          autoFocus={autoFocus && i === 0}
          value={value[i] ?? ''}
          onChange={(e) => handleChange(i, e.target.value)}
          onKeyDown={(e) => handleKeyDown(i, e)}
          onPaste={(e) => handlePaste(i, e)}
          onFocus={(e) => e.target.select()}
          className="w-11 h-12 sm:w-12 text-center text-[18px] font-semibold rounded-field border border-field-border bg-field-bg text-ink focus:outline-none focus:ring-2 focus:ring-accent/30 focus:border-accent transition-colors disabled:opacity-50"
        />
      ))}
    </div>
  )
}

export default OtpInput
