// Claude writes markdown; Telegram takes a small subset of HTML in messages of at most 4096
// characters. This turns one into the other: headings become bold lines, tables become aligned
// monospace text, and long replies are split between blocks, never inside a tag.
import { marked, type Token, type Tokens } from 'marked'

export const MESSAGE_MAX = 4096

export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function inline(tokens: Token[] | undefined): string {
  return (tokens ?? []).map(inlineToken).join('')
}

function inlineToken(t: Token): string {
  switch (t.type) {
    case 'strong':
      return `<b>${inline(t.tokens)}</b>`
    case 'em':
      return `<i>${inline(t.tokens)}</i>`
    case 'del':
      return `<s>${inline(t.tokens)}</s>`
    case 'codespan':
      return `<code>${escapeHtml(t.text)}</code>`
    case 'br':
      return '\n'
    case 'checkbox':
      return (t as Tokens.Checkbox).checked ? '☑ ' : '☐ '
    case 'image':
      return escapeHtml(t.text || t.href)
    case 'link':
      // Other schemes and relative paths lead nowhere on a phone.
      return /^(https?|mailto|tel|tg):/i.test(t.href) ? `<a href="${escapeHtml(t.href).replace(/"/g, '&quot;')}">${inline(t.tokens)}</a>` : inline(t.tokens)
    default:
      return 'tokens' in t && t.tokens ? inline(t.tokens) : escapeHtml('text' in t ? String(t.text) : t.raw)
  }
}

const plain = (html: string) => html.replace(/<[^>]+>/g, '')

function list(t: Tokens.List, depth: number): string {
  return t.items
    .map((item, i) => {
      const mark = t.ordered ? `${Number(t.start || 1) + i}. ` : '• '
      const body = item.tokens.map((x) => (x.type === 'list' ? `\n${list(x as Tokens.List, depth + 1)}` : x.type === 'text' || x.type === 'checkbox' ? inlineToken(x) : `${block(x, depth)}\n`)).join('')
      return `${'   '.repeat(depth)}${mark}${body.trimEnd()}`
    })
    .join('\n')
}

function table(t: Tokens.Table): string {
  const rows = [t.header, ...t.rows].map((r) => r.map((c) => plain(inline(c.tokens))))
  // Widths count the characters shown, not the escapes.
  const shown = (s: string) => s.replace(/&(amp|lt|gt);/g, '.').length
  const widths = t.header.map((_, i) => Math.max(...rows.map((r) => shown(r[i] ?? ''))))
  const lines = rows.map((r) => r.map((c, i) => c + ' '.repeat(widths[i] - shown(c))).join('  ').trimEnd())
  lines.splice(1, 0, widths.map((w) => '─'.repeat(w)).join('  '))
  return `<pre>${lines.join('\n')}</pre>`
}

function block(t: Token, depth = 0): string {
  switch (t.type) {
    case 'space':
    case 'def':
      return ''
    case 'heading':
      return `<b>${inline(t.tokens)}</b>`
    case 'code': {
      const lang = /^[\w+#.-]+/.exec(t.lang ?? '')?.[0]
      return lang ? `<pre><code class="language-${lang}">${escapeHtml(t.text)}</code></pre>` : `<pre>${escapeHtml(t.text)}</pre>`
    }
    case 'list':
      return list(t as Tokens.List, depth)
    case 'table':
      return table(t as Tokens.Table)
    case 'blockquote':
      // Quotes cannot nest or hold code blocks, so a quote inside a quote is flattened.
      return `<blockquote>${(t.tokens ?? []).map((x) => block(x)).filter(Boolean).join('\n').replace(/<\/?(blockquote|pre)>/g, '')}</blockquote>`
    case 'hr':
      return '———'
    default:
      return inlineToken(t)
  }
}

/** Splits text at line ends (or, for one huge line, anywhere) into pieces whose HTML fits. */
function splitText(text: string, max: number): string[] {
  const out: string[] = []
  let cur = ''
  for (const line of text.split('\n')) {
    for (let rest = line; ; ) {
      const next = cur ? `${cur}\n${rest}` : rest
      if (escapeHtml(next).length <= max) {
        cur = next
        break
      }
      if (cur) {
        out.push(cur)
        cur = ''
        continue
      }
      // Escapes are at most 5 characters long, so a fifth always fits.
      let n = Math.floor(max / 5)
      while (n < rest.length && escapeHtml(rest.slice(0, n + 200)).length <= max) n += 200
      // Not between the two halves of an emoji.
      if (/[\uD800-\uDBFF]/.test(rest[n - 1] ?? '')) n--
      out.push(rest.slice(0, n))
      rest = rest.slice(n)
    }
  }
  if (cur.trim()) out.push(cur)
  return out
}

/** The messages to send for a markdown text, each valid Telegram HTML. */
export function toTelegram(markdown: string, max = MESSAGE_MAX): string[] {
  const out: string[] = []
  let cur = ''
  for (const t of marked.lexer(markdown)) {
    const html = block(t)
    if (!html.trim()) continue
    // A block too long for one message loses its formatting rather than its text.
    const pieces = html.length <= max ? [html] : t.type === 'code' ? splitText(t.text, max - 11).map((p) => `<pre>${escapeHtml(p)}</pre>`) : splitText(t.raw, max).map(escapeHtml)
    for (const p of pieces) {
      if (cur && cur.length + p.length + 2 > max) {
        out.push(cur)
        cur = ''
      }
      cur = cur ? `${cur}\n\n${p}` : p
    }
  }
  if (cur) out.push(cur)
  return out
}

/** What a message says without its tags, for when Telegram refuses the formatting. */
export const toPlain = (html: string) => plain(html).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
