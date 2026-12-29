import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import MfaSection from './MfaSection'

const mocks = vi.hoisted(() => ({
  getStatus: vi.fn(),
  setup: vi.fn(),
  activate: vi.fn(),
  disable: vi.fn(),
  regenerate: vi.fn(),
}))

vi.mock('../../services/mfa', () => ({
  mfaApi: {
    getStatus: mocks.getStatus,
    setup: mocks.setup,
    activate: mocks.activate,
    disable: mocks.disable,
    regenerateRecoveryCodes: mocks.regenerate,
  },
}))

beforeEach(() => {
  vi.clearAllMocks()
  mocks.getStatus.mockResolvedValue({ mfa_enabled: false, recovery_codes_remaining: 0 })
  mocks.setup.mockResolvedValue({
    secret: 'ABCD1234',
    otpauth_uri: 'otpauth://totp/OurSchool:admin?secret=ABCD1234',
    qr_svg: '<svg data-testid="qr"></svg>',
  })
  mocks.activate.mockResolvedValue({ recovery_codes: ['aaaa-bbbb', 'cccc-dddd'] })
})

it('walks through enroll: setup QR, confirm code, then shows recovery codes once', async () => {
  render(<MfaSection />)
  await userEvent.click(await screen.findByRole('button', { name: 'Enable' }))

  // QR and manual key are shown.
  expect(await screen.findByText('ABCD1234')).toBeInTheDocument()

  // One digit per box; the sixth auto-submits.
  const boxes = screen.getAllByRole('textbox')
  for (let i = 0; i < 6; i++) await userEvent.type(boxes[i], String(i + 1))

  expect(mocks.activate).toHaveBeenCalledWith('123456')
  expect(await screen.findByText('aaaa-bbbb')).toBeInTheDocument()
  expect(screen.getByText('cccc-dddd')).toBeInTheDocument()
})

it('surfaces an activation error without enabling', async () => {
  mocks.activate.mockRejectedValueOnce({ response: { data: { detail: 'bad code' } } })
  render(<MfaSection />)
  await userEvent.click(await screen.findByRole('button', { name: 'Enable' }))
  const boxes = await screen.findAllByRole('textbox')
  for (let i = 0; i < 6; i++) await userEvent.type(boxes[i], '0')
  expect(await screen.findByRole('alert')).toBeInTheDocument()
  expect(screen.queryByText('aaaa-bbbb')).not.toBeInTheDocument()
})

it('offers disable + recovery actions when already enabled, and sends re-auth', async () => {
  mocks.getStatus.mockResolvedValue({ mfa_enabled: true, recovery_codes_remaining: 7 })
  mocks.disable.mockResolvedValue(null)
  render(<MfaSection />)

  expect(await screen.findByText(/7 recovery codes remaining/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Disable' }))
  await userEvent.type(
    screen.getByLabelText('Password or authenticator code'),
    'mypassword'
  )
  await userEvent.click(screen.getByRole('button', { name: 'Disable' }))

  await waitFor(() =>
    expect(mocks.disable).toHaveBeenCalledWith({ password: 'mypassword', code: 'mypassword' })
  )
  expect(await screen.findByText(/Add a second step at sign-in/)).toBeInTheDocument()
})
