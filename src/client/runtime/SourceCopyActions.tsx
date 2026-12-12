import { memo, useCallback, useMemo } from 'react'
import { copyTextToClipboard, useTransientFlag } from '../dom-hooks.ts'
import { useRuntimeMessages } from '../i18n.ts'
import { DshFileTypeIcon } from '../ui/primitives.tsx'
import css from './SourceCopyActions.module.css'
import {
  collectTurnAnswerText,
  collectTurnSourceBlocks,
  formatTurnCopyPayload,
  readSettledSourceUi,
  resolveSurfaceSourceBlock,
  type SourceCopySnapshot,
} from './source-copy.ts'

const COPIED_RESET_MS = 2000
const SOURCE_ICON_PATH = 'a2ui.txt'
const SOURCE_ICON_13 = <DshFileTypeIcon path={SOURCE_ICON_PATH} size={13} />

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
        {SOURCE_ICON_13}
      </span>
      <span className={css.btnLabel}>{copied ? msg.copied : label}</span>
    </button>
  )
})

export interface BlockSourceCopyProps {
  readonly args?: unknown
}

export const A2uiBlockSourceCopy = memo(function A2uiBlockSourceCopy({
  args,
}: BlockSourceCopyProps) {
  const msg = useRuntimeMessages()
  const ui = useMemo(() => readSettledSourceUi(args), [args])
  if (ui === null) return null
  return (
    <div className={css.root} data-a2ui-block-copy="">
      <div className={css.bar}>
        <CopyButton label={msg.copyA2uiSource} text={ui} />
      </div>
    </div>
  )
})

export interface TurnCopyActionsProps {
  readonly snapshot?: SourceCopySnapshot | undefined
  readonly turn: number
}

export const A2uiTurnCopyActions = memo(function A2uiTurnCopyActions({
  snapshot,
  turn,
}: TurnCopyActionsProps) {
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
        {blocks.map((block, index) => (
          <CopyButton
            key={`${block.callId}:${index}`}
            label={blocks.length > 1 ? msg.copyA2uiSourceIndexed(index + 1) : msg.copyA2uiSource}
            text={block.ui}
          />
        ))}
        <CopyButton label={msg.copyTurnA2ui} text={payload} />
      </div>
    </div>
  )
})

export interface SurfaceSourceCopyProps {
  readonly snapshot?: SourceCopySnapshot | undefined
  readonly surfaceIds: ReadonlySet<string>
}

export const A2uiSurfaceSourceCopy = memo(function A2uiSurfaceSourceCopy({
  snapshot,
  surfaceIds,
}: SurfaceSourceCopyProps) {
  const msg = useRuntimeMessages()
  const block = useMemo(
    () => resolveSurfaceSourceBlock(snapshot, surfaceIds),
    [snapshot, surfaceIds],
  )
  if (block === null) return null
  return (
    <div className={css.root} data-a2ui-block-copy="">
      <div className={css.bar}>
        <CopyButton label={msg.copyA2uiSource} text={block.ui} />
      </div>
    </div>
  )
})
