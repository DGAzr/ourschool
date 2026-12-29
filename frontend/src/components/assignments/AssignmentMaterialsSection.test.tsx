import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import AssignmentMaterialsSection from './AssignmentMaterialsSection'
import type { StudentAssignment } from '../../types'
import type { PaperlessMaterial } from '../../types/paperless'

const mocks = vi.hoisted(() => ({
  detach: vi.fn(),
  attach: vi.fn(),
  attachBatch: vi.fn(),
  toast: vi.fn(),
  user: { id: 1, role: 'admin' } as { id: number; role: string },
  status: { connected: true } as { connected: boolean } | null,
}))

vi.mock('../../services/paperless', () => ({
  paperlessApi: {
    detachFromAssignment: mocks.detach,
    attachToAssignment: mocks.attach,
    attachBatch: mocks.attachBatch,
  },
}))
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: mocks.user }) }))
vi.mock('../../hooks/usePaperlessStatus', () => ({
  usePaperlessStatus: () => ({ status: mocks.status }),
}))
vi.mock('../ui', () => ({
  useToast: () => ({ toast: mocks.toast }),
  Spinner: () => <span>Spinner</span>,
}))
vi.mock('../materials/DocumentThumb', () => ({ default: () => <span>thumb</span> }))
vi.mock('../materials/MaterialPreviewButton', () => ({
  default: ({ material }: { material: PaperlessMaterial }) => (
    <span>preview-{material.document_id}</span>
  ),
}))
vi.mock('../materials/DocumentViewerModal', () => ({ default: () => null }))
// A stub picker that attaches a fixed document when its button is clicked.
vi.mock('../lessons/PaperlessPickerModal', () => ({
  default: ({
    isOpen,
    onAttached,
  }: {
    isOpen: boolean
    onAttached: (m: PaperlessMaterial[]) => void
  }) =>
    isOpen ? (
      <button
        onClick={() =>
          onAttached([
            { id: 99, document_id: 500, title: 'Picked doc', material_kind: 'worksheet' },
          ])
        }
      >
        confirm-pick
      </button>
    ) : null,
}))

const material = (over: Partial<PaperlessMaterial>): PaperlessMaterial => ({
  id: 1,
  document_id: 1,
  title: 'Doc',
  material_kind: 'worksheet',
  ...over,
})

const assignment = (over: Partial<StudentAssignment> = {}): StudentAssignment =>
  ({
    id: 7,
    paperless_materials: [],
    template: { id: 3, subject_id: 2, paperless_materials: [] },
    ...over,
  }) as unknown as StudentAssignment

beforeEach(() => {
  vi.clearAllMocks()
  mocks.user = { id: 1, role: 'admin' }
  mocks.status = { connected: true }
})

it('renders template and instance documents with their source and lets an admin attach', async () => {
  render(
    <AssignmentMaterialsSection
      assignment={assignment({
        paperless_materials: [material({ id: 2, document_id: 20, title: 'One-off' })],
        template: {
          id: 3,
          subject_id: 2,
          paperless_materials: [material({ id: 1, document_id: 10, title: 'From template' })],
        },
      } as Partial<StudentAssignment>)}
    />,
  )

  expect(screen.getByText('From template')).toBeInTheDocument()
  expect(screen.getByText('One-off')).toBeInTheDocument()
  expect(screen.getByText(/TEMPLATE/)).toBeInTheDocument()

  // Attach a document through the (stubbed) picker and see the new row.
  await userEvent.click(screen.getByRole('button', { name: /Attach to this assignment/ }))
  await userEvent.click(screen.getByRole('button', { name: 'confirm-pick' }))
  expect(await screen.findByText('Picked doc')).toBeInTheDocument()
})

it('detaches an instance document through the API', async () => {
  mocks.detach.mockResolvedValue(null)
  render(
    <AssignmentMaterialsSection
      assignment={assignment({
        paperless_materials: [material({ id: 2, document_id: 20, title: 'One-off' })],
      } as Partial<StudentAssignment>)}
    />,
  )
  await userEvent.click(screen.getByRole('button', { name: 'Remove' }))
  expect(mocks.detach).toHaveBeenCalledWith(7, 20)
  await waitFor(() => expect(screen.queryByText('One-off')).not.toBeInTheDocument())
})

it('does not offer editing when Paperless is disconnected', () => {
  mocks.status = { connected: false }
  render(
    <AssignmentMaterialsSection
      assignment={assignment({
        template: {
          id: 3,
          subject_id: 2,
          paperless_materials: [material({ id: 1, document_id: 10, title: 'From template' })],
        },
      } as Partial<StudentAssignment>)}
    />,
  )
  expect(screen.getByText('From template')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Attach to this assignment/ })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull()
})

it('renders nothing when there are no documents and editing is unavailable', () => {
  mocks.user = { id: 5, role: 'student' }
  const { container } = render(
    <AssignmentMaterialsSection assignment={assignment()} />,
  )
  expect(container).toBeEmptyDOMElement()
})
