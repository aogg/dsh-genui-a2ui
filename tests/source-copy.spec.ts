import { describe, expect, it } from 'vitest'
import {
  collectTurnAnswerText,
  collectTurnSourceBlocks,
  formatTurnCopyPayload,
  readSettledSourceUi,
  resolveSurfaceSourceBlock,
  type SourceCopySnapshot,
} from '../src/client/runtime/source-copy.ts'

interface FixtureNode {
  readonly kind: string
  readonly id?: string | undefined
  readonly anchorSeq: number
  readonly location?: { readonly turn?: { readonly turn?: number } } | undefined
  readonly data: unknown
}

function snapshotOf(nodes: readonly FixtureNode[]): SourceCopySnapshot {
  return { nodes: { values: () => nodes.values() } }
}

function argsView(fields: Record<string, string>, complete = true) {
  return {
    text: (key: string) => fields[key],
    complete: () => complete,
  }
}

function toolCallNode(turn: number, block: Record<string, unknown>, anchorSeq = 1): FixtureNode {
  return {
    kind: 'tool-call',
    anchorSeq,
    location: { turn: { turn } },
    data: { root: block },
  }
}

function renderResult(callId: string, ui: string | undefined, extra: Record<string, unknown> = {}) {
  return {
    kind: 'tool-result',
    callId,
    name: 'a2ui_render',
    seq: 1,
    args: argsView(ui === undefined ? {} : { ui }),
    ...extra,
  }
}

function surfaceNode(
  callId: string,
  turn: number,
  surfaceIds: readonly string[],
  seq: number,
): FixtureNode {
  return {
    kind: 'a2ui-surface',
    id: callId,
    anchorSeq: seq,
    location: { turn: { turn } },
    data: { callId, seq, surfaceIds, placement: 'answer' },
  }
}

describe('readSettledSourceUi', () => {
  it('returns the raw ui source only once the field is complete', () => {
    expect(readSettledSourceUi(argsView({ ui: 'surface("s")' }))).toBe('surface("s")')
    expect(readSettledSourceUi(argsView({ ui: 'surface("s")' }, false))).toBeNull()
  })

  it('rejects missing, blank, and unreadable argument views', () => {
    expect(readSettledSourceUi(undefined)).toBeNull()
    expect(readSettledSourceUi({})).toBeNull()
    expect(readSettledSourceUi(argsView({ ui: '   ' }))).toBeNull()
    expect(readSettledSourceUi({ text: () => 42 })).toBeNull()
  })
})

describe('collectTurnSourceBlocks', () => {
  it('pairs each settled render call with its surface id and source text', () => {
    const snapshot = snapshotOf([
      surfaceNode('call_a', 3, ['sales'], 12),
      toolCallNode(3, renderResult('call_a', 'surface("sales")\nroot = Column()'), 2),
    ])
    expect(collectTurnSourceBlocks(snapshot, 3)).toEqual([
      {
        callId: 'call_a',
        seq: 12,
        surfaceId: 'sales',
        surfaceIds: ['sales'],
        ui: 'surface("sales")\nroot = Column()',
      },
    ])
  })

  it('falls back to the default surface id and keeps arrival order', () => {
    const snapshot = snapshotOf([
      toolCallNode(3, renderResult('call_b', 'surface("b")\nroot = Text()')),
      toolCallNode(3, renderResult('call_c', 'surface("c")\nroot = Text()')),
      surfaceNode('call_b', 3, [], 5),
      surfaceNode('call_c', 3, ['chart_b'], 9),
    ])
    expect(collectTurnSourceBlocks(snapshot, 3).map((block) => block.surfaceId)).toEqual([
      'default',
      'chart_b',
    ])
  })

  it('ignores other turns, failed calls, and history without sources', () => {
    const snapshot = snapshotOf([
      toolCallNode(2, renderResult('call_old_turn', 'surface("x")')),
      toolCallNode(3, renderResult('call_error', 'surface("e")', { isError: true })),
      toolCallNode(3, renderResult('call_no_source', undefined)),
      surfaceNode('call_no_source', 3, ['trimmed'], 4),
    ])
    expect(collectTurnSourceBlocks(snapshot, 3)).toEqual([])
    expect(collectTurnSourceBlocks(undefined, 3)).toEqual([])
  })

  it('collects nested programmatic dispatches', () => {
    const snapshot = snapshotOf([
      toolCallNode(
        4,
        {
          kind: 'tool-result',
          callId: 'parent',
          name: 'run_code',
          seq: 1,
          args: argsView({}),
          subCalls: [renderResult('call_nested', 'surface("nested")\nroot = Text()', { seq: 2 })],
        },
        3,
      ),
      surfaceNode('call_nested', 4, ['nested'], 11),
    ])
    expect(collectTurnSourceBlocks(snapshot, 4).map((block) => block.callId)).toEqual([
      'call_nested',
    ])
  })
})

describe('resolveSurfaceSourceBlock', () => {
  it('picks the newest block touching one surface id', () => {
    const snapshot = snapshotOf([
      surfaceNode('call_1', 1, ['dock'], 4),
      toolCallNode(1, renderResult('call_1', 'surface("dock")\nroot = Text()')),
      surfaceNode('call_2', 2, ['dock'], 8),
      toolCallNode(2, renderResult('call_2', 'surface("dock")\nroot = Stat()')),
    ])
    expect(resolveSurfaceSourceBlock(snapshot, 'dock')?.callId).toBe('call_2')
    expect(resolveSurfaceSourceBlock(snapshot, 'missing')).toBeNull()
    expect(resolveSurfaceSourceBlock(snapshot, '')).toBeNull()
  })

  it('prefers the block rendered in the requested turn before newer updates', () => {
    const snapshot = snapshotOf([
      surfaceNode('call_1', 1, ['shared'], 4),
      toolCallNode(1, renderResult('call_1', 'surface("shared")\nroot = Text()')),
      surfaceNode('call_2', 2, ['shared'], 8),
      toolCallNode(2, renderResult('call_2', 'surface("shared")\nroot = Stat()')),
    ])
    expect(resolveSurfaceSourceBlock(snapshot, 'shared', 1)?.callId).toBe('call_1')
    expect(resolveSurfaceSourceBlock(snapshot, 'shared', 2)?.callId).toBe('call_2')
    expect(resolveSurfaceSourceBlock(snapshot, 'shared', 9)?.callId).toBe('call_2')
  })

  it('resolves each surface of one reply to its own block', () => {
    const snapshot = snapshotOf([
      surfaceNode('call_a', 3, ['sales'], 5),
      toolCallNode(3, renderResult('call_a', 'surface("sales")')),
      surfaceNode('call_b', 3, ['chart'], 7),
      toolCallNode(3, renderResult('call_b', 'surface("chart")')),
    ])
    expect(resolveSurfaceSourceBlock(snapshot, 'sales', 3)?.ui).toBe('surface("sales")')
    expect(resolveSurfaceSourceBlock(snapshot, 'chart', 3)?.ui).toBe('surface("chart")')
  })
})

describe('collectTurnAnswerText', () => {
  it('keeps only assistant text blocks and drops tool output', () => {
    const snapshot = snapshotOf([
      {
        kind: 'assistant-step',
        anchorSeq: 10,
        location: { turn: { turn: 5 } },
        data: {
          turn: 5,
          blocks: [
            { kind: 'reasoning', text: 'internal chain' },
            { kind: 'text', text: '第一段' },
            { kind: 'tool-call', callId: 'c1', name: 'bash', argsRaw: '{"command":"ls"}' },
            { kind: 'text', text: '第二段' },
            {
              kind: 'other',
              block: { kind: 'command-output', text: 'STDOUT should never appear' },
            },
          ],
        },
      },
    ])
    expect(collectTurnAnswerText(snapshot, 5)).toBe('第一段\n\n第二段')
  })

  it('uses the latest non-empty assistant of the turn', () => {
    const snapshot = snapshotOf([
      {
        kind: 'assistant-step',
        anchorSeq: 3,
        location: { turn: { turn: 6 } },
        data: { turn: 6, blocks: [{ kind: 'text', text: '先查一下' }] },
      },
      {
        kind: 'assistant-step',
        anchorSeq: 9,
        location: { turn: { turn: 6 } },
        data: { turn: 6, blocks: [{ kind: 'text', text: '最终结论' }] },
      },
      {
        kind: 'assistant-step',
        anchorSeq: 7,
        location: { turn: { turn: 7 } },
        data: { turn: 7, blocks: [{ kind: 'text', text: '别的一轮' }] },
      },
    ])
    expect(collectTurnAnswerText(snapshot, 6)).toBe('最终结论')
    expect(collectTurnAnswerText(undefined, 6)).toBe('')
  })
})

describe('formatTurnCopyPayload', () => {
  it('numbers blocks with their surface id and keeps a blank line between entries', () => {
    const payload = formatTurnCopyPayload('回答正文', [
      { callId: 'a', seq: 1, surfaceId: 'sales', surfaceIds: ['sales'], ui: 'surface("sales")' },
      { callId: 'b', seq: 2, surfaceId: 'default', surfaceIds: [], ui: 'surface("b")' },
    ])
    expect(payload).toBe(
      [
        '回答正文',
        '#1 · surface: sales\nsurface("sales")',
        '#2 · surface: default\nsurface("b")',
      ].join('\n\n'),
    )
  })

  it('still copies block sources when the answer body is unavailable', () => {
    const payload = formatTurnCopyPayload('   ', [
      { callId: 'a', seq: 1, surfaceId: 'one', surfaceIds: ['one'], ui: 'root = Text()' },
    ])
    expect(payload).toBe('#1 · surface: one\nroot = Text()')
    expect(formatTurnCopyPayload('only text', [])).toBe('only text')
  })
})
