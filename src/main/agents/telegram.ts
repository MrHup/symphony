// A small Telegram Bot API client: requests, long polling for updates, and files. It knows nothing
// about agents. Long polling needs no public address, so it works behind any router, and Telegram
// keeps messages for 24 hours while this machine is off.
import { openAsBlob } from 'node:fs'
import { stat } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import { toPlain, toTelegram } from './format'

const POLL_SECONDS = 50
const REQUEST_TIMEOUT_MS = 30_000
const UPLOAD_TIMEOUT_MS = 5 * 60_000
const RETRY_MAX_MS = 60_000
const PHOTO_MAX = 10 * 1024 * 1024
export const UPLOAD_MAX = 50 * 1024 * 1024
export const DOWNLOAD_MAX = 20 * 1024 * 1024
const CAPTION_MAX = 1024

export interface TgUser {
  id: number
  is_bot?: boolean
  first_name: string
  last_name?: string
  username?: string
  /** Only from getMe: this bot may create other bots for its owner. */
  can_manage_bots?: boolean
}

interface TgFile {
  file_id: string
  file_unique_id: string
  file_size?: number
  file_name?: string
}

export interface TgMessage {
  message_id: number
  from?: TgUser
  chat: { id: number; type: string }
  date: number
  text?: string
  caption?: string
  photo?: TgFile[]
  document?: TgFile
  video?: TgFile
  animation?: TgFile
  audio?: TgFile
  voice?: TgFile
  video_note?: TgFile
  sticker?: { emoji?: string }
  location?: { latitude: number; longitude: number }
  reply_to_message?: TgMessage
}

export interface TgCallback {
  id: string
  from: TgUser
  message?: TgMessage
  data?: string
}

export interface TgUpdate {
  update_id: number
  message?: TgMessage
  callback_query?: TgCallback
  /** A bot was created through a t.me/newbot link of this one. */
  managed_bot?: { user: TgUser; bot: TgUser }
}

export interface TgButton {
  text: string
  callback_data: string
  style?: 'primary' | 'success' | 'danger'
}

export class TelegramError extends Error {
  constructor(
    message: string,
    /** Telegram's error code; 0 when it could not be reached. */
    readonly code: number,
    readonly retryAfter?: number
  ) {
    super(message)
  }
}

/** Overridden by tests, which run a pretend Telegram. */
const apiBase = () => process.env.SYMPHONY_TELEGRAM_API || 'https://api.telegram.org'

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', done)
      resolve()
    }
    const timer = setTimeout(done, ms)
    signal?.addEventListener('abort', done)
  })

/** The attachment of a message, if it has one, with a name to save it under. */
export function attachmentOf(m: TgMessage): { id: string; name: string; size: number } | null {
  const file = m.photo?.at(-1) ?? m.animation ?? m.video ?? m.document ?? m.audio ?? m.voice ?? m.video_note
  if (!file) return null
  const ext = m.photo ? '.jpg' : m.voice ? '.ogg' : m.audio ? '.mp3' : m.document && !m.animation ? '' : '.mp4'
  const kind = m.photo ? 'photo' : m.voice ? 'voice' : m.audio ? 'audio' : m.document && !m.animation ? 'file' : 'video'
  return { id: file.file_id, name: file.file_name ?? `${kind}-${file.file_unique_id}${ext}`, size: file.file_size ?? 0 }
}

/** How a file is sent: shown in the chat when Telegram can, else as a document. */
function uploadKind(path: string, size: number): { method: string; field: string } {
  const ext = extname(path).toLowerCase()
  if (['.jpg', '.jpeg', '.png', '.webp'].includes(ext) && size <= PHOTO_MAX) return { method: 'sendPhoto', field: 'photo' }
  if (ext === '.gif') return { method: 'sendAnimation', field: 'animation' }
  if (['.mp4', '.mov', '.m4v'].includes(ext)) return { method: 'sendVideo', field: 'video' }
  if (['.mp3', '.m4a'].includes(ext)) return { method: 'sendAudio', field: 'audio' }
  return { method: 'sendDocument', field: 'document' }
}

export class TelegramBot {
  private stopped = new AbortController()
  /** Messages to a chat go out one after another, so a reply's parts keep their order. */
  private sending: Promise<unknown> = Promise.resolve()

  constructor(private token: string) {}

  /** Ends polling and waiting. Messages already on their way still arrive. */
  stop(): void {
    this.stopped.abort()
  }

  async call<T = unknown>(method: string, params: Record<string, unknown> | FormData = {}, opts: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.once<T>(method, params, opts)
      } catch (err) {
        const retry = err instanceof TelegramError && err.code === 429 && attempt < 3 ? err.retryAfter : undefined
        if (retry === undefined || retry > 60) throw err
        await wait(retry * 1000, this.stopped.signal)
      }
    }
  }

  private async once<T>(method: string, params: Record<string, unknown> | FormData, opts: { timeoutMs?: number; signal?: AbortSignal }): Promise<T> {
    const form = params instanceof FormData
    let body: { ok: boolean; result?: T; description?: string; error_code?: number; parameters?: { retry_after?: number } }
    try {
      const res = await fetch(`${apiBase()}/bot${this.token}/${method}`, {
        method: 'POST',
        headers: form ? undefined : { 'content-type': 'application/json' },
        body: form ? params : JSON.stringify(params),
        signal: AbortSignal.any([AbortSignal.timeout(opts.timeoutMs ?? REQUEST_TIMEOUT_MS), ...(opts.signal ? [opts.signal] : [])])
      })
      body = (await res.json()) as typeof body
    } catch {
      // The original error can name the address, and the address holds the token.
      throw new TelegramError('Telegram cannot be reached.', 0)
    }
    if (body.ok) return body.result as T
    throw new TelegramError(body.description ?? 'Telegram refused the request.', body.error_code ?? 0, body.parameters?.retry_after)
  }

  /**
   * Fetches updates until stop(). An update counts as received once `onUpdate` has finished with it
   * and the next request confirms it, so nothing is lost if Symphony quits in between.
   */
  async poll(from: number, onUpdate: (u: TgUpdate) => Promise<void>, onState: (error: TelegramError | null) => void): Promise<void> {
    const { signal } = this.stopped
    let offset = from
    // The first request answers at once, so the state shows without waiting for a message.
    let reached = false
    let failures = 0
    while (!signal.aborted) {
      try {
        const updates = await this.call<TgUpdate[]>(
          'getUpdates',
          { offset, timeout: reached ? POLL_SECONDS : 0, allowed_updates: ['message', 'callback_query', 'managed_bot'] },
          { signal, timeoutMs: (POLL_SECONDS + 15) * 1000 }
        )
        if (signal.aborted) return
        failures = 0
        reached = true
        onState(null)
        for (const u of updates) {
          await onUpdate(u).catch((err) => console.error('[telegram] update failed', (err as Error).message))
          offset = u.update_id + 1
        }
      } catch (err) {
        if (signal.aborted) return
        reached = false
        const e = err instanceof TelegramError ? err : new TelegramError((err as Error).message, 0)
        // One dropped connection is normal, for example after sleep.
        if (failures++ > 0 || e.code) onState(e)
        // A refused token will not start working again by itself.
        if (e.code === 401 || e.code === 404) return
        await wait(Math.min(RETRY_MAX_MS, 1000 * 2 ** Math.min(failures, 6)), signal)
      }
    }
  }

  private inOrder<T>(send: () => Promise<T>): Promise<T> {
    const next = this.sending.then(send, send)
    this.sending = next.catch(() => undefined)
    return next
  }

  /** Sends one message of Telegram HTML; if Telegram cannot parse it, the same words without formatting. */
  sendHtml(chat: number, html: string, buttons?: TgButton[][]): Promise<TgMessage> {
    const rest = { chat_id: chat, link_preview_options: { is_disabled: true }, ...(buttons && { reply_markup: { inline_keyboard: buttons } }) }
    return this.inOrder(() =>
      this.call<TgMessage>('sendMessage', { ...rest, text: html, parse_mode: 'HTML' }).catch((err) => {
        if (!(err instanceof TelegramError) || err.code !== 400) throw err
        return this.call<TgMessage>('sendMessage', { ...rest, text: toPlain(html) })
      })
    )
  }

  async sendMarkdown(chat: number, markdown: string): Promise<void> {
    for (const html of toTelegram(markdown)) await this.sendHtml(chat, html)
  }

  /** Returns false when the caption did not fit and still has to be sent. */
  async sendFile(chat: number, path: string, caption = ''): Promise<boolean> {
    const { size } = await stat(path)
    if (!size) throw new Error(`${basename(path)} is empty.`)
    if (size > UPLOAD_MAX) throw new Error(`${basename(path)} is ${Math.round(size / 1024 / 1024)} MB; a Telegram bot can send at most 50 MB.`)
    const html = caption ? toTelegram(caption) : []
    const fits = html.length === 1 && toPlain(html[0]).length <= CAPTION_MAX
    const blob = await openAsBlob(path)
    const send = ({ method, field }: { method: string; field: string }) => {
      const form = new FormData()
      form.set('chat_id', String(chat))
      form.set(field, blob, basename(path))
      if (method === 'sendVideo') form.set('supports_streaming', 'true')
      if (fits) {
        form.set('caption', html[0])
        form.set('parse_mode', 'HTML')
      }
      return this.call(method, form, { timeoutMs: UPLOAD_TIMEOUT_MS })
    }
    const kind = uploadKind(path, size)
    await this.inOrder(() =>
      send(kind).catch((err) => {
        // For example a screenshot too tall to be a photo.
        if (kind.field === 'document' || !(err instanceof TelegramError) || err.code !== 400) throw err
        return send({ method: 'sendDocument', field: 'document' })
      })
    )
    return fits || !caption
  }

  async download(fileId: string): Promise<Buffer> {
    const file = await this.call<{ file_path?: string }>('getFile', { file_id: fileId })
    if (!file.file_path) throw new Error('Telegram no longer has the file.')
    try {
      const res = await fetch(`${apiBase()}/file/bot${this.token}/${file.file_path}`, { signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS) })
      if (res.ok) return Buffer.from(await res.arrayBuffer())
    } catch {
      // the error can name the address, which holds the token
    }
    throw new TelegramError('The file could not be downloaded.', 0)
  }
}
