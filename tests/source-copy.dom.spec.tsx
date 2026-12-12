import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  A2uiBlockSourceCopy,
  A2uiSurfaceSourceCopy,
  A2uiTurnCopyActions,
} from '../src/client/runtime/SourceCopyActions.tsx'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const activeRoots: Array<{ readonly container: HTMLDivElement; readonly root: Root }> = []

function mount(element: ReactElement): HTMLDivElement {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => {
    root.render(element)
  })
  activeRoots.push({ container, root })
  return container
}

afterEach(() => {
  while (activeRoots.length > 0) {
    const item = activeRoots.pop()
    if (item) {
      act(() => {
        item.root.unmount()
      })
      item.container.remove()
    }
  }
  vi.unstubAllGlobals()
})

interface FixtureNode {
  readonly kind: string
  readonly id?: string | undefined
  readonly anchorSeq: number
  readonly location?: { readonly turn?: { readonly turn?: number } } | undefined
  readonly data: unknown
}

function snapshotOf(nodes: readonly FixtureNode[]) {
  return { nodes: { values: () => nodes.values() } }
}

function argsView(ui: string | undefined, complete = true) {
  return {
    text: (key: string) => (key === 'ui' ? ui : undefined),
    complete: () => complete,
  }
}

function renderCallNode(
  turn: number,
  callId: string,
  ui: string,
  anchorSeq: number,
  seq: number,
): FixtureNode {
  return {
    kind: 'tool-call',
    anchorSeq,
    location: { turn: { turn } },
    data: {
      root: {
        kind: 'tool-result',
        callId,
        name: 'a2ui_render',
        seq,
        args: argsView(ui),
      },
    },
  }
}

function surfaceFixture(callId: string, turn: number, surfaceIds: readonly string[], seq: number) {
  return {
    kind: 'a2ui-surface',
    id: callId,
    anchorSeq: seq,
    location: { turn: { turn } },
    data: { callId, seq, surfaceIds, placement: 'answer' },
  }
}

function answerFixture(turn: number, text: string, anchorSeq: number): FixtureNode {
  return {
    kind: 'assistant-step',
    anchorSeq,
    location: { turn: { turn } },
    data: {
      turn,
      blocks: [
        { kind: 'text', text },
        { kind: 'tool-call', callId: 'c1', name: 'bash', argsRaw: '{"command":"ls"}' },
      ],
    },
  }
}

function stubClipboard() {
  const writeText = vi.fn(() => Promise.resolve())
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  return writeText
}

describe('A2UI source copy buttons', () => {
  it('renders the block button with an icon and hides it without a settled source', () => {
    const withSource = mount(<A2uiBlockSourceCopy args={argsView('surface("s")\nroot = Stat()')} />)
    const button = withSource.querySelector('[data-a2ui-copy-source]')
    expect(button?.textContent).toContain('复制 A2UI 原始')
    expect(button?.querySelector('svg')).not.toBeNull()

    expect(mount(<A2uiBlockSourceCopy args={undefined} />).innerHTML).toBe('')
    expect(mount(<A2uiBlockSourceCopy args={argsView('surface("s")', false)} />).innerHTML).toBe('')
  })

  it('renders the turn actions only when the turn rendered an a2ui block', () => {
    const snapshot = snapshotOf([
      surfaceFixture('c1', 2, ['sales'], 5),
      renderCallNode(2, 'c1', 'surface("sales")\nroot = Stat()', 1, 5),
      answerFixture(2, '最终回答', 6),
    ])
    const container = mount(<A2uiTurnCopyActions snapshot={snapshot} turn={2} />)
    expect(container.textContent).toContain('复制 A2UI 原始')
    expect(container.textContent).toContain('复制全文 + A2UI 原始')

    expect(mount(<A2uiTurnCopyActions snapshot={snapshot} turn={3} />).innerHTML).toBe('')
    expect(mount(<A2uiTurnCopyActions snapshot={undefined} turn={2} />).innerHTML).toBe('')
  })

  it('numbers block buttons when one reply rendered several cards', () => {
    const snapshot = snapshotOf([
      surfaceFixture('c1', 4, ['sales'], 5),
      renderCallNode(4, 'c1', 'surface("sales")', 1, 5),
      surfaceFixture('c2', 4, ['chart'], 7),
      renderCallNode(4, 'c2', 'surface("chart")', 2, 7),
    ])
    const container = mount(<A2uiTurnCopyActions snapshot={snapshot} turn={4} />)
    const labels = [...container.querySelectorAll('[data-a2ui-copy-source]')].map(
      (node) => node.textContent ?? '',
    )
    expect(labels).toEqual(['复制 A2UI 原始 #1', '复制 A2UI 原始 #2', '复制全文 + A2UI 原始'])
  })

  it('copies the full turn payload and flips the label to 已复制', async () => {
    const writeText = stubClipboard()
    const snapshot = snapshotOf([
      surfaceFixture('c1', 2, ['sales'], 5),
      renderCallNode(2, 'c1', 'surface("sales")\nroot = Stat()', 1, 5),
      answerFixture(2, '最终回答', 6),
    ])
    const container = mount(<A2uiTurnCopyActions snapshot={snapshot} turn={2} />)
    const buttons = [...container.querySelectorAll('[data-a2ui-copy-source]')]
    const full = buttons[buttons.length - 1]
    await act(async () => {
      full?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(writeText).toHaveBeenCalledWith(
      '最终回答\n\n#1 · surface: sales\nsurface("sales")\nroot = Stat()',
    )
    expect(full?.textContent).toContain('已复制')
  })

  it('resolves the newest source for the dock surfaces', () => {
    const snapshot = snapshotOf([
      surfaceFixture('c1', 1, ['dock'], 4),
      renderCallNode(1, 'c1', 'surface("dock")\nroot = Text()', 1, 4),
      surfaceFixture('c2', 2, ['dock'], 8),
      renderCallNode(2, 'c2', 'surface("dock")\nroot = Stat()', 2, 8),
    ])
    const container = mount(
      <A2uiSurfaceSourceCopy snapshot={snapshot} surfaceIds={new Set(['dock'])} />,
    )
    expect(container.textContent).toContain('复制 A2UI 原始')
    expect(
      mount(<A2uiSurfaceSourceCopy snapshot={snapshot} surfaceIds={new Set(['other'])} />)
        .innerHTML,
    ).toBe('')
  })
})
