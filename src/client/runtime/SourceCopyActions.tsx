import { memo, useCallback, useMemo } from 'react'
import { copyTextToClipboard, useTransientFlag } from '../dom-hooks.ts'
import { useRuntimeMessages } from '../i18n.ts'
import { DshCopyIcon } from '../ui/primitives.tsx'
import css from './SourceCopyActions.module.css'
import {
  collectTurnAnswerText,
  collectTurnSourceBlocks,
  formatTurnCopyPayload,
  resolveSurfaceSourceBlock,
  type SourceCopySnapshot,
} from './source-copy.ts'

const COPIED_RESET_MS = 2000
const COPY_ICON_13 = <DshCopyIcon size={13} />

interface CopyButtonProps {
  readonly label: string
  readonly text: string
}

const CopyButton = memo(function CopyButton({ label, text }: CopyButtonProps) {
  const msg = useRuntimeMessages()
  const [copied, flashCopied] = useTransientFlag(COPIED_RESET_MS)
  const handleCopy = useCallback(() => {
    copyTextToClipboard(text, flashCopied)
  }, [text, flashCopied])
  return (
    <button
      type="button"
      className={css.btn}
      data-a2ui-copy-source=""
      onClick={handleCopy}
      title={copied ? msg.copied : label}
    >
      <span className={css.btnIcon} aria-hidden="true">
        {COPY_ICON_13}
      </span>
      <span className={css.btnLabel}>{copied ? msg.copied : label}</span>
    </button>
  )
})

export interface SurfaceSourceCopyProps {
  readonly snapshot?: SourceCopySnapshot | undefined
  readonly surfaceId: string
  readonly turn?: number | undefined
}

export const A2uiSurfaceSourceCopy = memo(function A2uiSurfaceSourceCopy({
  snapshot,
  surfaceId,
  turn,
}: SurfaceSourceCopyProps) {
  const msg = useRuntimeMessages()
  const block = useMemo(
    () => resolveSurfaceSourceBlock(snapshot, surfaceId, turn),
    [snapshot, surfaceId, turn],
  )
  if (block === null) return null
  return (
    <div className={css.root} data-a2ui-block-copy={surfaceId}>
      <div className={css.bar}>
        <CopyButton label={msg.copyA2uiSource} text={block.ui} />
      </div>
    </div>
  )
})

export interface TurnSourceCopyProps {
  readonly snapshot?: SourceCopySnapshot | undefined
  readonly turn: number
}

export const A2uiTurnSourceCopy = memo(function A2uiTurnSourceCopy({
  snapshot,
  turn,
}: TurnSourceCopyProps) {
  const msg = useRuntimeMessages()
  const blocks = useMemo(() => collectTurnSourceBlocks(snapshot, turn), [snapshot, turn])
  const payload = useMemo(
    () =>
      blocks.length === 0
        ? ''
        : formatTurnCopyPayload(collectTurnAnswerText(snapshot, turn), blocks),
    [blocks, snapshot, turn],
  )
  if (blocks.length === 0) return null
  return (
    <div className={css.root} data-a2ui-turn-copy="">
      <div className={css.bar}>
        <CopyButton label={msg.copyTurnA2ui} text={payload} />
      </div>
    </div>
  )
})
