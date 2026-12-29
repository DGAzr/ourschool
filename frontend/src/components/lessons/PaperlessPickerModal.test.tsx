import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import PaperlessPickerModal from './PaperlessPickerModal'

const mocks = vi.hoisted(() => ({
  toast: vi.fn(),
  syncNow: vi.fn().mockResolvedValue({}),
  refresh: vi.fn().mockResolvedValue(undefined),
  state: { syncing: false, connected: true },
}))

vi.mock('../../hooks/usePaperlessStatus', () => ({
  usePaperlessStatus: () => ({
    status: {
      connected: mocks.state.connected,
      last_sync_at: '2020-01-01T00:00:00Z',
      last_sync_status: 'ok',
    },
    syncing: mocks.state.syncing,
    syncNow: mocks.syncNow,
  }),
}))

vi.mock('../../hooks/usePaperlessDocuments', () => ({
  usePaperlessDocuments: () => ({
    documents: [],
    total: 0,
    loading: false,
    loadingMore: false,
    hasMore: false,
    loadMore: vi.fn(),
    refresh: mocks.refresh,
  }),
}))

vi.mock('../ui', async (orig) => ({
  ...(await orig<typeof import('../ui')>()),
  useToast: () => ({ toast: mocks.toast }),
}))

const modal = () => (
  <MemoryRouter>
    <PaperlessPickerModal
      isOpen
      onClose={vi.fn()}
      attach={vi.fn()}
      onAttached={vi.fn()}
    />
  </MemoryRouter>
)
const renderModal = () => render(modal())

beforeEach(() => {
  vi.clearAllMocks()
  mocks.state = { syncing: false, connected: true }
})

it('triggers a sync from the picker and confirms it was queued', async () => {
  renderModal()
  await userEvent.click(screen.getByRole('button', { name: 'Sync Paperless now' }))
  expect(mocks.syncNow).toHaveBeenCalledOnce()
  expect(mocks.toast).toHaveBeenCalledWith(expect.stringMatching(/queued/i))
})

it('disables the trigger while a sync runs and when disconnected', () => {
  mocks.state.syncing = true
  const { rerender } = renderModal()
  expect(screen.getByRole('button', { name: 'Sync Paperless now' })).toBeDisabled()

  mocks.state = { syncing: false, connected: false }
  rerender(modal())
  expect(screen.getByRole('button', { name: 'Sync Paperless now' })).toBeDisabled()
})

it('refreshes the document grid once the teacher-started sync finishes', async () => {
  const { rerender } = renderModal()
  const rerenderWith = (syncing: boolean) => {
    mocks.state.syncing = syncing
    rerender(modal())
  }

  await userEvent.click(screen.getByRole('button', { name: 'Sync Paperless now' }))
  mocks.refresh.mockClear() // ignore any mount-time fetch bookkeeping

  rerenderWith(true) // job starts running
  expect(mocks.refresh).not.toHaveBeenCalled()

  rerenderWith(false) // job completes
  await waitFor(() => expect(mocks.refresh).toHaveBeenCalledOnce())
})

it('does not refresh on an unrelated background sync the teacher did not start', () => {
  const { rerender } = renderModal()
  mocks.refresh.mockClear()

  mocks.state.syncing = true
  rerender(modal())
  mocks.state.syncing = false
  rerender(modal())
  expect(mocks.refresh).not.toHaveBeenCalled()
})
