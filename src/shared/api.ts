// The bridge the renderer talks to (exposed as window.symphony by the preload script).
import type {
  AppSnapshot,
  ApprovalDecision,
  AuditEntry,
  BoardPost,
  FolderListing,
  GitFileDiff,
  GitFileStat,
  GitStats,
  MainEvent,
  Note,
  Point,
  Project,
  MachineColor,
  EffortLevel,
  ImageInput,
  LoopDecision,
  LoopDraft,
  LoopFile,
  LoopInfo,
  ReferenceFile,
  RemoteStatus,
  TranscriptItem,
  WorkerDraft,
  Workspace
} from './types'

/**
 * Requests that name a project, session, loop, skill or terminal go to the machine that owns it.
 * Those that name nothing a machine owns take an optional trailing machineId (missing means this
 * machine); see MACHINE_ARG in remote.ts.
 */
export interface InvokeApi {
  snapshot(): Promise<AppSnapshot>
  /** Without a path, shows the folder picker. A remote machine needs a path (from its folder browser). */
  addProject(path?: string, machineId?: string): Promise<Project | null>
  removeProject(id: string): Promise<void>
  moveNode(id: string, position: Point): Promise<void>
  /** Glyph color for a machine's nodes ('local' for this one); null clears it. Kept on this machine. */
  setMachineColor(machineId: string, color: MachineColor | null): Promise<void>
  /** Sticky notes stay on this machine; moveNode moves them. */
  noteCreate(position: Point): Promise<Note>
  noteUpdate(id: string, text: string): Promise<void>
  noteDelete(id: string): Promise<void>
  /** Workspaces stay on this machine. Create adds one and selects it. */
  workspaceCreate(): Promise<Workspace>
  workspaceSelect(id: string): Promise<void>
  /** A new name for a workspace (trimmed; at most WORKSPACE_NAME_MAX characters). */
  workspaceRename(id: string, name: string): Promise<void>
  /** Moves a project, note or loop to a workspace. */
  workspaceAssign(nodeId: string, workspaceId: string): Promise<void>
  /** optimize false: start the task session with the prompt as written, without /optimize-prompt. */
  startPipeline(projectId: string, prompt: string, model: string, effort?: EffortLevel, images?: ImageInput[], optimize?: boolean): Promise<void>
  startConfigSession(targetId: string, prompt: string, model: string, effort?: EffortLevel, images?: ImageInput[]): Promise<void>
  sendMessage(sessionId: string, text: string, images?: ImageInput[]): Promise<void>
  stopSession(sessionId: string): Promise<void>
  dismissSession(sessionId: string): Promise<void>
  transcript(sessionId: string): Promise<TranscriptItem[]>
  /** Null when applied; otherwise why not (it was already answered elsewhere). */
  respondApproval(sessionId: string, requestId: string, decision: ApprovalDecision, message?: string): Promise<string | null>
  respondQuestion(sessionId: string, requestId: string, answers: Record<string, string>): Promise<string | null>
  gitStats(projectId: string): Promise<GitStats>
  /** staged: the file from GitStats.staged (HEAD vs index), else from unstaged (index vs working tree). */
  gitFileDiff(projectId: string, file: GitFileStat, staged: boolean): Promise<GitFileDiff>
  gitBranches(projectId: string): Promise<string[]>
  gitSwitch(projectId: string, branch: string): Promise<void>
  /** Paths relative to the project folder; ['.'] is every change in it. */
  gitStage(projectId: string, paths: string[]): Promise<void>
  gitUnstage(projectId: string, paths: string[]): Promise<void>
  /** Commits what is staged. */
  gitCommit(projectId: string, message: string): Promise<void>
  /** Files in the project's .claude-references folder, newest first. */
  referenceList(projectId: string): Promise<ReferenceFile[]>
  /**
   * Saves a file (base64 contents, so it reaches a remote machine's project too) into the project's
   * .claude-references folder. The same name and content returns the file already there.
   */
  referenceAdd(projectId: string, name: string, data: string): Promise<ReferenceFile>
  referenceDelete(projectId: string, name: string): Promise<void>
  readSkill(skillId: string): Promise<{ path: string; content: string }>
  readClaudeMd(projectId: string): Promise<{ path: string; content: string; exists: boolean }>
  /** Opens a project's folder in this machine's file manager (Explorer, Finder). This machine's projects only. Returns an error or null. */
  openProjectFolder(projectId: string): Promise<string | null>
  writeClaudeMd(projectId: string, content: string): Promise<string>
  /** Every connected machine without a machineId ('local' for this one only). */
  refreshConfig(machineId?: string): Promise<void>
  ghLogin(machineId?: string): Promise<void>
  setDefaultModel(model: string, machineId?: string): Promise<void>
  /** Remember the effort for a model; null forgets it (back to the model's default). */
  setModelEffort(model: string, effort: EffortLevel | null, machineId?: string): Promise<void>
  /** Remember the composer's "Optimize prompt" choice. */
  setOptimizePrompts(on: boolean): Promise<void>
  refreshUsage(): Promise<void>
  /** Start a terminal in a project's folder, or the machine's home folder when projectId is null. */
  /** Returns the shell's display name, e.g. "PowerShell". */
  termStart(id: string, projectId: string | null, cols: number, rows: number, machineId?: string): Promise<string>
  termWrite(id: string, data: string): Promise<void>
  termResize(id: string, cols: number, rows: number): Promise<void>
  termKill(id: string): Promise<void>
  /** A loop on a machine (this one when machineId is missing); its folder paths are paths there. */
  loopCreate(draft: LoopDraft, machineId?: string): Promise<LoopInfo>
  /** Only while the loop is not running. */
  loopUpdate(id: string, draft: LoopDraft): Promise<LoopInfo>
  loopDelete(id: string): Promise<void>
  /** Starts a draft/stopped/done loop at its start step, or resumes a paused one at its current step. */
  loopStart(id: string): Promise<void>
  loopStop(id: string): Promise<void>
  loopDecide(id: string, decision: LoopDecision): Promise<void>
  /** The files in one of a loop's folders, for review. */
  loopFiles(id: string, folderId: string): Promise<LoopFile[]>
  /** Opens a file from a loop folder in this machine's default app (viewable types only). Returns an error or null. */
  loopOpenFile(id: string, folderId: string, path: string): Promise<string | null>
  /** A working agent: a project with a role, its own Telegram bot and a schedule. */
  workerCreate(draft: WorkerDraft, machineId?: string): Promise<Project>
  workerUpdate(projectId: string, draft: WorkerDraft): Promise<Project>
  workerPause(projectId: string, paused: boolean): Promise<void>
  /** Wake it now, as if its schedule had. */
  workerWake(projectId: string): Promise<void>
  /** Connects the bot of a BotFather token, or disconnects the agent from Telegram with null. */
  workerTelegram(projectId: string, token: string | null): Promise<void>
  /** Lets an agent already on Telegram create this one's bot; the agent then shows the link to open. */
  workerTelegramCreate(projectId: string): Promise<void>
  /** The machine's agent board, oldest first. */
  boardList(machineId?: string): Promise<BoardPost[]>
  /** Write on the board as yourself; `to` is an agent's project id, or null for everyone. */
  boardPost(post: { to: string | null; text: string }, machineId?: string): Promise<void>
  /**
   * A stored file as a data URL, for viewing. `ownerId` is the session or loop it belongs to (it
   * says which machine has it); a remote file is fetched once and kept here.
   */
  asset(ownerId: string, assetId: string): Promise<string>
  /** Opens a stored file in this machine's default app (PDFs and other non-image files). Returns an error or null. */
  openAsset(ownerId: string, assetId: string): Promise<string | null>
  /** Allow Claude Code permission prompts without asking (not questions, not prompts forced by your own ask rules). */
  setAutoApprove(on: boolean, machineId?: string): Promise<void>
  /** Ask the OS for microphone access where needed (macOS). */
  micAccess(): Promise<boolean>
  /** Clean up dictated text with Claude Haiku (filler words, punctuation, misheard terms). */
  refineDictation(text: string): Promise<string>
  /** Language to transcribe in (Claude Code's `language` setting, else English). */
  dictationLanguage(): Promise<string>
  /** A terminal running the bundled Claude Code binary with /login. */
  claudeLogin(id: string, cols: number, rows: number): Promise<string>
  /** A request to a tool's core on a machine (this one when machineId is missing); see src/main/tools.ts. */
  toolCall(tool: string, method: string, args: unknown[], machineId?: string): Promise<unknown>
  /** A request to the part of a tool that runs on this machine, for the person at it. Never routed. */
  toolLocal(tool: string, method: string, args: unknown[]): Promise<unknown>

  // ---------- remote orchestration (never routed) ----------
  remoteStatus(): Promise<RemoteStatus>
  /** This machine as orchestrator: listen for remote machines on the local network. */
  remoteSetOrchestrate(on: boolean): Promise<void>
  /** This machine as remote: let a paired orchestrator control it. */
  remoteSetRemoteMode(on: boolean): Promise<void>
  /** Remote side: ask the orchestrator at host[:port] to pair. */
  remotePair(address: string): Promise<void>
  /** Accept or reject a pairing code: a machine id on the orchestrator, 'orchestrator' on the remote side. */
  remotePairDecision(id: string, accept: boolean): Promise<void>
  /** Forget a paired machine (or, on the remote side, 'orchestrator'). */
  remoteRevoke(id: string): Promise<void>
  /** Remote side: end the link now; the window becomes editable. */
  remoteDisconnect(): Promise<void>
  remoteSettings(patch: { graceSeconds?: number; sharedFolders?: string[]; terminals?: boolean; port?: number }): Promise<void>
  /** Native folder picker for a shared folder. */
  remotePickFolder(): Promise<string | null>
  remoteAudit(): Promise<AuditEntry[]>
  /** Folders a remote machine shares (no path) or the subfolders of one. */
  remoteBrowse(machineId: string, path?: string): Promise<FolderListing>
}

export const INVOKE_METHODS: (keyof InvokeApi)[] = [
  'snapshot',
  'addProject',
  'removeProject',
  'moveNode',
  'setMachineColor',
  'noteCreate',
  'noteUpdate',
  'noteDelete',
  'workspaceCreate',
  'workspaceSelect',
  'workspaceRename',
  'workspaceAssign',
  'startPipeline',
  'startConfigSession',
  'sendMessage',
  'stopSession',
  'dismissSession',
  'transcript',
  'respondApproval',
  'respondQuestion',
  'gitStats',
  'gitFileDiff',
  'gitBranches',
  'gitSwitch',
  'gitStage',
  'gitUnstage',
  'gitCommit',
  'referenceList',
  'referenceAdd',
  'referenceDelete',
  'readSkill',
  'readClaudeMd',
  'openProjectFolder',
  'writeClaudeMd',
  'refreshConfig',
  'ghLogin',
  'setDefaultModel',
  'setModelEffort',
  'setOptimizePrompts',
  'refreshUsage',
  'termStart',
  'termWrite',
  'termResize',
  'termKill',
  'loopCreate',
  'loopUpdate',
  'loopDelete',
  'loopStart',
  'loopStop',
  'loopDecide',
  'loopFiles',
  'loopOpenFile',
  'workerCreate',
  'workerUpdate',
  'workerPause',
  'workerWake',
  'workerTelegram',
  'workerTelegramCreate',
  'boardList',
  'boardPost',
  'asset',
  'openAsset',
  'setAutoApprove',
  'micAccess',
  'refineDictation',
  'dictationLanguage',
  'claudeLogin',
  'toolCall',
  'toolLocal',
  'remoteStatus',
  'remoteSetOrchestrate',
  'remoteSetRemoteMode',
  'remotePair',
  'remotePairDecision',
  'remoteRevoke',
  'remoteDisconnect',
  'remoteSettings',
  'remotePickFolder',
  'remoteAudit',
  'remoteBrowse'
]

export interface SymphonyBridge extends InvokeApi {
  onEvent(cb: (e: MainEvent) => void): () => void
  /** Absolute path of a file/folder dropped onto the window. */
  pathForFile(file: File): string
  platform: string
}
