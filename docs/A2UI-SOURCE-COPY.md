# A2UI Source Copy (`dsh-genui-a2ui` 0.5.x)

Two copy entry points expose the original A2UI Express source of a rendered card, plus one
turn-level copy that pairs the assistant answer with every card source.

## 1. Card level — `复制 A2UI 原始`

- One button inside every rendered A2UI card, at the card's own bottom edge: each answer card
  below the reply, the inline card inside the tool drawer, and each card in the dock panel.
- A reply that renders several cards gets one button per card, each copying only that card's
  source.
- Copies the exact `ui` program that produced that card (the A2UI Express text), never the
  compiled JSON messages.
- Hidden whenever the source is not fully available: streaming arguments, failed calls,
  `a2ui_ask` prompts, and history loaded from a session whose `tool/call` record is outside the
  loaded window.

## 2. Turn level — `复制全文 + A2UI 原始`

- One single button below the last A2UI card of a reply, and only when that reply rendered at
  least one card. It never repeats the per-card buttons.
- Payload layout:

```text
<assistant final answer markdown>

#1 · surface: <surfaceId>
<card 1 source>

#2 · surface: <surfaceId>
<card 2 source>
```

- Numbering starts at 1 in render order; blocks are separated by one blank line.
- `surfaceId` is the first surface id of that card; a card without a surface id uses `default`.
- The answer body is omitted (block sources only) when no assistant text is available.

## Excluded content

- User messages, tool call records, tool result bodies, command output, and tool error text are
  never copied, at either entry point.
- Internal reasoning is not part of the answer body.

## Interaction

- Each button switches to `已复制` / `Copied` for two seconds after a successful clipboard write.
- Buttons keep an icon, never wrap to one character per line, and wrap as a group inside the
  306 px card width.

---

# 中文摘要

- 卡片级入口「复制 A2UI 原始」：每张渲染出来的 A2UI 卡片在自己的边界内、紧贴卡片底部各有一个
  按钮（回复下方每张卡、工具抽屉内嵌卡、底部常驻工作台每张卡），一轮多张卡就每张各一个，
  各自复制生成该卡片的 A2UI Express 原文；流式未完成、调用失败、`a2ui_ask`、
  以及历史会话里 `tool/call` 已不在加载窗口内时该卡按钮直接隐藏，绝不复制半截内容。
- 整轮入口「复制全文 + A2UI 原始」：回复最后一张卡片下方只有这一个按钮（不再重复块按钮），
  且该轮至少渲染过一张卡片；内容为本轮助手最终回答正文 + 本轮每张卡片原文，按出现顺序
  `#1 · surface: <id>` 编号，块之间空一行，没有 surfaceId 时用 `default`。
- 排除项：用户消息、工具调用记录、命令输出、工具报错、内部推理，两个入口都不会复制。
- 交互：复制成功按钮显示「已复制」两秒；按钮带图标、不逐字竖排，306px 下整行换行。
