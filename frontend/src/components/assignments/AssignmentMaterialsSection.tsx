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
import { Paperclip } from 'lucide-react'

import { paperlessApi } from '../../services/paperless'
import { getErrorMessage } from '../../services/api'
import { Spinner, useToast } from '../ui'
import { useAuth } from '../../contexts/AuthContext'
import { usePaperlessStatus } from '../../hooks/usePaperlessStatus'
import DocumentThumb from '../materials/DocumentThumb'
import MaterialPreviewButton from '../materials/MaterialPreviewButton'
import DocumentViewerModal from '../materials/DocumentViewerModal'
import PaperlessPickerModal from '../lessons/PaperlessPickerModal'
import { kindBadge } from '../materials/materialsLogic'
import { PaperlessMaterial } from '../../types/paperless'
import { StudentAssignment } from '../../types'
import { attachedIds, combinedMaterials } from './assignmentMaterialsLogic'

interface AssignmentMaterialsSectionProps {
  /**
   * The assignment instance. Its one-off materials come from
   * `paperless_materials`; the template's permanent ones ride inside
   * `template.paperless_materials`.
   */
  assignment: StudentAssignment
  /** Classes for the section wrapper (so each host matches its own layout). */
  wrapperClassName?: string
  /** Classes for the section heading. */
  titleClassName?: string
  /** Notified after an attach/detach so the host can refresh if it wants. */
  onChanged?: () => void
}

/**
 * "Attached Documents" block: the merged template + instance Paperless
 * materials, with preview, and — for connected admins — write-through
 * attach/detach of one-off documents on this single assignment instance.
 *
 * Self-contained so it can sit wherever a teacher looks at an assignment:
 * the detail modal and the grading desk both use it, keeping attach behaviour
 * identical. Cached attachments stay visible when Paperless is disconnected;
 * only the attach/remove controls need a live connection.
 */
const AssignmentMaterialsSection: React.FC<AssignmentMaterialsSectionProps> = ({
  assignment,
  wrapperClassName,
  titleClassName,
  onChanged,
}) => {
  const { toast } = useToast()
  const { user } = useAuth()
  const { status } = usePaperlessStatus()

  // Instance (one-off) materials, seeded from the assignment and mutated
  // write-through. Reset during render when the assignment changes so no
  // stale list carries across a queue advance (matches the grading desk).
  const [state, setState] = useState<{
    id: number
    materials: PaperlessMaterial[]
  }>({ id: assignment.id, materials: assignment.paperless_materials ?? [] })
  if (state.id !== assignment.id) {
    setState({ id: assignment.id, materials: assignment.paperless_materials ?? [] })
  }
  const instanceMaterials =
    state.id === assignment.id ? state.materials : (assignment.paperless_materials ?? [])

  const [pickerOpen, setPickerOpen] = useState(false)
  const [busyDocId, setBusyDocId] = useState<number | null>(null)
  const [viewingMaterial, setViewingMaterial] =
    useState<PaperlessMaterial | null>(null)

  const isAdmin = user?.role === 'admin'
  const canEditMaterials = isAdmin && status?.connected === true
  const templateMaterials = assignment.template?.paperless_materials ?? []
  const materialRows = combinedMaterials(templateMaterials, instanceMaterials)

  if (materialRows.length === 0 && !canEditMaterials) return null

  const setInstanceMaterials = (
    update: (prev: PaperlessMaterial[]) => PaperlessMaterial[],
  ) =>
    setState((prev) => ({
      id: assignment.id,
      materials: update(prev.id === assignment.id ? prev.materials : instanceMaterials),
    }))

  const handleRemove = async (material: PaperlessMaterial) => {
    setBusyDocId(material.document_id)
    try {
      await paperlessApi.detachFromAssignment(assignment.id, material.document_id)
      setInstanceMaterials((prev) =>
        prev.filter((m) => m.document_id !== material.document_id),
      )
      toast('Material removed from this assignment')
      onChanged?.()
    } catch (err) {
      toast(getErrorMessage(err, 'Could not remove document'), 'danger')
    } finally {
      setBusyDocId(null)
    }
  }

  return (
    <>
      <div className={wrapperClassName}>
        <h3 className={titleClassName}>
          <Paperclip className="w-4 h-4 text-muted" /> Attached Documents
        </h3>
        <div className="space-y-1.5">
          {materialRows.map(({ material, fromTemplate, fromInstance }) => (
            <div
              key={material.document_id}
              className="flex items-center gap-3 px-3 py-2 bg-panel border border-line rounded-field"
            >
              <DocumentThumb
                externalId={material.external_id}
                title={material.title}
                className="w-[28px] h-[36px] flex-shrink-0"
              />
              <div className="flex-1 min-w-0">
                <p className="text-[13px] font-medium text-ink truncate">
                  {material.title}
                </p>
                <p className="font-mono text-[9.5px] text-faint tracking-wide">
                  {kindBadge(material.material_kind)}
                  {material.page_count ? ` · ${material.page_count} pp` : ''}
                  {isAdmin &&
                    ` · ${
                      fromTemplate && fromInstance
                        ? 'TEMPLATE + THIS ASSIGNMENT'
                        : fromTemplate
                          ? 'TEMPLATE'
                          : 'THIS ASSIGNMENT'
                    }`}
                </p>
              </div>
              {canEditMaterials &&
                fromInstance &&
                (busyDocId === material.document_id ? (
                  <Spinner size="sm" />
                ) : (
                  <button
                    type="button"
                    onClick={() => handleRemove(material)}
                    className="text-[12px] font-medium text-muted hover:text-danger transition-colors flex-shrink-0"
                  >
                    Remove
                  </button>
                ))}
              <MaterialPreviewButton
                material={material}
                onOpen={() => setViewingMaterial(material)}
              />
            </div>
          ))}
          {canEditMaterials && (
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="w-full py-2.5 rounded-[10px] border border-dashed border-btn-border text-[12.5px] font-semibold text-faint hover:text-ink hover:border-faint transition-colors"
            >
              ＋ Attach to this assignment
            </button>
          )}
        </div>
      </div>

      <DocumentViewerModal
        material={viewingMaterial}
        onClose={() => setViewingMaterial(null)}
      />

      {canEditMaterials && (
        <PaperlessPickerModal
          isOpen={pickerOpen}
          onClose={() => setPickerOpen(false)}
          attachedDocumentIds={attachedIds(templateMaterials, instanceMaterials)}
          subjectId={assignment.template?.subject_id}
          attachBatch={(docs) =>
            paperlessApi.attachBatch(
              'student-assignments',
              assignment.id,
              docs.map((d) => d.id),
            )
          }
          attach={(doc) => paperlessApi.attachToAssignment(assignment.id, doc.id)}
          attachNoun="assignment"
          onAttached={(added) => {
            setInstanceMaterials((prev) => [...prev, ...added])
            onChanged?.()
          }}
        />
      )}
    </>
  )
}

export default AssignmentMaterialsSection
