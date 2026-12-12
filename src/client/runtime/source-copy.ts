import { RENDER_TOOL } from '../../shared/constants.ts'

const A2UI_SURFACE_NODE_KIND = 'a2ui-surface'
const ASSISTANT_NODE_KINDS = new Set<string>(['assistant-step', 'assistant'])
const MAX_BLOCK_DEPTH = 12
const DEFAULT_SURFACE_ID = 'default'

export interface SourceCopyNode {
  readonly kind: string
  readonly id?: string | undefined
  readonly anchorSeq: number
  readonly location?: { readonly turn?: { readonly turn?: number } | undefined } | undefined
  readonly data: unknown
}

export interface SourceCopySnapshot {
  readonly nodes: { values(): Iterable<SourceCopyNode> }
}

export interface SourceBlock {
  readonly callId: string
  readonly seq: number
  readonly surfaceId: string
  readonly surfaceIds: readonly string[]
  readonly ui: string
}

interface SurfaceIndexEntry {
  readonly seq: number
  readonly surfaceIds: readonly string[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string' && item !== '')
}

export function readSettledSourceUi(args: unknown): string | null {
  if (!isRecord(args)) return null
  const textReader = (args as { readonly text?: unknown }).text
  if (typeof textReader !== 'function') return null
  const completeReader = (args as { readonly complete?: unknown }).complete
  if (typeof completeReader === 'function' && completeReader.call(args, 'ui') === false) return null
  const value = (args as { readonly text: (key: string) => unknown }).text('ui')
  if (typeof value !== 'string') return null
  return value.trim() === '' ? null : value
}

function collectSurfaceIndex(snapshot: SourceCopySnapshot): Map<string, SurfaceIndexEntry> {
  const index = new Map<string, SurfaceIndexEntry>()
  for (const node of snapshot.nodes.values()) {
    if (node.kind !== A2UI_SURFACE_NODE_KIND) continue
    const data = node.data
    if (!isRecord(data)) continue
    const callId = typeof data.callId === 'string' ? data.callId : node.id
    if (typeof callId !== 'string' || callId === '') continue
    index.set(callId, {
      seq: typeof data.seq === 'number' ? data.seq : node.anchorSeq,
      surfaceIds: readStringArray(data.surfaceIds),
    })
  }
  return index
}

function walkToolBlocks(
  root: unknown,
  depth: number,
  visit: (block: Record<string, unknown>, blockSeq: number) => void,
): void {
  if (!isRecord(root) || depth > MAX_BLOCK_DEPTH) return
  const rawSeq = root.seq
  visit(root, typeof rawSeq === 'number' ? rawSeq : 0)
  const subCalls = root.subCalls
  if (!Array.isArray(subCalls)) return
  for (const subCall of subCalls) {
    walkToolBlocks(subCall, depth + 1, visit)
  }
}

function settledRenderBlock(
  block: Record<string, unknown>,
  blockSeq: number,
  index: Map<string, SurfaceIndexEntry>,
): SourceBlock | null {
  if (block.kind !== 'tool-result' || block.isError === true || block.name !== RENDER_TOOL) {
    return null
  }
  const callId = typeof block.callId === 'string' ? block.callId : ''
  if (callId === '') return null
  const ui = readSettledSourceUi(block.args)
  if (ui === null) return null
  const surface = index.get(callId)
  const surfaceIds = surface?.surfaceIds ?? []
  return {
    callId,
    seq: surface?.seq ?? blockSeq,
    surfaceId: surfaceIds[0] ?? DEFAULT_SURFACE_ID,
    surfaceIds,
    ui,
  }
}

const settledBlocksCache = new WeakMap<SourceCopySnapshot, readonly SettledRenderEntry[]>()
const turnBlocksCache = new WeakMap<SourceCopySnapshot, Map<number, readonly SourceBlock[]>>()
const answerTextCache = new WeakMap<SourceCopySnapshot, Map<number, string>>()

interface SettledRenderEntry {
  readonly turn: number
  readonly block: SourceBlock
}

function settledRenderEntries(snapshot: SourceCopySnapshot): readonly SettledRenderEntry[] {
  const cached = settledBlocksCache.get(snapshot)
  if (cached !== undefined) return cached
  const computed = collectSettledRenderBlocks(snapshot)
  settledBlocksCache.set(snapshot, computed)
  return computed
}

function collectSettledRenderBlocks(snapshot: SourceCopySnapshot): SettledRenderEntry[] {
  const index = collectSurfaceIndex(snapshot)
  const collected: SettledRenderEntry[] = []
  for (const node of snapshot.nodes.values()) {
    if (node.kind !== 'tool-call') continue
    const turn = node.location?.turn?.turn
    if (typeof turn !== 'number') continue
    const root = isRecord(node.data) ? node.data.root : undefined
    walkToolBlocks(root, 0, (block, blockSeq) => {
      const settled = settledRenderBlock(block, blockSeq, index)
      if (settled !== null) collected.push({ turn, block: settled })
    })
  }
  return collected
}

function sortBlocks<T extends { readonly block: SourceBlock }>(
  entries: readonly T[],
): SourceBlock[] {
  return [...entries]
    .sort((left, right) => left.block.seq - right.block.seq)
    .map((entry) => entry.block)
}

export function collectTurnSourceBlocks(
  snapshot: SourceCopySnapshot | undefined,
  turn: number,
): readonly SourceBlock[] {
  if (snapshot === undefined) return []
  const cachedTurn = turnBlocksCache.get(snapshot)
  const hit = cachedTurn?.get(turn)
  if (hit !== undefined) return hit
  const seen = new Map<string, SettledRenderEntry>()
  for (const entry of settledRenderEntries(snapshot)) {
    if (entry.turn !== turn) continue
    if (seen.has(entry.block.callId)) continue
    seen.set(entry.block.callId, entry)
  }
  const blocks = sortBlocks([...seen.values()])
  const target = cachedTurn ?? new Map<number, readonly SourceBlock[]>()
  target.set(turn, blocks)
  turnBlocksCache.set(snapshot, target)
  return blocks
}

export function resolveSurfaceSourceBlock(
  snapshot: SourceCopySnapshot | undefined,
  surfaceId: string,
  turn?: number,
): SourceBlock | null {
  if (snapshot === undefined || surfaceId === '') return null
  const matching = settledRenderEntries(snapshot).filter((entry) =>
    entry.block.surfaceIds.includes(surfaceId),
  )
  if (matching.length === 0) return null
  const scoped = turn === undefined ? matching : matching.filter((entry) => entry.turn === turn)
  const sorted = sortBlocks(scoped.length > 0 ? scoped : matching)
  return sorted.at(-1) ?? null
}

export function collectTurnAnswerText(
  snapshot: SourceCopySnapshot | undefined,
  turn: number,
): string {
  if (snapshot === undefined) return ''
  const cachedAnswer = answerTextCache.get(snapshot)
  const hit = cachedAnswer?.get(turn)
  if (hit !== undefined) return hit
  let latestSeq = Number.NEGATIVE_INFINITY
  let latestText = ''
  for (const node of snapshot.nodes.values()) {
    if (!ASSISTANT_NODE_KINDS.has(node.kind)) continue
    const data = node.data
    if (!isRecord(data) || data.turn !== turn) continue
    const blocks = Array.isArray(data.blocks) ? data.blocks : []
    const text = blocks
      .filter(isRecord)
      .flatMap((block) =>
        block.kind === 'text' && typeof block.text === 'string' ? [block.text] : [],
      )
      .map((part) => part.trim())
      .filter((part) => part !== '')
      .join('\n\n')
    if (text === '') continue
    if (node.anchorSeq >= latestSeq) {
      latestSeq = node.anchorSeq
      latestText = text
    }
  }
  const target = cachedAnswer ?? new Map<number, string>()
  target.set(turn, latestText)
  answerTextCache.set(snapshot, target)
  return latestText
}

export function formatTurnCopyPayload(answer: string, blocks: readonly SourceBlock[]): string {
  const parts: string[] = []
  const body = answer.trim()
  if (body !== '') parts.push(body)
  for (let index = 0; index < blocks.length; index += 1) {
    const block = blocks[index]
    if (block === undefined) continue
    parts.push(`#${index + 1} · surface: ${block.surfaceId}\n${block.ui.trim()}`)
  }
  return parts.join('\n\n')
}
