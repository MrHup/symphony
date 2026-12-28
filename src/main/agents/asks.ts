// Permission prompts and questions of one agent, shown in its Telegram chat with buttons. The same
// prompt stays open in Symphony's window; the first answer wins, and the chat message then says
// what was decided.
import { randomBytes } from 'node:crypto'
import type { ApprovalDecision, AskQuestion, TranscriptItem } from '@shared/types'
import { escapeHtml } from './format'
import type { TgButton } from './telegram'

type ApprovalItem = Extract<TranscriptItem, { kind: 'approval' }>
type QuestionItem = Extract<TranscriptItem, { kind: 'question' }>

/** Longest command or input shown; a cut one says so, so nobody allows what they cannot see. */
const DETAIL_MAX = 2500
const BUTTON_MAX = 48

const DECISIONS: Record<ApprovalDecision | 'auto', string> = { allow: '✅ Allowed', always: '✅ Allowed from now on', deny: '✋ Denied', auto: '✅ Allowed' }

interface Ask {
  /** In callback data, which holds at most 64 characters: too few for the request's own id. */
  key: string
  item: ApprovalItem | QuestionItem
  html: string
  message?: number
  /** Questions are asked one at a time: how far we are, and what is ticked so far. */
  at: number
  answers: Record<string, string>
  ticked: Set<number>
}

export interface AskDeps {
  send(html: string, buttons: TgButton[][]): Promise<number>
  edit(message: number, html: string, buttons?: TgButton[][]): Promise<unknown>
  approve(requestId: string, decision: ApprovalDecision, message?: string): void
  answer(requestId: string, answers: Record<string, string>): void
}

function detail(input: Record<string, unknown>): string {
  const main = [input.command, input.file_path, input.url].find((v) => typeof v === 'string') as string | undefined
  const text = main ?? JSON.stringify(input, null, 1)
  return text.length > DETAIL_MAX ? `${text.slice(0, DETAIL_MAX)}\n… (${text.length - DETAIL_MAX} more characters: see Symphony)` : text
}

export class Asks {
  private open = new Map<string, Ask>()

  constructor(private deps: AskDeps) {}

  /** Follows a prompt of the session: shows it when it opens and closes it when it is answered. */
  async update(item: ApprovalItem | QuestionItem): Promise<void> {
    const known = this.open.get(item.id)
    if (item.resolved) {
      if (!known) return
      this.open.delete(item.id)
      const said = item.kind === 'approval' ? DECISIONS[item.resolved] : Object.values(item.resolved).filter(Boolean).map((a) => `→ ${escapeHtml(a)}`).join('\n') || 'No longer needed.'
      await this.close(known, said)
    } else if (!known) {
      const ask: Ask = { key: randomBytes(4).toString('hex'), item, html: '', at: 0, answers: {}, ticked: new Set() }
      this.open.set(item.id, ask)
      await this.show(ask)
    }
  }

  clear(): void {
    this.open.clear()
  }

  private question(ask: Ask): AskQuestion | undefined {
    return ask.item.kind === 'question' ? ask.item.questions[ask.at] : undefined
  }

  private buttons(ask: Ask): TgButton[][] {
    if (ask.item.kind === 'approval') {
      const row: TgButton[] = [{ text: 'Allow', callback_data: `${ask.key}:allow`, style: 'success' }]
      if (ask.item.canAlwaysAllow) row.push({ text: 'Always', callback_data: `${ask.key}:always` })
      return [[...row, { text: 'Deny', callback_data: `${ask.key}:deny`, style: 'danger' }]]
    }
    const q = this.question(ask)
    if (!q) return []
    const rows = q.options.map((o, i): TgButton[] => {
      const text = `${q.multiSelect ? (ask.ticked.has(i) ? '☑ ' : '☐ ') : ''}${o.label}`
      return [{ text: text.length > BUTTON_MAX ? `${text.slice(0, BUTTON_MAX - 1)}…` : text, callback_data: `${ask.key}:${ask.at}.${i}` }]
    })
    if (q.multiSelect) rows.push([{ text: 'Done', callback_data: `${ask.key}:${ask.at}.done`, style: 'primary' }])
    return rows
  }

  private async show(ask: Ask): Promise<void> {
    const { item } = ask
    if (item.kind === 'approval') {
      ask.html = [`<b>${escapeHtml(item.title || `May I use ${item.toolName}?`)}</b>`, item.description ? escapeHtml(item.description) : '', `<pre>${escapeHtml(detail(item.input))}</pre>`].filter(Boolean).join('\n')
    } else {
      const q = this.question(ask)
      if (!q) return
      const options = q.options.filter((o) => o.description).map((o) => `• <b>${escapeHtml(o.label)}</b>: ${escapeHtml(o.description!)}`)
      ask.html = [`<b>${escapeHtml(q.question)}</b>`, ...options].join('\n')
    }
    const hint = item.kind === 'approval' ? '<i>Or reply with what to do instead.</i>' : '<i>Or reply with your own answer.</i>'
    ask.message = await this.deps.send(`${ask.html}\n\n${hint}`, this.buttons(ask))
    // Answered in the window while the message was on its way.
    if (this.open.get(item.id) !== ask) await this.deps.edit(ask.message, ask.html)
  }

  private async close(ask: Ask, said: string): Promise<void> {
    if (ask.message) await this.deps.edit(ask.message, `${ask.html}\n\n${said}`)
  }

  private async answerQuestion(ask: Ask, answer: string): Promise<void> {
    const q = this.question(ask)
    if (!q || ask.item.kind !== 'question') return
    ask.answers[q.question] = answer
    if (ask.at + 1 >= ask.item.questions.length) return this.deps.answer(ask.item.id, ask.answers)
    await this.close(ask, `→ ${escapeHtml(answer)}`)
    ask.at++
    ask.ticked.clear()
    await this.show(ask)
  }

  /** A button was pressed. Returns what to flash on the phone, if anything. */
  async press(data: string): Promise<string | undefined> {
    const [key, op = ''] = data.split(':')
    const ask = [...this.open.values()].find((a) => a.key === key)
    if (!ask) return 'This was already answered.'
    if (ask.item.kind === 'approval') {
      if (op === 'allow' || op === 'always' || op === 'deny') this.deps.approve(ask.item.id, op)
      return
    }
    const [at, pick] = op.split('.')
    const q = this.question(ask)
    if (!q || Number(at) !== ask.at) return 'This was already answered.'
    if (pick === 'done') {
      if (!ask.ticked.size) return 'Pick at least one.'
      await this.answerQuestion(ask, [...ask.ticked].sort((a, b) => a - b).map((i) => q.options[i].label).join(', '))
    } else if (q.options[Number(pick)]) {
      const i = Number(pick)
      if (!q.multiSelect) return void (await this.answerQuestion(ask, q.options[i].label))
      if (!ask.ticked.delete(i)) ask.ticked.add(i)
      if (ask.message) await this.deps.edit(ask.message, ask.html, this.buttons(ask))
    }
  }

  /** A written message answers the oldest open prompt. False when none is open. */
  async reply(text: string): Promise<boolean> {
    const ask = [...this.open.values()][0]
    if (!ask) return false
    if (ask.item.kind === 'approval') this.deps.approve(ask.item.id, 'deny', text)
    else await this.answerQuestion(ask, text)
    return true
  }
}
