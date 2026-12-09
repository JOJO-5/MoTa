import { useEffect, useId, useRef, useState } from 'react'
import { COMPLETED_ENDING_FLAG } from '@modern-mota/core'
import type { SaveSlot } from '@modern-mota/render'
import '../styles/leave-dialog.css'

export type RunAssist = 'money' | 'keys' | 'exp'

interface Props {
  mode: 'save' | 'load'
  slots: readonly (SaveSlot | null)[]
  onSelect: (id: number, expected?: SaveSlot | null) => boolean
  onClose: () => void
  onGrantAssist?: (resource: RunAssist) => boolean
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

export function SaveSlotsDialog({ mode, slots, onSelect, onClose, onGrantAssist }: Props) {
  const titleId = useId()
  const descriptionId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const [pending, setPending] = useState<{ id: number; slot: SaveSlot } | null>(null)
  const [error, setError] = useState(false)
  const [assistance, setAssistance] = useState(false)
  const [assistNotice, setAssistNotice] = useState<{ text: string; count: number } | null>(null)
  const titleClicks = useRef({ count: 0, startedAt: 0 })
  const assistClose = useRef<HTMLButtonElement>(null)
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

  useEffect(() => {
    if (assistance) assistClose.current?.focus()
  }, [assistance])

  const unlockAssistance = () => {
    if (!onGrantAssist || pending) return
    const now = Date.now()
    const clicks = titleClicks.current
    if (now - clicks.startedAt > 5000) {
      clicks.startedAt = now
      clicks.count = 0
    }
    if (++clicks.count < 7) return
    clicks.count = 0
    setAssistNotice(null)
    setAssistance(true)
  }

  const grant = (resource: RunAssist, label: string) => {
    const ok = onGrantAssist?.(resource)
    setAssistNotice((previous) => ({
      text: ok
        ? `已领取：${label}。手动保存后才会写入选定存档。`
        : '当前不能领取，请结束对话或战斗后再试。',
      count: (previous?.count ?? 0) + 1,
    }))
  }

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
      {assistance ? (
        <>
          <h2 id={titleId}>隐藏补给</h2>
          <p id={descriptionId}>只补给当前冒险，不改攻防、难度或楼层进度，也不会自动保存。</p>
          <div className="leave-dialog__actions">
            <button type="button" onClick={() => grant('money', '100 金币')}>
              金币 +100
            </button>
            <button type="button" onClick={() => grant('keys', '黄、蓝、红、绿钥匙各 3 把')}>
              四色钥匙各 +3
            </button>
            <button type="button" onClick={() => grant('exp', '100 经验')}>
              经验 +100
            </button>
            <button type="button" ref={assistClose} onClick={onClose}>
              返回游戏
            </button>
          </div>
          {assistNotice && (
            <p key={assistNotice.count} role="status">
              {assistNotice.text}
            </p>
          )}
        </>
      ) : (
        <>
          <h2
            id={titleId}
            className={onGrantAssist ? 'save-slots-title' : undefined}
            onClick={onGrantAssist ? unlockAssistance : undefined}
          >
            {isSave ? '选择存档位' : '读取存档'}
          </h2>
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
        </>
      )}
    </dialog>
  )
}
