import QRCode from 'qrcode'
import { useEffect, useRef, useState } from 'react'
import { WORKER_NAME_MAX, type EffortLevel, type Project, type Wake, type WakeRule, type WorkerDraft, type WorkerInfo } from '@shared/types'
import { DAY_NAMES, describeTime, MIN_REPEAT_MINUTES, nextWake, ruleProblem } from '@shared/schedule'
import { api, claimForWorkspace, machineConfig, machineName, useLock, useStore, type Panel } from '../store'
import { cleanError, EffortSelect, ModelSelect } from './Composer'
import { FloatingPanel } from './FloatingPanel'
import { IconBoard, IconClose, IconPlus } from './icons'

type Fields = Pick<WorkerDraft, 'name' | 'role' | 'model' | 'effort' | 'autonomous'>
type WakeEdit = Pick<Wake, 'rule' | 'note'>
type NewWake = WakeEdit & { key: string }

/** Roles to start from. The words are the user's to change. */
const STARTERS: { name: string; hint: string; role: string; wake?: WakeEdit }[] = [
  {
    name: 'Early Bird',
    hint: 'A briefing every weekday morning',
    role: 'You brief me every morning. Look up the news on the topics I care about, and anything I asked you to remember for today. Send me five short lines at most, the most important first, with links. Ask me once which topics I care about and keep them in your notes.',
    wake: { rule: { kind: 'daily', time: '08:00', days: [1, 2, 3, 4, 5] }, note: 'Prepare and send the morning briefing.' }
  },
  {
    name: 'Night Watch',
    hint: 'Watches a project and reports trouble',
    role: 'You watch over the project in your folder. On every wake, fetch the latest changes, run the tests and look for anything that broke since last time. Tell me only when something is wrong, with the cause and the fix you suggest. Do not push or change code unless I ask.',
    wake: { rule: { kind: 'every', minutes: 180 }, note: 'Check the project. Stay quiet if all is well.' }
  },
  {
    name: 'Scout',
    hint: 'Researches whatever you send it',
    role: 'You research what I send you. Answer first in two or three sentences, then give the sources. When a chart or picture explains it better, make one and send it. If a question needs more time, say so and schedule yourself to continue.'
  },
  {
    name: 'Conductor',
    hint: 'Hands work to your other agents',
    role: 'You coordinate my other agents. When I give you a goal, split it up, hand the parts to the agents whose role fits through the board, collect what they answer and send me one combined result. Do the parts nobody fits yourself.'
  }
]

const NEW_WAKE: WakeEdit = { rule: { kind: 'daily', time: '08:00' }, note: '' }
const open = (url: string) => void window.open(url)

/** A working agent's editor. A new one is made here first; its Telegram setup follows in the same place. */
export function WorkerPanel({ panel }: { panel: Panel }) {
  const project = useStore((s) => s.projects[panel.targetId])
  const machineId = panel.targetId.startsWith('new:') ? panel.targetId.slice(4).split('#')[0] : project?.machineId
  if (!panel.targetId.startsWith('new:') && !project?.worker) return null
  return <Editor panel={panel} project={project} worker={project?.worker} machineId={machineId === 'local' ? undefined : machineId} />
}

function Editor({ panel, project, worker, machineId }: { panel: Panel; project?: Project; worker?: WorkerInfo; machineId?: string }) {
  const lock = useLock(machineId)
  const defaultModel = useStore((s) => machineConfig(s, machineId).defaultModel)
  const efforts = useStore((s) => machineConfig(s, machineId).efforts)
  const where = useStore((s) => machineName(s, machineId))
  // Only what you changed is kept here, over the agent as it is: it can change its own schedule meanwhile.
  const [patch, setPatch] = useState<Partial<Fields>>({})
  const [edits, setEdits] = useState<Record<string, WakeEdit>>({})
  const [removed, setRemoved] = useState<string[]>([])
  const [added, setAdded] = useState<NewWake[]>([])
  const [folder, setFolder] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const saved: Fields = worker && project ? { name: project.name, role: worker.role, model: worker.model, effort: worker.effort, autonomous: worker.autonomous } : { name: '', role: '', model: defaultModel, effort: efforts[defaultModel], autonomous: false }
  const fields = { ...saved, ...patch }
  const set = (p: Partial<Fields>) => setPatch((old) => ({ ...old, ...p }))
  const wakes = (worker?.wakes ?? []).filter((w) => !removed.includes(w.id)).map((w) => ({ ...w, ...edits[w.id] }))
  // An unchanged one-time wake may come due while the editor is open.
  const problem = [...Object.entries(edits).filter(([id]) => wakes.some((w) => w.id === id)).map(([, w]) => w), ...added].map((w) => ruleProblem(w.rule) ?? (w.note.trim() ? null : 'Say what the agent should do when it wakes.')).find(Boolean)
  const dirty = !project || !!Object.keys(patch).length || !!Object.keys(edits).length || !!removed.length || !!added.length

  const save = () => {
    const draft: WorkerDraft = {
      ...fields,
      name: fields.name.trim(),
      wakes: [...wakes.filter((w) => edits[w.id]).map(({ id, rule, note }) => ({ id, rule, note })), ...added.map(({ rule, note }) => ({ rule, note }))],
      removedWakes: removed,
      folder: folder.trim() || undefined
    }
    setBusy(true)
    setError(null)
    const call = project ? api.workerUpdate(project.id, draft) : api.workerCreate(draft, machineId)
    call
      .then((p) => {
        if (!project) {
          claimForWorkspace(p)
          // The new agent's own editor takes this one's place, with its Telegram setup on top.
          const s = useStore.getState()
          const at = s.panels.find((x) => x.id === panel.id) ?? panel
          s.apply({ type: 'project', project: p })
          s.closePanel(panel.id)
          s.openPanel('worker', p.id)
          s.updatePanel(`worker:${p.id}`, { x: at.x, y: at.y, w: at.w, h: at.h })
          return
        }
        setPatch({})
        setEdits({})
        setRemoved([])
        setAdded([])
      })
      .catch((err) => setError(cleanError(err)))
      .finally(() => setBusy(false))
  }

  const start = (s: (typeof STARTERS)[number]) => {
    set({ role: s.role, ...(!fields.name || STARTERS.some((x) => x.name === fields.name) ? { name: s.name } : {}) })
    setAdded(s.wake ? [{ ...s.wake, key: crypto.randomUUID() }] : [])
  }

  const pickFolder = () => void api.remotePickFolder().then((p) => p && setFolder(p))

  return (
    <FloatingPanel
      panel={panel}
      machineId={machineId}
      title={project ? project.name : 'New working agent'}
      meta={project ? 'working agent' : where}
      actions={
        project && (
          <button className="icon-btn" title="Agent board" onClick={() => useStore.getState().openPanel('board', machineId ?? 'local')}>
            <IconBoard />
          </button>
        )
      }
    >
      <div className="remote worker">
        {project && worker && worker.telegram.state !== 'online' && <TelegramSection project={project} worker={worker} lock={lock} />}

        <section className="remote-section">
          {!project && (
            <div className="worker-starters">
              {STARTERS.map((s) => (
                <button key={s.name} className={fields.role === s.role ? 'is-on' : ''} onClick={() => start(s)}>
                  <strong>{s.name}</strong>
                  <span>{s.hint}</span>
                </button>
              ))}
            </div>
          )}
          <label className="worker-field">
            <span className="detail-label">Name</span>
            <input className="remote-input" autoFocus={!project} maxLength={WORKER_NAME_MAX} placeholder="How it signs its messages" disabled={!!lock} value={fields.name} onChange={(e) => set({ name: e.target.value })} />
          </label>
          <label className="worker-field">
            <span className="detail-label">Role and instructions</span>
            <textarea className="remote-input" rows={5} placeholder="Who it is, what it takes care of, and when it should write to you" disabled={!!lock} value={fields.role} onChange={(e) => set({ role: e.target.value })} />
          </label>
          <div className="worker-field">
            <span className="detail-label">Model</span>
            <div className="worker-models">
              <ModelSelect value={fields.model} machineId={machineId} onChange={(model) => set({ model, effort: efforts[model] })} />
              <EffortSelect model={fields.model} value={fields.effort ?? ''} machineId={machineId} onChange={(v: EffortLevel | '') => set({ effort: v || undefined })} />
            </div>
          </div>
          <div className="worker-field">
            <span className="detail-label">Folder</span>
            {project ? (
              <span className="mono remote-meta">{project.path}</span>
            ) : (
              <div className="remote-row">
                <input className="remote-input" placeholder="Its own new folder" value={folder} onChange={(e) => setFolder(e.target.value)} />
                {/* The picker shows this machine's folders; for another machine, type one it shares. */}
                {!machineId && (
                  <button className="btn small" onClick={pickFolder}>
                    Choose
                  </button>
                )}
              </div>
            )}
          </div>
          <label className="remote-toggle">
            <input type="checkbox" checked={fields.autonomous} disabled={!!lock} onChange={(e) => set({ autonomous: e.target.checked })} />
            <span>
              <strong>Work without asking</strong>
              <span className="remote-hint">Allows its permission prompts, so it can run commands while you are away. Off, it asks you on Telegram with buttons.</span>
            </span>
          </label>
        </section>

        <section className="remote-section">
          <div className="remote-row">
            <span className="detail-label">Wakes by itself</span>
            <button className="btn ghost small" disabled={!!lock} onClick={() => setAdded((l) => [...l, { ...NEW_WAKE, key: crypto.randomUUID() }])}>
              <IconPlus size={12} />
              Add a time
            </button>
          </div>
          {!wakes.length && !added.length && <p className="remote-hint">Only when someone writes to it. It can also schedule itself: ask it to, for example &ldquo;remind me tomorrow at 9&rdquo;.</p>}
          {wakes.map((w) => (
            <WakeRow
              key={w.id}
              wake={w}
              by={w.by}
              next={edits[w.id] ? undefined : w.next}
              lock={!!lock}
              onChange={(p) => setEdits((e) => ({ ...e, [w.id]: { rule: w.rule, note: w.note, ...p } }))}
              onRemove={() => setRemoved((r) => [...r, w.id])}
            />
          ))}
          {added.map((w) => (
            <WakeRow key={w.key} wake={w} lock={!!lock} onChange={(p) => setAdded((l) => l.map((x) => (x.key === w.key ? { ...x, ...p } : x)))} onRemove={() => setAdded((l) => l.filter((x) => x.key !== w.key))} />
          ))}
          {(wakes.length > 0 || added.length > 0) && <p className="remote-hint">Symphony has to be running on {where}. A wake it missed runs once when Symphony is back.</p>}
        </section>

        {project && worker?.telegram.state === 'online' && <TelegramSection project={project} worker={worker} lock={lock} />}
      </div>
      <footer className="worker-foot">
        <span className="loop-error">{error ?? (dirty && problem) ?? ''}</span>
        <button className="btn primary" disabled={!!lock || busy || !dirty || !fields.name.trim() || !!problem} title={lock ?? undefined} onClick={save}>
          {project ? (dirty ? 'Save' : 'Saved') : 'Create, then connect Telegram'}
        </button>
      </footer>
    </FloatingPanel>
  )
}

// ---------- schedule ----------

const pad = (n: number) => String(n).padStart(2, '0')
/** A time as a datetime-local input writes it. */
const localInput = (t: number) => {
  const d = new Date(t)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function WakeRow({ wake, by, next, lock, onChange, onRemove }: { wake: WakeEdit; by?: Wake['by']; next?: number; lock: boolean; onChange: (p: Partial<WakeEdit>) => void; onRemove: () => void }) {
  const { rule } = wake
  const setKind = (kind: WakeRule['kind']) => {
    if (kind === 'daily') onChange({ rule: { kind, time: '08:00' } })
    else if (kind === 'every') onChange({ rule: { kind, minutes: 60 } })
    else onChange({ rule: { kind, at: nextWake({ kind: 'daily', time: '08:00' }, Date.now())! } })
  }
  // Monday first; no list means every day.
  const days = rule.kind === 'daily' ? (rule.days ?? [0, 1, 2, 3, 4, 5, 6]) : []
  const toggle = (d: number) => {
    if (rule.kind !== 'daily') return
    const list = days.includes(d) ? days.filter((x) => x !== d) : [...days, d]
    onChange({ rule: { kind: 'daily', time: rule.time, ...(list.length === 7 ? {} : { days: list }) } })
  }
  const hours = rule.kind === 'every' && rule.minutes % 60 === 0
  const at = next ?? (ruleProblem(rule) ? null : nextWake(rule, Date.now()))
  return (
    <div className="wake">
      <div className="wake-when">
        <select className="model" value={rule.kind} disabled={lock} onChange={(e) => setKind(e.target.value as WakeRule['kind'])}>
          <option value="daily">On days</option>
          <option value="every">Every</option>
          <option value="once">Once</option>
        </select>
        {rule.kind === 'daily' && (
          <>
            <input className="remote-input" type="time" disabled={lock} value={rule.time} onChange={(e) => onChange({ rule: { ...rule, time: e.target.value } })} />
            <span className="wake-days">
              {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                <button key={d} aria-pressed={days.includes(d)} title={DAY_NAMES[d]} disabled={lock} onClick={() => toggle(d)}>
                  {DAY_NAMES[d][0]}
                </button>
              ))}
            </span>
          </>
        )}
        {rule.kind === 'every' && (
          <>
            <input className="remote-number" type="number" min={hours ? 1 : MIN_REPEAT_MINUTES} disabled={lock} value={(hours ? rule.minutes / 60 : rule.minutes) || ''} onChange={(e) => onChange({ rule: { kind: 'every', minutes: Math.round(Number(e.target.value)) * (hours ? 60 : 1) } })} />
            <select className="model" value={hours ? 'h' : 'm'} disabled={lock} onChange={(e) => onChange({ rule: { kind: 'every', minutes: e.target.value === 'h' ? 60 : 30 } })}>
              <option value="m">minutes</option>
              <option value="h">hours</option>
            </select>
          </>
        )}
        {rule.kind === 'once' && <input className="remote-input" type="datetime-local" disabled={lock} value={Number.isFinite(rule.at) ? localInput(rule.at) : ''} onChange={(e) => onChange({ rule: { kind: 'once', at: new Date(e.target.value).getTime() } })} />}
        <span className="spacer" />
        <button className="icon-btn" title="Remove" disabled={lock} onClick={onRemove}>
          <IconClose />
        </button>
      </div>
      <input className="remote-input" placeholder="What it does then" disabled={lock} value={wake.note} onChange={(e) => onChange({ note: e.target.value })} />
      <span className="remote-meta">
        {at ? `next ${describeTime(at)}` : ''}
        {by === 'agent' && `${at ? ' · ' : ''}set by the agent`}
      </span>
    </div>
  )
}

// ---------- Telegram ----------

/** The agent's bot: connect one, pair it with you, or disconnect it. */
function TelegramSection({ project, worker, lock }: { project: Project; worker: WorkerInfo; lock: string | null }) {
  const t = worker.telegram
  // Telegram lets a connected agent's bot create the next one, which saves the trip to BotFather.
  const helper = useStore((s) => Object.values(s.projects).find((p) => p.id !== project.id && p.machineId === project.machineId && p.worker?.telegram.state === 'online'))
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = (call: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    call()
      .then(() => setToken(''))
      .catch((err) => setError(cleanError(err)))
      .finally(() => setBusy(false))
  }
  const drop = () => run(() => api.workerTelegram(project.id, null))
  const off = (label: string) => (
    <button className="btn ghost small" disabled={!!lock || busy} onClick={drop}>
      {label}
    </button>
  )

  return (
    <section className="remote-section">
      <span className="detail-label">Telegram</span>
      {(error ?? t.error) && <p className="loop-error">{error ?? t.error}</p>}
      {t.state === 'online' ? (
        <div className="remote-row">
          <span>
            <span className="mono">@{t.bot}</span> <span className="remote-meta">{t.owner ? `talks only to ${t.owner}` : ''}</span>
          </span>
          <button className="btn small" onClick={() => open(`https://t.me/${t.bot}`)}>
            Open chat
          </button>
          {off('Disconnect')}
        </div>
      ) : (t.state === 'unpaired' || t.state === 'creating') && t.link ? (
        <div className="worker-pair">
          <Qr text={t.link} />
          <div>
            <p>{t.state === 'creating' ? `Scan this with your phone and confirm the new bot in Telegram. ${project.name} connects by itself.` : `Scan this with your phone and press Start. From then on, @${t.bot} talks only to you.`}</p>
            <div className="worker-models">
              <button className="btn signal" onClick={() => open(t.link!)}>
                Open in Telegram
              </button>
              {off(t.state === 'creating' ? 'Cancel' : 'Disconnect')}
            </div>
          </div>
        </div>
      ) : t.bot ? (
        <div className="remote-row">
          <span>
            <span className="mono">@{t.bot}</span> <span className="remote-meta">{worker.paused ? 'offline while the agent is paused' : t.state === 'connecting' ? 'connecting' : 'not connected'}</span>
          </span>
          {off('Disconnect')}
        </div>
      ) : (
        <>
          {helper && (
            <div className="remote-row">
              <span className="remote-hint">{helper.name} can create the bot for {project.name}. You confirm it in Telegram.</span>
              <button className="btn primary small" disabled={!!lock || busy} onClick={() => run(() => api.workerTelegramCreate(project.id))}>
                Create its bot
              </button>
            </div>
          )}
          <p className="remote-hint">
            {helper ? 'Or make one yourself: open' : `${project.name} needs a Telegram bot of its own. Open`}{' '}
            <button className="link" onClick={() => open('https://t.me/BotFather')}>
              @BotFather
            </button>
            , send <span className="mono">/newbot</span>, choose a name, and paste the token it answers with.
          </p>
          <div className="remote-row">
            <input
              className="remote-input"
              type="password"
              autoComplete="off"
              placeholder="123456789:AAE…"
              disabled={!!lock || busy}
              value={token}
              onChange={(e) => setToken(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && token.trim() && run(() => api.workerTelegram(project.id, token))}
            />
            <button className="btn small" disabled={!!lock || busy || !token.trim()} onClick={() => run(() => api.workerTelegram(project.id, token))}>
              {busy ? 'Connecting…' : 'Connect'}
            </button>
          </div>
        </>
      )}
    </section>
  )
}

function Qr({ text }: { text: string }) {
  const [src, setSrc] = useState('')
  const latest = useRef(text)
  useEffect(() => {
    latest.current = text
    void QRCode.toDataURL(text, { margin: 1, width: 288, color: { dark: '#131312', light: '#e9e5dc' } }).then((url) => latest.current === text && setSrc(url))
  }, [text])
  return src ? <img className="worker-qr" src={src} alt="QR code of the Telegram link" /> : <span className="worker-qr" />
}
