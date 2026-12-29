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

import { api } from './api'

export interface MfaStatus {
  mfa_enabled: boolean
  recovery_codes_remaining: number
}

export interface MfaSetup {
  secret: string
  otpauth_uri: string
  qr_svg: string
}

/** Current-user TOTP enrollment. The two login steps live in the auth flow. */
export const mfaApi = {
  getStatus: (): Promise<MfaStatus> => api.get('/auth/mfa/status'),

  setup: (): Promise<MfaSetup> => api.post('/auth/mfa/setup', {}),

  activate: (code: string): Promise<{ recovery_codes: string[] }> =>
    api.post('/auth/mfa/activate', { code }),

  disable: (reauth: { password?: string; code?: string }): Promise<null> =>
    api.post('/auth/mfa/disable', reauth),

  regenerateRecoveryCodes: (reauth: {
    password?: string
    code?: string
  }): Promise<{ recovery_codes: string[] }> =>
    api.post('/auth/mfa/recovery-codes', reauth),
}
