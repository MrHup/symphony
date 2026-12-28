// Working agents: projects with a role that wake by themselves. An agent has its own Telegram bot
// (which is what gives it a name and a chat of its own), a schedule, and a message board it shares
// with the other agents on this machine. Everything that happens to it becomes an event; events
// wait while it works and are then handed, together, to its main session, a session like any other.
//
// The parts the window shows are on the project (WorkerInfo). The bot token, the person it is
// paired with and the waiting events are in a file of their own and never leave the main process.
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import type { BoardPost, EffortLevel, GhIdentity, MainEvent, Project, SessionInfo, TranscriptItem, Wake, WakeRule, WorkerDraft, WorkerInfo, WorkerTelegram } from '@shared/types'
import { WORKER_NAME_MAX } from '@shared/types'
import { describeRule, describeTime, nextWake, ruleProblem } from '@shared/schedule'
import { home, isWindows, openSecret, samePath, sealSecret } from '../platform'
import { addReference } from '../references'
import type { SessionExtras, SessionManager } from '../sessions'
import { loadJson, saveJson } from '../store'
import { Asks } from './asks'
import { Board } from './board'
import { escapeHtml } from './format'
import { attachmentOf, DOWNLOAD_MAX, TelegramBot, TelegramError, type TgMessage, type TgUpdate, type TgUser } from './telegram'
import { agentPrompt, agentTools, NOTES_FILE, scheduleText } from './tools'

const RECORDS = 'agents.json'
const TICK_MS = 15_000
/** Missed wakes and waiting messages come this long after the start, once accounts are known. */
const START_DELAY_MS = 5000
/** Messages sent in quick succession (an album, a long text Telegram split) arrive as one turn. */
const GATHER_MS = 900
/** "Typing" shows for 5 seconds. */
const TYPING_MS = 4500
const LATE_MS = 2 * 60_000
const MAX_WAITING = 50
const MAX_WAKES = 20
const RESERVED = ['everyone', 'user', 'you']

/** Folders Symphony makes for agents (SYMPHONY_AGENTS_DIR moves them, for tests). */
const agentsDir = () => process.env.SYMPHONY_AGENTS_DIR || join(home, 'symphony-agents')

type Worker = Project & { worker: WorkerInfo }

interface AgentEvent {
  from: 'telegram' | 'schedule' | 'board' | 'user'
  text: string
  /** A few words for the session's title. */
  brief: string
  wakeId?: string
  chain?: string
}

/** What is kept privately about an agent, by project id. */
interface AgentRecord {
  /** Encrypted with the system keychain. */
  token?: string
  botId?: number
  bot?: string
  owner?: { id: number; name: string; chat: number }
  offset: number
  waiting: AgentEvent[]
}

/** What an agent is doing right now; gone after a restart. */
interface Live {
  bot?: TelegramBot
  /** In the link that pairs the bot with you. */
  code: string
  asks: Asks
  /** What started the turn now running: it decides where the reply and the prompts go. */
  origin: 'telegram' | 'event' | 'window'
  chain?: string
  /** Set while this file starts a turn, to tell it from one started in the window. */
  sending: boolean
  delivering: boolean
  timer?: NodeJS.Timeout
  typing?: NodeJS.Timeout
  /** Why the turn broke off, when Claude Code stopped without a result. */
  failure?: string
  stopping: boolean
  lastWarning?: string
  /** Sessions already seen, so only a new one can become the main session. */
  seen: Set<string>
}

export interface WorkerDeps {
  sessions: SessionManager
  projects(): Project[]
  /** Adds the project to the active workspace and tells the window. */
  add(p: Project): void
  /** The project changed: save it. */
  save(): void
  emit(e: MainEvent): void
  on(listener: (e: MainEvent) => void): () => void
  identityFor(cwd: string): Promise<{ identity?: GhIdentity; env: Record<string, string> }>
  effortFor(model: string, effort?: EffortLevel): EffortLevel | undefined
}

const stamp = (t: number) => {
  const d = new Date(t)
  return `${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '')} ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
}
const brief = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 80)
/** So the text of one event cannot pass for the start of another. */
const quote = (s: string) => s.split('\n').map((l) => `> ${l}`).join('\n')
const slug = (s: string, sep: string) => s.normalize('NFKD').replace(/[^\w\s-]/g, '').trim().toLowerCase().replace(/[\s_-]+/g, sep)
const nameOf = (u: TgUser) => [u.first_name, u.last_name].filter(Boolean).join(' ')

export class WorkerManager {
  private records: Record<string, AgentRecord> = {}
  private live = new Map<string, Live>()
  private board!: Board
  private tick: NodeJS.Timeout | undefined
  private first: NodeJS.Timeout | undefined
  private off: (() => void) | undefined
  /** Agents whose bot you are creating in Telegram: which agent's bot manages it, and the name suggested. */
  private creating = new Map<string, { manager: string; username: string }>()

  constructor(private deps: WorkerDeps) {}

  start(): void {
    this.records = loadJson<Record<string, AgentRecord>>(RECORDS, {})
    this.board = new Board()
    this.off = this.deps.on((e) => this.onEvent(e))
    this.deps.sessions.extrasFor = (info) => this.extras(info)
    for (const p of this.list()) {
      const live = this.liveOf(p)
      for (const s of this.deps.sessions.list()) if (s.projectId === p.id) live.seen.add(s.id)
      if (p.worker.sessionId && !this.deps.sessions.get(p.worker.sessionId)) p.worker.sessionId = undefined
      p.worker.telegram = { state: 'off' }
      this.openSaved(p)
      this.deliverSoon(p, START_DELAY_MS)
    }
    this.first = setTimeout(() => this.checkSchedules(), START_DELAY_MS)
    this.tick = setInterval(() => this.checkSchedules(), TICK_MS)
  }

  shutdown(): void {
    clearInterval(this.tick)
    clearTimeout(this.first)
    this.off?.()
    for (const l of this.live.values()) this.quiet(l)
  }

  // ---------- requests from the window ----------

  create(draft: WorkerDraft): Project {
    const name = this.cleanName(draft.name)
    let path = draft.folder
    if (path) {
      if (!existsSync(path) || !statSync(path).isDirectory()) throw new Error('That folder does not exist.')
    }
    const p: Worker = {
      id: randomUUID(),
      path: path ?? '',
      name,
      position: { x: 260, y: -160 },
      worker: { role: draft.role.trim(), model: draft.model, effort: this.deps.effortFor(draft.model, draft.effort), wakes: [], paused: false, autonomous: draft.autonomous, telegram: { state: 'off' } }
    }
    this.applyWakes(p, draft)
    if (!path) {
      // Removing an agent leaves its folder, so the name can be taken.
      const base = join(agentsDir(), slug(name, '-') || 'agent')
      path = base
      for (let n = 2; existsSync(path); n++) path = `${base}-${n}`
      mkdirSync(path, { recursive: true })
      p.path = path
    }
    this.liveOf(p)
    this.deps.add(p)
    return structuredClone(p)
  }

  update(id: string, draft: WorkerDraft): Project {
    const p = this.worker(id)
    const w = p.worker
    const name = this.cleanName(draft.name, id)
    this.applyWakes(p, draft)
    const effort = this.deps.effortFor(draft.model, draft.effort)
    const model = draft.model !== w.model || effort !== w.effort
    const renamed = name !== p.name
    const prompt = renamed || draft.role.trim() !== w.role
    p.name = name
    Object.assign(w, { role: draft.role.trim(), model: draft.model, effort, autonomous: draft.autonomous })
    if (model || prompt) {
      for (const s of this.deps.sessions.list()) {
        if (s.projectId !== id) continue
        // Its other sessions keep the model you picked for them.
        this.deps.sessions.reconfigure(s.id, s.id === w.sessionId && model ? { model: w.model, effort } : {})
      }
    }
    if (renamed) void this.live.get(id)?.bot?.call('setMyName', { name }).catch((err) => console.error('[agents] rename bot', (err as Error).message))
    this.changed(p)
    return structuredClone(p)
  }

  pause(id: string, paused: boolean): void {
    const p = this.worker(id)
    if (p.worker.paused === paused) return
    p.worker.paused = paused
    if (paused) {
      this.quiet(this.liveOf(p))
      this.setTelegram(p, { state: 'off', bot: this.records[id]?.bot })
    } else {
      // Repeating wakes go on from now; a one-time wake missed meanwhile still comes.
      for (const w of p.worker.wakes) if (w.rule.kind !== 'once') w.next = nextWake(w.rule, Date.now()) ?? w.next
      this.openSaved(p)
      this.deliverSoon(p)
      this.changed(p)
    }
  }

  wake(id: string): void {
    const p = this.worker(id)
    if (p.worker.paused) throw new Error(`${p.name} is paused. Resume it first.`)
    this.queue(p, { from: 'user', brief: 'Woken by you', text: `[Woken by the user in Symphony · ${stamp(Date.now())}]\nLook at your notes and schedule, and do what is useful now according to your role.\n\nYour schedule:\n${scheduleText(p)}` })
  }

  async telegram(id: string, token: string | null): Promise<void> {
    const p = this.worker(id)
    this.creating.delete(id)
    if (token === null) {
      this.closeBot(p)
      const rec = this.record(id)
      for (const k of ['token', 'botId', 'bot', 'owner'] as const) delete rec[k]
      rec.offset = 0
      this.saveRecords()
      return this.setTelegram(p, { state: 'off' })
    }
    await this.connect(p, token.trim())
  }

  /**
   * Telegram lets a bot create further bots for its owner ("managed bots"), which saves the trip to
   * BotFather for every agent after the first. The window shows the link; Telegram tells the
   * managing bot when you have confirmed it.
   */
  async createBot(id: string): Promise<void> {
    const p = this.worker(id)
    const managers = this.list().filter((o) => o.id !== id && o.worker.telegram.state === 'online')
    if (!managers.length) throw new Error('No other agent is connected to Telegram yet. Use a BotFather token for the first one.')
    let refusal = ''
    for (const m of managers) {
      const bot = this.live.get(m.id)?.bot
      if (!bot) continue
      try {
        let me = await bot.call<TgUser>('getMe')
        if (!me.can_manage_bots) {
          await bot.call('setMySettings', { can_manage_bots: true })
          me = await bot.call<TgUser>('getMe')
        }
        if (!me.can_manage_bots || !me.username) continue
        const base = slug(p.name, '_').replace(/^[^a-z]+/, '').slice(0, 20).replace(/_$/, '') || 'agent'
        const username = `${base}_${randomBytes(2).toString('hex')}_bot`
        this.creating.set(id, { manager: m.id, username })
        return this.setTelegram(p, { state: 'creating', link: `https://t.me/newbot/${me.username}/${username}?name=${encodeURIComponent(p.name)}` })
      } catch (err) {
        refusal = (err as Error).message
      }
    }
    throw new Error(`Telegram does not let your other agents create bots${refusal ? ` (${refusal})` : ''}. Use a BotFather token instead.`)
  }

  boardList(): BoardPost[] {
    return this.board.list()
  }

  /** You write on the board. */
  boardPost(to: string | null, text: string): void {
    const target = to ? this.worker(to) : null
    this.post({ id: null, name: 'You' }, target, text)
  }

  /** The project was removed. Its folder stays. */
  removed(id: string): void {
    const live = this.live.get(id)
    if (live) this.quiet(live)
    this.live.delete(id)
    this.creating.delete(id)
    if (this.records[id]) {
      delete this.records[id]
      this.saveRecords()
    }
  }

  // ---------- state ----------

  private list(): Worker[] {
    return this.deps.projects().filter((p): p is Worker => !!p.worker)
  }

  private worker(id: string): Worker {
    const p = this.list().find((x) => x.id === id)
    if (!p) throw new Error('Unknown agent')
    return p
  }

  /** False once the agent was removed, which can happen while a request to Telegram is running. */
  private exists(p: Worker): boolean {
    return this.live.has(p.id)
  }

  private record(id: string): AgentRecord {
    return (this.records[id] ??= { offset: 0, waiting: [] })
  }

  private saveRecords(): void {
    saveJson(RECORDS, () => this.records)
  }

  private liveOf(p: Worker): Live {
    let live = this.live.get(p.id)
    if (!live) {
      const { sessions } = this.deps
      const main = () => p.worker.sessionId ?? ''
      live = {
        code: randomBytes(12).toString('hex'),
        origin: 'window',
        sending: false,
        delivering: false,
        stopping: false,
        seen: new Set(),
        asks: new Asks({
          send: async (html, buttons) => (await this.chat(p).bot.sendHtml(this.chat(p).id, html, buttons)).message_id,
          edit: (message_id, html, buttons) =>
            this.chat(p)
              .bot.call('editMessageText', { chat_id: this.chat(p).id, message_id, text: html, parse_mode: 'HTML', ...(buttons && { reply_markup: { inline_keyboard: buttons } }) })
              .catch(() => undefined),
          approve: (requestId, decision, message) => void sessions.respondApproval(main(), requestId, decision, message),
          answer: (requestId, answers) => void sessions.respondQuestion(main(), requestId, answers)
        })
      }
      this.live.set(p.id, live)
    }
    return live
  }

  private changed(p: Worker): void {
    if (!this.exists(p)) return
    this.deps.save()
    this.deps.emit({ type: 'project', project: structuredClone(p) })
  }

  private setTelegram(p: Worker, telegram: WorkerTelegram): void {
    if (JSON.stringify(p.worker.telegram) === JSON.stringify(telegram)) return
    p.worker.telegram = telegram
    this.changed(p)
  }

  private cleanName(raw: string, id?: string): string {
    const name = raw.replace(/\s+/g, ' ').trim().slice(0, WORKER_NAME_MAX)
    if (!name) throw new Error('Give the agent a name.')
    // Agents address each other by name.
    const same = (a: string) => a.toLowerCase() === name.toLowerCase()
    if (RESERVED.some(same)) throw new Error(`An agent cannot be called "${name}".`)
    if (this.list().some((o) => o.id !== id && same(o.name))) throw new Error(`There is already an agent called ${name}.`)
    return name
  }

  private ownFolder(p: Worker): boolean {
    return samePath(dirname(resolve(p.path)), resolve(agentsDir()))
  }

  /** What the agent's sessions get: its role, its tools, and free use of a folder made for it. */
  private extras(info: SessionInfo): SessionExtras | null {
    const p = this.list().find((x) => x.id === info.projectId)
    if (!p) return null
    const own = this.ownFolder(p)
    const others = this.list().filter((o) => o.id !== p.id)
    const tools = agentTools(p, {
      others: () => this.list().filter((o) => o.id !== p.id),
      tell: (text, files) => this.tell(p, text, files),
      post: (to, text) => this.postAs(p, info.id, to, text),
      board: () => this.board.list(),
      addWake: (rule, note) => this.addWake(p, rule, note),
      cancelWake: (id) => this.cancelWake(p, id)
    })
    // A rule for an absolute path starts with two slashes; it covers every tool that edits files.
    if (own) tools.allowedTools.push(`Edit(/${isWindows ? `/${p.path.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_, d: string) => d.toLowerCase())}` : p.path}/**)`)
    return { prompt: agentPrompt(p, others, own), tools, autonomous: p.worker.autonomous }
  }

  // ---------- events and turns ----------

  private queue(p: Worker, e: AgentEvent, delay = 0): void {
    const rec = this.record(p.id)
    rec.waiting = [...rec.waiting, e].slice(-MAX_WAITING)
    this.saveRecords()
    this.deliverSoon(p, delay)
  }

  private deliverSoon(p: Worker, delay = 0): void {
    const live = this.live.get(p.id)
    if (!live) return
    clearTimeout(live.timer)
    live.timer = setTimeout(() => void this.deliver(p).catch((err) => console.error('[agents]', p.name, err)), delay)
  }

  /** Hands everything that waits to the main session as one turn, unless it is still working. */
  private async deliver(p: Worker): Promise<void> {
    const { sessions } = this.deps
    const live = this.live.get(p.id)
    const rec = this.records[p.id]
    if (!live || !rec?.waiting.length || live.delivering || p.worker.paused) return
    const busy = () => !!p.worker.sessionId && !['finished', undefined].includes(sessions.get(p.worker.sessionId)?.status)
    if (busy()) return
    live.delivering = true
    try {
      const { identity, env } = p.worker.sessionId ? { identity: undefined, env: {} } : await this.deps.identityFor(p.path)
      // It may have been paused, removed or put to work from the window meanwhile.
      if (!this.exists(p) || p.worker.paused || busy()) return
      const batch = rec.waiting
      rec.waiting = []
      this.saveRecords()
      live.origin = batch.some((e) => e.from === 'telegram') ? 'telegram' : 'event'
      live.chain = batch.flatMap((e) => e.chain ?? []).sort((a, b) => this.board.length(b) - this.board.length(a))[0]
      live.stopping = false
      live.sending = true
      const text = batch.map((e) => e.text).join('\n\n')
      try {
        if (p.worker.sessionId) sessions.send(p.worker.sessionId, text)
        else sessions.start({ kind: 'task', anchorId: p.id, projectId: p.id, cwd: p.path, prompt: text, model: p.worker.model, effort: p.worker.effort, title: batch[0].brief, identity, env })
      } finally {
        live.sending = false
      }
      this.showTyping(p)
    } finally {
      live.delivering = false
    }
  }

  private onEvent(e: MainEvent): void {
    if (e.type === 'session') {
      const p = e.session.projectId ? this.list().find((x) => x.id === e.session.projectId) : undefined
      const live = p && this.live.get(p.id)
      if (!p || !live) return
      if (!live.seen.has(e.session.id)) {
        live.seen.add(e.session.id)
        // The first session of an agent is its main one, also when you started it in the window.
        if (e.session.kind === 'task' && !p.worker.sessionId) {
          p.worker.sessionId = e.session.id
          this.changed(p)
        }
      }
      if (p.worker.sessionId !== e.session.id) return
      if (e.session.status === 'working') this.showTyping(p)
      else clearInterval(live.typing)
      if (e.session.status === 'finished') {
        if (live.failure) this.report(p, live.failure, true)
        live.failure = undefined
        this.deliverSoon(p)
      }
    } else if (e.type === 'sessionRemoved') {
      const p = this.list().find((x) => x.worker.sessionId === e.id)
      if (p) this.leaveSession(p)
    } else if (e.type === 'transcript') {
      const p = this.list().find((x) => x.worker.sessionId === e.sessionId)
      const live = p && this.live.get(p.id)
      if (p && live) this.onItem(p, live, e.item)
    }
  }

  private onItem(p: Worker, live: Live, item: TranscriptItem): void {
    switch (item.kind) {
      case 'user':
        live.failure = undefined
        // You wrote in the window. A turn that is already running keeps answering where it came from.
        if (!live.sending && this.deps.sessions.get(p.worker.sessionId!)?.status === 'finished') {
          live.origin = 'window'
          live.chain = undefined
        }
        break
      case 'approval':
      case 'question':
        if (item.resolved === 'auto') break
        if ((live.origin !== 'window' || item.resolved) && live.bot && this.records[p.id]?.owner) {
          void live.asks.update(item).catch((err) => console.error('[agents] prompt', (err as Error).message))
        }
        break
      case 'notice':
        live.failure = item.text
        break
      case 'result':
        live.failure = undefined
        // Also for a turn Claude Code starts by itself when background work ends: it continues the last one.
        this.report(p, item.text, item.isError)
        break
    }
  }

  /** Sends the end of a turn to Telegram, if that is where the turn came from. */
  private report(p: Worker, text: string, failed: boolean): void {
    const live = this.liveOf(p)
    if (live.stopping) {
      live.stopping = false
      return
    }
    if (live.origin === 'window' || (live.origin === 'event' && !failed)) return
    // A wake that fails every few minutes is worth one message.
    if (failed && live.origin === 'event' && live.lastWarning === text) return
    live.lastWarning = failed ? text : undefined
    this.say(p, failed ? `⚠️ I could not finish: ${text}` : text)
  }

  /** The main session is gone or left behind; the next event starts a new one. */
  private leaveSession(p: Worker): void {
    const live = this.liveOf(p)
    clearInterval(live.typing)
    live.asks.clear()
    live.failure = undefined
    live.origin = 'window'
    live.chain = undefined
    p.worker.sessionId = undefined
    this.changed(p)
    this.deliverSoon(p)
  }

  // ---------- schedule ----------

  /** Compares clock times instead of using long timers, so it is right again after the computer slept. */
  checkSchedules(now = Date.now()): void {
    for (const p of this.list()) {
      if (p.worker.paused) continue
      const due = p.worker.wakes.filter((w) => w.next <= now)
      for (const w of due) {
        const late = now - w.next > LATE_MS ? ` It was due ${describeTime(w.next)}, when this computer was off or asleep.` : ''
        // Still waiting from last time: once is enough.
        if (!this.records[p.id]?.waiting.some((e) => e.wakeId === w.id)) {
          this.queue(p, { from: 'schedule', wakeId: w.id, brief: brief(w.note), text: `[Schedule · ${stamp(now)}]\n${describeRule(w.rule)}, set by ${w.by === 'user' ? 'the user' : 'you'} (${w.id}).${late}\n${quote(w.note)}` })
        }
        const next = nextWake(w.rule, now)
        if (next) w.next = next
        else p.worker.wakes = p.worker.wakes.filter((x) => x !== w)
      }
      if (due.length) this.changed(p)
    }
  }

  private makeWake(rule: WakeRule, note: string, by: Wake['by']): Wake {
    const problem = ruleProblem(rule)
    if (problem) throw new Error(problem)
    if (!note.trim()) throw new Error('Say what to do at that time.')
    return { id: randomBytes(3).toString('hex'), rule, note: note.trim(), next: nextWake(rule, Date.now())!, by }
  }

  private applyWakes(p: Worker, draft: WorkerDraft): void {
    const wakes = p.worker.wakes.filter((w) => !draft.removedWakes?.includes(w.id))
    for (const d of draft.wakes) {
      const at = wakes.findIndex((w) => w.id === d.id)
      // It fired, or the agent cancelled it, while you were editing.
      if (d.id && at < 0) continue
      const old = wakes[at]
      if (!old) wakes.push(this.makeWake(d.rule, d.note, 'user'))
      else if (JSON.stringify(old.rule) !== JSON.stringify(d.rule)) wakes[at] = { ...this.makeWake(d.rule, d.note, 'user'), id: old.id }
      else wakes[at] = { ...old, note: d.note.trim() || old.note }
    }
    if (wakes.length > MAX_WAKES) throw new Error(`An agent can have at most ${MAX_WAKES} wake times.`)
    p.worker.wakes = wakes
  }

  private addWake(p: Worker, rule: WakeRule, note: string): string {
    if (p.worker.wakes.length >= MAX_WAKES) throw new Error(`You already have ${MAX_WAKES} wake times. Cancel some first.`)
    const w = this.makeWake(rule, note, 'agent')
    p.worker.wakes = [...p.worker.wakes, w]
    this.changed(p)
    return `Set (${w.id}): ${describeRule(w.rule)}. Next: ${describeTime(w.next)}.`
  }

  private cancelWake(p: Worker, id: string): string {
    if (!p.worker.wakes.some((w) => w.id === id)) throw new Error(`There is no ${id} on your schedule. See my_schedule.`)
    p.worker.wakes = p.worker.wakes.filter((w) => w.id !== id)
    this.changed(p)
    return 'Cancelled.'
  }

  // ---------- board ----------

  private post(from: BoardPost['from'], to: Worker | 'user' | null, text: string, chain?: string): { woken: Worker[]; paused: Worker[]; wakes: boolean } {
    const { post, wakes } = this.board.add(from, to === 'user' ? { id: null, name: 'You' } : to && { id: to.id, name: to.name }, text, chain)
    this.deps.emit({ type: 'board', post })
    const targets = to === 'user' ? [] : to ? [to] : this.list().filter((o) => o.id !== from.id)
    const woken = wakes ? targets.filter((o) => !o.worker.paused) : []
    for (const o of woken) {
      const who = from.id ? `from ${from.name}` : 'from the user'
      this.queue(o, { from: 'board', brief: brief(post.text), chain: post.chain, text: `[Board · ${who} to ${to ? 'you' : 'everyone'} · ${stamp(post.at)}]\n${quote(post.text)}` })
    }
    return { woken, paused: targets.filter((o) => o.worker.paused), wakes }
  }

  private postAs(p: Worker, sessionId: string, to: string, text: string): string {
    const key = to.trim().toLowerCase()
    const target = key === 'everyone' ? null : key === 'user' ? 'user' : this.list().find((o) => o.id !== p.id && o.name.toLowerCase() === key)
    if (target === undefined) throw new Error(`There is no other agent called "${to}". Agents: ${this.list().filter((o) => o.id !== p.id).map((o) => o.name).join(', ') || 'none'}.`)
    const chain = sessionId === p.worker.sessionId ? this.live.get(p.id)?.chain : undefined
    const { woken, paused, wakes } = this.post({ id: p.id, name: p.name }, target, text, chain)
    if (!wakes) return 'Posted, but it wakes nobody: this exchange has gone on for too long. Finish on your own, or ask the user with tell_user.'
    return [
      'Posted.',
      target === 'user' ? 'The user sees it on the board in Symphony.' : woken.length ? `It wakes ${woken.map((o) => o.name).join(', ')}.` : 'It wakes nobody.',
      paused.length ? `Paused, so they only see it if they read the board later: ${paused.map((o) => o.name).join(', ')}.` : ''
    ].filter(Boolean).join(' ')
  }

  // ---------- Telegram ----------

  /** The agent's chat with you. Throws when there is none. */
  private chat(p: Worker): { bot: TelegramBot; id: number } {
    const bot = this.live.get(p.id)?.bot
    const owner = this.records[p.id]?.owner
    if (!bot || !owner) throw new Error('You are not connected to Telegram, so the user only sees what you write in Symphony.')
    return { bot, id: owner.chat }
  }

  /** Something from Symphony itself or a finished reply; without a chat it stays in the window only. */
  private say(p: Worker, markdown: string): void {
    if (!markdown.trim() || !this.live.get(p.id)?.bot || !this.records[p.id]?.owner) return
    const { bot, id } = this.chat(p)
    void bot.sendMarkdown(id, markdown).catch((err) => console.error('[agents] send', p.name, (err as Error).message))
  }

  private async tell(p: Worker, text: string, files: string[]): Promise<string> {
    if (!text.trim() && !files.length) throw new Error('Give a text, files, or both.')
    const { bot, id } = this.chat(p)
    const paths = files.map((f) => resolve(p.path, f))
    const missing = paths.filter((f) => !existsSync(f) || !statSync(f).isFile())
    if (missing.length) throw new Error(`Nothing was sent. Not a file: ${missing.join(', ')}.`)
    if (paths.length !== 1) {
      if (text.trim()) await bot.sendMarkdown(id, text)
      for (const [i, f] of paths.entries()) {
        await bot.sendFile(id, f).catch((err) => {
          const done = [text.trim() ? 'the text' : '', ...paths.slice(0, i).map((x) => basename(x))].filter(Boolean)
          throw new Error(`${done.length ? `Sent ${done.join(', ')}, then stopped` : 'Nothing was sent'}: ${(err as Error).message}`)
        })
      }
    } else if (!(await bot.sendFile(id, paths[0], text.trim()))) await bot.sendMarkdown(id, text)
    // Said here because models tend to forget the tool's description by the end of the turn.
    const replying = this.live.get(p.id)?.origin === 'telegram'
    return `Sent to the user on Telegram.${replying ? ' Your final reply is sent there too, so do not repeat this in it; one short closing line is enough.' : ''}`
  }

  private showTyping(p: Worker): void {
    const live = this.liveOf(p)
    clearInterval(live.typing)
    const owner = this.records[p.id]?.owner
    if (live.origin !== 'telegram' || !live.bot || !owner) return
    const type = () => void live.bot?.call('sendChatAction', { chat_id: owner.chat, action: 'typing' }).catch(() => undefined)
    type()
    live.typing = setInterval(type, TYPING_MS)
  }

  /** Stops everything that runs by itself for an agent; what is saved stays. */
  private quiet(live: Live): void {
    clearTimeout(live.timer)
    clearInterval(live.typing)
    live.bot?.stop()
    live.bot = undefined
    live.asks.clear()
  }

  private closeBot(p: Worker): void {
    const live = this.liveOf(p)
    clearInterval(live.typing)
    live.bot?.stop()
    live.bot = undefined
    live.asks.clear()
  }

  private async connect(p: Worker, token: string): Promise<void> {
    if (!/^\d+:[\w-]{20,}$/.test(token)) throw new Error('That is not a bot token. BotFather sends one that looks like 123456789:AAExample…')
    const botId = Number(token.split(':')[0])
    // Two agents on one bot would take each other's messages.
    const taken = this.list().find((o) => o.id !== p.id && this.records[o.id]?.botId === botId)
    if (taken) throw new Error(`${taken.name} already uses this bot. Every agent needs its own.`)
    const sealed = sealSecret(token)
    const bot = new TelegramBot(token)
    const me = await bot.call<TgUser>('getMe').catch((err: TelegramError) => {
      throw err.code === 401 || err.code === 404 ? new Error('Telegram does not accept this token. Copy it again from BotFather.') : err
    })
    if (!this.exists(p)) return
    this.closeBot(p)
    const rec = this.record(p.id)
    if (rec.botId !== botId) Object.assign(rec, { owner: undefined, offset: 0 })
    Object.assign(rec, { token: sealed, botId, bot: me.username })
    this.saveRecords()
    if (p.worker.paused) return this.setTelegram(p, { state: 'off', bot: me.username })
    void this.introduce(p, bot, me)
    this.run(p, bot)
  }

  /** The bot's name, description and commands. Failing here (Telegram limits renames) changes nothing else. */
  private async introduce(p: Worker, bot: TelegramBot, me: TgUser): Promise<void> {
    const steps: [string, Record<string, unknown>][] = [
      ...(me.first_name === p.name ? [] : ([['setMyName', { name: p.name }]] as [string, Record<string, unknown>][])),
      ['setMyShortDescription', { short_description: 'A working agent in Symphony.' }],
      ['setMyCommands', { commands: [{ command: 'status', description: 'What I am doing and what is scheduled' }, { command: 'stop', description: 'Stop what I am doing' }, { command: 'new', description: 'Start a fresh conversation' }] }]
    ]
    for (const [method, params] of steps) await bot.call(method, params).catch((err) => console.error(`[agents] ${method}`, (err as Error).message))
  }

  /** Connects with the saved token, at startup or after a pause. */
  private openSaved(p: Worker): void {
    const rec = this.records[p.id]
    if (!rec?.token) return this.setTelegram(p, { state: 'off' })
    if (p.worker.paused) return this.setTelegram(p, { state: 'off', bot: rec.bot })
    try {
      this.run(p, new TelegramBot(openSecret(rec.token)))
    } catch {
      this.setTelegram(p, { state: 'error', bot: rec.bot, error: 'The saved token cannot be read. Connect the bot again.' })
    }
  }

  private run(p: Worker, bot: TelegramBot): void {
    const live = this.liveOf(p)
    const rec = this.record(p.id)
    live.bot = bot
    this.setTelegram(p, { state: 'connecting', bot: rec.bot })
    void (async () => {
      // A bot that once had a webhook gets no updates by polling.
      await bot.call('deleteWebhook').catch(() => undefined)
      await bot.poll(
        rec.offset,
        async (u) => {
          try {
            if (live.bot === bot) await this.onUpdate(p, bot, u)
          } finally {
            if (live.bot === bot) {
              rec.offset = u.update_id + 1
              this.saveRecords()
            }
          }
        },
        (err) => {
          if (live.bot !== bot) return
          if (!err) return this.showPaired(p)
          const error =
            err.code === 401 || err.code === 404
              ? 'Telegram no longer accepts the token. Connect the bot again.'
              : err.code === 409
                ? 'Another program is using this bot. Give the agent a bot of its own.'
                : `${err.message} Trying again.`
          this.setTelegram(p, { state: 'error', bot: rec.bot, owner: rec.owner?.name, error })
        }
      )
    })()
  }

  private showPaired(p: Worker): void {
    const { bot, owner } = this.record(p.id)
    this.setTelegram(p, owner ? { state: 'online', bot, owner: owner.name, link: `https://t.me/${bot}` } : { state: 'unpaired', bot, link: `https://t.me/${bot}?start=${this.liveOf(p).code}` })
  }

  private async onUpdate(p: Worker, bot: TelegramBot, u: TgUpdate): Promise<void> {
    if (u.message) return this.onMessage(p, bot, u.message)
    const owner = this.records[p.id]?.owner
    if (u.callback_query) {
      const { id, from, data } = u.callback_query
      if (!owner || from.id !== owner.id) return
      const text = await this.liveOf(p).asks.press(data ?? '')
      await bot.call('answerCallbackQuery', { callback_query_id: id, ...(text && { text }) }).catch(() => undefined)
    } else if (u.managed_bot && u.managed_bot.user.id === owner?.id) await this.onBotCreated(p, bot, u.managed_bot.bot)
  }

  /** You confirmed a new bot in Telegram: connect it to the agent it was for. */
  private async onBotCreated(manager: Worker, bot: TelegramBot, created: TgUser): Promise<void> {
    const mine = [...this.creating].filter(([, c]) => c.manager === manager.id)
    // You can change the suggested username before confirming.
    const match = mine.find(([, c]) => c.username.toLowerCase() === created.username?.toLowerCase()) ?? (mine.length === 1 ? mine[0] : undefined)
    const p = match && this.list().find((x) => x.id === match[0])
    if (!match || !p) return
    this.creating.delete(p.id)
    try {
      await this.connect(p, await bot.call<string>('getManagedBotToken', { user_id: created.id }))
      this.say(manager, `${p.name} is ready. Say hello: https://t.me/${created.username}`)
    } catch (err) {
      this.setTelegram(p, { state: 'error', error: (err as Error).message })
    }
  }

  private async onMessage(p: Worker, bot: TelegramBot, m: TgMessage): Promise<void> {
    // Only ever one person, in a private chat: whoever writes to an agent runs things on this computer.
    if (!m.from || m.from.is_bot || m.chat.type !== 'private') return
    const rec = this.record(p.id)
    const live = this.liveOf(p)
    const text = (m.text ?? m.caption ?? '').trim()
    if (!rec.owner) {
      const known = Object.values(this.records).some((r) => r.owner?.id === m.from!.id)
      if (text !== `/start ${live.code}` && !known) {
        await bot.sendHtml(m.chat.id, 'I work for someone else. If that is you, open the pairing link shown in Symphony.')
        return
      }
      rec.owner = { id: m.from.id, name: nameOf(m.from), chat: m.chat.id }
      live.code = randomBytes(12).toString('hex')
      this.saveRecords()
      this.showPaired(p)
      if (text.startsWith('/start')) {
        await bot.sendHtml(m.chat.id, `Hi ${escapeHtml(m.from.first_name)}, I am <b>${escapeHtml(p.name)}</b>. Write to me here whenever you like; I answer while your computer is on and Symphony is running.\n\nNobody else can use me.`)
        return
      }
    }
    if (m.from.id !== rec.owner.id) return
    const command = /^\/(\w+)/.exec(text)?.[1].toLowerCase()
    if (command && (await this.onCommand(p, bot, m.chat.id, command))) return
    const file = attachmentOf(m)
    if (text && !file && (await live.asks.reply(text))) return

    const notes: string[] = []
    if (file) {
      if (file.size > DOWNLOAD_MAX) notes.push(`(They also sent ${file.name}, which is over the 20 MB a bot can receive.)`)
      else {
        try {
          const saved = await addReference(p.path, file.name, (await bot.download(file.id)).toString('base64'))
          notes.push(`Attached: @${saved.path}`)
        } catch (err) {
          notes.push(`(They also sent ${file.name}, but it could not be fetched: ${(err as Error).message})`)
        }
      }
    }
    if (m.sticker) notes.push(`(A sticker: ${m.sticker.emoji ?? 'no emoji'})`)
    if (m.location) notes.push(`Location: ${m.location.latitude}, ${m.location.longitude}`)
    const about = m.reply_to_message?.text ?? m.reply_to_message?.caption
    const body = [about ? `In reply to: "${brief(about)}"` : '', text, ...notes].filter(Boolean).join('\n')
    if (!body) return
    this.queue(p, { from: 'telegram', brief: brief(text || file?.name || 'Telegram message'), text: `[Telegram · ${nameOf(m.from)} · ${stamp(m.date * 1000)}]\n${body}` }, GATHER_MS)
    // "Typing" shows it got through; when it has to wait for the current work, this does.
    const status = p.worker.sessionId && this.deps.sessions.get(p.worker.sessionId)?.status
    if (status && status !== 'finished') void bot.call('setMessageReaction', { chat_id: m.chat.id, message_id: m.message_id, reaction: [{ type: 'emoji', emoji: '👀' }] }).catch(() => undefined)
  }

  /** False for anything that is not one of ours; that goes to the agent as it is. */
  private async onCommand(p: Worker, bot: TelegramBot, chat: number, command: string): Promise<boolean> {
    const live = this.liveOf(p)
    const session = p.worker.sessionId ? this.deps.sessions.get(p.worker.sessionId) : undefined
    const working = !!session && session.status !== 'finished'
    const stop = async () => {
      if (!working) return
      live.stopping = true
      this.record(p.id).waiting = []
      this.saveRecords()
      await this.deps.sessions.stop(session.id)
    }
    switch (command) {
      case 'start':
        await bot.sendHtml(chat, 'I am here.')
        return true
      case 'status': {
        const doing = !session ? 'Waiting for the first task.' : session.status === 'approval' || session.status === 'input' ? 'Waiting for your answer above.' : working ? `Working on: ${session.title}` : 'Idle.'
        const wakes = [...p.worker.wakes].sort((a, b) => a.next - b.next).map((w) => `• ${describeTime(w.next)} (${describeRule(w.rule)}): ${brief(w.note)}`)
        await bot.sendMarkdown(chat, [`**${doing}**`, wakes.length ? `Next wakes:\n${wakes.join('\n')}` : 'Nothing scheduled.'].join('\n\n'))
        return true
      }
      case 'stop':
        await stop()
        await bot.sendHtml(chat, working ? 'Stopped.' : 'I was not doing anything.')
        return true
      case 'new':
        await stop()
        live.stopping = false
        if (session) this.leaveSession(p)
        await bot.sendHtml(chat, `Fresh conversation. What I wrote down in ${NOTES_FILE} still counts; the old one stays in Symphony.`)
        return true
      default:
        return false
    }
  }
}
