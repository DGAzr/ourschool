import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Login from './Login'

const mocks = vi.hoisted(() => ({ login: vi.fn(), navigate: vi.fn() }))

vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ login: mocks.login }) }))
vi.mock('react-router-dom', async (orig) => ({
  ...(await orig<typeof import('react-router-dom')>()),
  useNavigate: () => mocks.navigate,
  useLocation: () => ({ state: null }),
}))
vi.mock('../config/env', () => ({ config: { api: { baseUrl: '/api' } } }))

const reply = (ok: boolean, body: unknown) =>
  Promise.resolve({ ok, json: () => Promise.resolve(body) } as Response)

const session = { user: { id: 1, username: 'admin' }, is_guided: false, generation: 0, expires_at: null }

beforeEach(() => {
  vi.clearAllMocks()
  global.fetch = vi.fn()
})
afterEach(() => vi.restoreAllMocks())

const fillCredentials = async () => {
  await userEvent.type(screen.getByLabelText('Username'), 'admin')
  await userEvent.type(screen.getByLabelText('Password'), 'pw')
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
}

// Type one digit per OTP box; the last digit auto-submits via onComplete.
const enterCode = async (digits: string) => {
  const boxes = screen.getAllByRole('textbox')
  for (let i = 0; i < digits.length; i++) await userEvent.type(boxes[i], digits[i])
}

it('signs in directly when the account has no MFA', async () => {
  ;(global.fetch as ReturnType<typeof vi.fn>).mockReturnValueOnce(
    reply(true, { access_token: 'tok', session })
  )
  render(<Login />)
  await fillCredentials()
  expect(mocks.login).toHaveBeenCalledWith('tok', session.user, session)
  expect(mocks.navigate).toHaveBeenCalledWith('/', { replace: true })
})

it('asks for a code when MFA is required, then completes the login', async () => {
  const fetchMock = global.fetch as ReturnType<typeof vi.fn>
  fetchMock
    .mockReturnValueOnce(reply(true, { mfa_required: true, mfa_token: 'chal' }))
    .mockReturnValueOnce(reply(true, { access_token: 'tok', session }))
  render(<Login />)
  await fillCredentials()

  // No session yet — the second step is shown instead.
  expect(mocks.login).not.toHaveBeenCalled()
  expect(screen.getByText('Two-factor verification')).toBeInTheDocument()

  // Filling the last box auto-submits — no Verify click needed.
  await enterCode('123456')

  const { waitFor } = await import('@testing-library/react')
  await waitFor(() => expect(mocks.login).toHaveBeenCalledWith('tok', session.user, session))
  const secondCall = fetchMock.mock.calls[1]
  expect(secondCall[0]).toBe('/api/auth/login/mfa')
  expect(JSON.parse(secondCall[1].body)).toEqual({ mfa_token: 'chal', code: '123456' })
})

it('shows an error and stays on the code step when the code is wrong', async () => {
  const fetchMock = global.fetch as ReturnType<typeof vi.fn>
  fetchMock
    .mockReturnValueOnce(reply(true, { mfa_required: true, mfa_token: 'chal' }))
    .mockReturnValueOnce(reply(false, { detail: 'Incorrect or expired verification code.' }))
  render(<Login />)
  await fillCredentials()
  await enterCode('000000')

  expect(await screen.findByRole('alert')).toHaveTextContent(/Incorrect or expired/)
  expect(screen.getByText('Two-factor verification')).toBeInTheDocument()
  expect(mocks.login).not.toHaveBeenCalled()
})

it('switches to a free-text field for recovery codes', async () => {
  const fetchMock = global.fetch as ReturnType<typeof vi.fn>
  fetchMock
    .mockReturnValueOnce(reply(true, { mfa_required: true, mfa_token: 'chal' }))
    .mockReturnValueOnce(reply(true, { access_token: 'tok', session }))
  render(<Login />)
  await fillCredentials()

  await userEvent.click(screen.getByRole('button', { name: /use a recovery code/i }))
  await userEvent.type(screen.getByLabelText('Recovery code'), '3f9a2-7c1b4')
  await userEvent.click(screen.getByRole('button', { name: 'Verify' }))

  const secondCall = fetchMock.mock.calls[1]
  expect(JSON.parse(secondCall[1].body)).toEqual({ mfa_token: 'chal', code: '3f9a2-7c1b4' })
})
