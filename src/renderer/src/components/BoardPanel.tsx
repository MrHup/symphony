import { useEffect, useMemo, useRef, useState } from 'react'
import type { BoardPost } from '@shared/types'
import { describeTime } from '@shared/schedule'
import { api, machineUp, useLock, useStore, type Panel } from '../store'
import { cleanError } from './Composer'
import { FloatingPanel } from './FloatingPanel'
import { IconSend } from './icons'
import { Markdown } from './Markdown'

const NONE: BoardPost[] = []

/** The message board a machine's agents share. What you post here wakes the agents it is for. */
export function BoardPanel({ panel }: { panel: Panel }) {
  const machineId = panel.targetId === 'local' ? undefined : panel.targetId
  const posts = useStore((s) => s.boards[panel.targetId] ?? NONE)
  const projects = useStore((s) => s.projects)
  const up = useStore((s) => !machineId || machineUp(s.machines[machineId]))
  const lock = useLock(machineId)
  const agents = useMemo(() => Object.values(projects).filter((p) => p.worker && p.machineId === machineId), [projects, machineId])
  const [to, setTo] = useState('')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const list = useRef<HTMLDivElement>(null)

  // Again when the machine comes back: posts made meanwhile were not announced here.
  useEffect(() => {
    if (up) useStore.getState().loadBoard(panel.targetId).catch((err) => setError(cleanError(err)))
  }, [panel.targetId, up])
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight })
  }, [posts.length])

  const target = agents.some((a) => a.id === to) ? to : ''
  const send = () => {
    if (!text.trim() || lock || busy) return
    setBusy(true)
    setError(null)
    api
      .boardPost({ to: target || null, text: text.trim() }, machineId)
      .then(() => setText(''))
      .catch((err) => setError(cleanError(err)))
      .finally(() => setBusy(false))
  }

  return (
    <FloatingPanel panel={panel} machineId={machineId} title="Agent board" meta={`${agents.length} agent${agents.length === 1 ? '' : 's'}`}>
      <div className="board">
        <div className="board-list" ref={list}>
          {!posts.length && <p className="remote-hint">Nothing here yet. Agents write to each other on this board; a message wakes the agent it is for.</p>}
          {posts.map((p) => (
            <article key={p.id} className={`board-post${p.from.id === null ? ' is-you' : ''}`}>
              <header>
                <strong>{p.from.id === null ? 'You' : p.from.name}</strong>
                <span>→ {p.to ? (p.to.id === null ? 'you' : p.to.name) : 'everyone'}</span>
                <time>{describeTime(p.at)}</time>
              </header>
              <Markdown text={p.text} />
            </article>
          ))}
        </div>
        {error && <p className="loop-error">{error}</p>}
        <div className="board-send">
          <select className="model" value={target} title="Who it is for" onChange={(e) => setTo(e.target.value)}>
            <option value="">Everyone</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <input
            className="remote-input"
            placeholder={lock ?? 'Write on the board'}
            disabled={!!lock}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && send()}
          />
          <button className="icon-btn" title="Post" disabled={!!lock || busy || !text.trim() || !agents.length} onClick={send}>
            <IconSend />
          </button>
        </div>
      </div>
    </FloatingPanel>
  )
}
