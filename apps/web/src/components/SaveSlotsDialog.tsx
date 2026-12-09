import { useEffect, useId, useRef, useState } from 'react'
import { COMPLETED_ENDING_FLAG } from '@modern-mota/core'
import type { SaveSlot } from '@modern-mota/render'
import '../styles/leave-dialog.css'

interface Props {
  mode: 'save' | 'load'
  slots: readonly (SaveSlot | null)[]
  onSelect: (id: number, expected?: SaveSlot | null) => boolean
  onClose: () => void
}

function floorLabel(id: string) {
  const match = /^(MT|JX)(\d+)$/.exec(id)
  if (id === 'Dark1' || id === 'Dark2') return '黑暗地带'
  if (id === 'MT0') return '主塔入口'
  if (match) return `${match[1] === 'MT' ? '主塔' : '镜塔'} ${match[2]} 层`
  return id
}

function slotSummary(slot: SaveSlot) {
  const date = new Date(slot.timestamp)
  const time =
    slot.timestamp > 0 && Number.isFinite(date.getTime())
      ? date.toLocaleString('zh-CN', { hour12: false })
      : '时间未知'
  const ending = slot.data.flags[COMPLETED_ENDING_FLAG]
  return `${floorLabel(slot.floorId)} · ${time}${typeof ending === 'string' && ending ? ' · 已通关' : ''}`
}

export function SaveSlotsDialog({ mode, slots, onSelect, onClose }: Props) {
  const titleId = useId()
  const descriptionId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const [pending, setPending] = useState<{ id: number; slot: SaveSlot } | null>(null)
  const [error, setError] = useState(false)
  const cancelOverwrite = useRef<HTMLButtonElement>(null)
  const isSave = mode === 'save'

  useEffect(() => {
    const node = dialog.current
    node?.showModal()
    return () => {
      if (node?.open) node.close()
    }
  }, [])

  useEffect(() => {
    if (pending) cancelOverwrite.current?.focus()
  }, [pending])

  const choose = (id: number, previous?: SaveSlot | null) => {
    setError(false)
    if (isSave && previous) {
      setPending({ id, slot: previous })
    } else if (!onSelect(id, previous)) {
      setError(true)
    }
  }

  return (
    <dialog
      ref={dialog}
      className="leave-dialog save-slots-dialog"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      <h2 id={titleId}>{isSave ? '选择存档位' : '读取存档'}</h2>
      <p id={descriptionId}>
        {isSave
          ? '最多保留 3 个手动存档。选空档直接保存，覆盖旧档需确认。'
          : '选择要继续的存档。本浏览器内的进度不会被修改。'}
      </p>
      <div className="save-slots-list">
        {!pending &&
          slots.map((slot, id) => (
            <button
              key={id}
              type="button"
              aria-label={`存档 ${id + 1}`}
              aria-describedby={`${descriptionId}-slot-${id}`}
              disabled={!isSave && !slot}
              onClick={() => choose(id, slot)}
            >
              <strong>存档 {id + 1}</strong>
              <small id={`${descriptionId}-slot-${id}`}>
                {slot ? slotSummary(slot) : '空存档'}
              </small>
            </button>
          ))}
      </div>
      {pending && (
        <div className="save-slots-warning">
          <p role="status">
            确认覆盖存档 {pending.id + 1}？原档：{slotSummary(pending.slot)}
          </p>
          <div className="leave-dialog__actions">
            <button
              type="button"
              onClick={() => {
                if (!onSelect(pending.id, pending.slot)) {
                  setPending(null)
                  setError(true)
                }
              }}
            >
              确认覆盖存档 {pending.id + 1}
            </button>
            <button
              ref={cancelOverwrite}
              type="button"
              onClick={() => {
                setPending(null)
                setError(false)
              }}
            >
              取消覆盖
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert">
          {isSave
            ? '没有保存成功。请确认存档状态后再试，游戏进度仍在。'
            : '该存档已无法读取，请重新选择。'}
        </p>
      )}
      <div className="leave-dialog__actions">
        <button type="button" onClick={onClose} autoFocus>
          关闭
        </button>
      </div>
    </dialog>
  )
}
