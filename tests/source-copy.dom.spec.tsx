import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SurfaceGroupView } from '../src/client/runtime/SurfaceView.tsx'
import {
  A2uiSurfaceSourceCopy,
  A2uiTurnSourceCopy,
} from '../src/client/runtime/SourceCopyActions.tsx'
import { SurfaceSessions } from '../src/host/generator.ts'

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

function argsView(ui: string) {
  return {
    text: (key: string) => (key === 'ui' ? ui : undefined),
    complete: () => true,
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

function twoCardSnapshot() {
  return snapshotOf([
    surfaceFixture('c1', 2, ['sales'], 5),
    renderCallNode(2, 'c1', 'surface("sales")\nroot = Stat()', 1, 5),
    surfaceFixture('c2', 2, ['chart'], 7),
    renderCallNode(2, 'c2', 'surface("chart")\nroot = Chart()', 2, 7),
    answerFixture(2, '最终回答', 8),
  ])
}

function stubClipboard() {
  const writeText = vi.fn(() => Promise.resolve())
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  return writeText
}

describe('A2UI source copy entry points', () => {
  it('renders one block button per rendered surface inside the surface boundary', () => {
    const sessions = new SurfaceSessions()
    const messages = [
      ...sessions.compile('dom-copy', 'surface("sales")\nroot = Card(Text("销售"))'),
      ...sessions.compile('dom-copy', 'surface("chart")\nroot = Card(Text("图表"))'),
    ]
    const snapshot = twoCardSnapshot()
    const container = mount(
      <SurfaceGroupView
        messages={messages}
        visibleSurfaceIds={new Set(['sales', 'chart'])}
        title={null}
        renderSurfaceFooter={(surfaceId) => (
          <A2uiSurfaceSourceCopy snapshot={snapshot} surfaceId={surfaceId} turn={2} />
        )}
      />,
    )

    const footers = [...container.querySelectorAll('[data-a2ui-block-copy]')]
    expect(footers).toHaveLength(2)
    expect(footers.map((node) => node.getAttribute('data-a2ui-block-copy'))).toEqual([
      'sales',
      'chart',
    ])
    for (const footer of footers) {
      const card = footer.closest('[data-surface-id]')
      expect(card).not.toBeNull()
      expect(card?.contains(footer)).toBe(true)
      expect(footer.querySelectorAll('[data-a2ui-copy-source]')).toHaveLength(1)
      expect(footer.textContent).toContain('复制 A2UI 原始')
      expect(footer.textContent).not.toContain('#')
    }
  })

  it('copies the source of the surface that owns the clicked card', async () => {
    const writeText = stubClipboard()
    const sessions = new SurfaceSessions()
    const messages = [
      ...sessions.compile('dom-copy', 'surface("sales")\nroot = Card(Text("销售"))'),
      ...sessions.compile('dom-copy', 'surface("chart")\nroot = Card(Text("图表"))'),
    ]
    const container = mount(
      <SurfaceGroupView
        messages={messages}
        visibleSurfaceIds={new Set(['sales', 'chart'])}
        title={null}
        renderSurfaceFooter={(surfaceId) => (
          <A2uiSurfaceSourceCopy snapshot={twoCardSnapshot()} surfaceId={surfaceId} turn={2} />
        )}
      />,
    )

    const chartButton = container.querySelector(
      '[data-a2ui-block-copy="chart"] [data-a2ui-copy-source]',
    )
    await act(async () => {
      chartButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(writeText).toHaveBeenCalledWith('surface("chart")\nroot = Chart()')
    expect(chartButton?.textContent).toContain('已复制')
  })

  it('hides the block button when the surface has no settled source', () => {
    const sessions = new SurfaceSessions()
    const messages = sessions.compile('dom-copy', 'surface("sales")\nroot = Card(Text("销售"))')
    const container = mount(
      <SurfaceGroupView
        messages={messages}
        visibleSurfaceIds={new Set(['sales'])}
        title={null}
        renderSurfaceFooter={(surfaceId) => (
          <A2uiSurfaceSourceCopy snapshot={twoCardSnapshot()} surfaceId={`${surfaceId}-missing`} />
        )}
      />,
    )
    expect(container.querySelectorAll('[data-a2ui-block-copy]')).toHaveLength(0)
    expect(container.querySelector('[data-surface-id="sales"]')).not.toBeNull()
  })

  it('keeps a single button in the turn footer strip', async () => {
    const writeText = stubClipboard()
    const container = mount(<A2uiTurnSourceCopy snapshot={twoCardSnapshot()} turn={2} />)
    const buttons = [...container.querySelectorAll('[data-a2ui-copy-source]')]
    expect(buttons).toHaveLength(1)
    expect(buttons[0]?.textContent).toContain('复制全文 + A2UI 原始')
    expect(container.querySelectorAll('[data-a2ui-block-copy]')).toHaveLength(0)
    await act(async () => {
      buttons[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(writeText).toHaveBeenCalledWith(
      [
        '最终回答',
        '#1 · surface: sales\nsurface("sales")\nroot = Stat()',
        '#2 · surface: chart\nsurface("chart")\nroot = Chart()',
      ].join('\n\n'),
    )
  })

  it('renders no turn footer when the turn rendered no a2ui block', () => {
    const container = mount(<A2uiTurnSourceCopy snapshot={twoCardSnapshot()} turn={9} />)
    expect(container.innerHTML).toBe('')
    expect(mount(<A2uiTurnSourceCopy snapshot={undefined} turn={2} />).innerHTML).toBe('')
  })
})
