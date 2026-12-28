# Symphony

A desktop app that orchestrates Claude Code sessions across the projects on one machine, and on
other machines on your network. Sessions are listed like a chat history, newest first, grouped by
project; workspaces in the sidebar each hold their own projects, loops and sticky notes, and every
session is tagged with the machine it runs on. Everything is monochrome except one color, safety
orange, which appears only when something is waiting for you.

## Run it

Prerequisites:

- Node.js 22.12 or newer and npm
- git on `PATH`
- Claude Code signed in with a Claude subscription (Pro, Max, Team or Enterprise), the same login
  the `claude` CLI uses. Symphony runs only on that subscription and refuses API-key or
  cloud-provider billing (see "Subscription only" below). Symphony runs the Claude Code binary that
  ships with the Agent SDK, so a separate CLI install is not required.
- Optional: [GitHub CLI](https://cli.github.com) (`gh`) for the GitHub identity feature. Symphony
  can sign you in to gh from the machine's entry in the sidebar, so no terminal is needed for that either.
- Tools (see "Tools" below) can need more; each one's documentation lists what.

```bash
npm install
npm run dev     # development, with hot reload for the UI
npm start       # production build, then launch
```

Other scripts:

| Script | What it does |
|---|---|
| `npm run build` | Build main, preload and renderer into `out/` |
| `npm run typecheck` | Type-check the main process and the UI |
| `npm run drive` | Launch the built app under Playwright and accept test commands over HTTP (see `scripts/drive.mjs`) |
| `npm run headless -- <command>` | Run this machine as a remote machine without Electron or a window (see "Headless remote machine" below) |
| `npm test` | Protocol, control and security tests of remote orchestration and of the Mobile UI phone preview, loop tests, working-agent tests, and Images tests (`test/`), under plain Node |

`npm run dev` and `npm start` go through `scripts/run.mjs`, which clears `ELECTRON_RUN_AS_NODE`.
VS Code and other Electron-based tools export that variable to the processes they spawn, and it
makes Electron start as plain Node.

The app keeps its projects, sessions and transcripts in Electron's userData folder
(`%APPDATA%\symphony` on Windows, `~/Library/Application Support/symphony` on macOS). Set
`SYMPHONY_USER_DATA` to use a different folder, for example for test runs.
`SYMPHONY_MACHINE_NAME` overrides the machine name remote orchestration shows, and
`SYMPHONY_REMOTE_LOOPBACK=1` keeps remote orchestration on 127.0.0.1 without mDNS, so two instances
on one machine can be tested without touching the network or the firewall.
`SYMPHONY_AGENTS_DIR` moves the folders made for working agents (default `~/symphony-agents`), and
`SYMPHONY_TELEGRAM_API` replaces `https://api.telegram.org`, for a stand-in server in tests.

## Using it

| To | Do this |
|---|---|
| Find your way around | The sidebar lists the workspaces (click one to switch, + to add one) and the machines. The main area lists the selected workspace: its sticky notes, then each project with its sessions newest first, then its loops. Each workspace shows how many sessions it has, and in orange how many wait for you |
| Rename a workspace | The pencil that appears when you hover a workspace in the sidebar, or double-click it. Enter saves, Escape cancels |
| Add a project | The folder button under This PC in the sidebar lets you pick a folder (under a remote machine, one of the folders it shares), or drop a folder onto the window. It joins the selected workspace |
| Add a working agent | The agent button under a machine in the sidebar: give it a name, a role and a model, then connect its Telegram bot (see Working agents below) |
| Open a terminal | The terminal button on a project's header opens PowerShell in that folder; the one under a machine in the sidebar (This PC, or a remote machine that allows terminals) opens it in that machine's home folder. Each click opens another floating terminal; closing one ends its shell |
| Minimize a window | The − in its header. It waits as a chip at the bottom of the list (click to restore); a minimized terminal or session keeps running |
| Check Claude usage | The meter at the bottom of the sidebar shows the 5-hour, weekly and weekly-per-model (Fable) windows as bars; click it for exact percentages and reset times |
| Start work | **New session** on a project's header (or right-click the header), type a prompt, pick a model and its effort, **Start** (Ctrl/⌘+Enter) |
| Set effort | The picker next to the model lists only the levels that model accepts (low, medium, high, extra-high, max) and is hidden for models without effort, such as Haiku. Each model remembers its own effort; "Default effort" leaves it to Claude Code |
| Build a loop | The loop button under a machine in the sidebar (This PC, or a remote machine) opens the loop editor for a loop on that machine (see Loops below). The workspace's loops are listed under **Loops**; click one to open it |
| Use a tool | The tools button at the bottom of the sidebar lists the tools; pick one to open its panel. The panel covers every machine, and when you run something you pick the machine it runs on (see Tools below) |
| Approve automatically | The double-check button under a machine in the sidebar (This PC, or a remote machine). While it is on (bone white, and for this PC "auto-approving" next to the Symphony mark), Claude Code permission prompts on that machine are allowed without asking, and any waiting ones are released. It is off every time Symphony starts |
| Dictate a prompt | The mic button in the prompt bubble, a session's reply box or a loop step. Click, speak (the words appear dimmed as you speak), click again; the text is cleaned up and inserted where the cursor was. Escape cancels while listening |
| Attach images | Paste them (Ctrl/⌘+V) into the prompt bubble or a session's reply box. Thumbnails appear above the text; hover one to remove it. A reply can be just images |
| Add reference files | Drop files onto a project's section of the list (also on a remote machine) to save them in its `.claude-references` folder, or drop them on the prompt bubble or a session's reply box to save them and mention them where the cursor is (`@.claude-references/mockup.png`). The project's references are listed as chips under the prompt: click one to mention it, hover for × to delete it. Names are made safe for mentions (spaces become dashes), the same file dropped twice is kept once, and the folder has its own `.gitignore`, so references never show up as changes. Up to 20 MB per file |
| Watch or answer a session | Click its row. Approvals, questions and replies all happen in that view |
| Watch a subagent | Click its row (it is listed under its session while it runs) |
| See what a session made | Ask for it ("take a screenshot of the home screen"). Claude shows files with its `show_files` tool: images appear in the session view (click for the full-window viewer, ← → between images), PDFs and other files open in their default app. Images Claude reads itself, such as its own screenshots, appear under that tool call |
| See uncommitted changes | Click the branch and `+n −n` counts on a project's header |
| Stage, switch branch or commit | In that changes view, files are listed under **Staged** and **Changes**; the + and − on a file (or on a heading, for all of them) stage and unstage it. Pick a branch in the header, or write a message and **Commit** (Ctrl/⌘+Enter) to commit what is staged |
| Edit CLAUDE.md | Click the page icon on a project's header. Save with Ctrl/⌘+S |
| Open a project's folder | The open-folder button on the header of a project on this PC opens it in File Explorer (Finder on macOS). Remote projects don't have it: the folder would open on that machine's screen |
| Sign in to GitHub | Click "sign in to GitHub" under the machine in the sidebar, which otherwise shows the account gh uses there; Symphony shows the one-time code and opens the browser |
| Write a sticky note | **New note** at the top of the list. Notes are markdown: click one to edit, click away to see it rendered; a note left empty is deleted. Each workspace has its own |
| Pick a machine's color | Right-click the machine in the sidebar. Its tags and status shapes take that color |
| Fold a project | Click its name (or the chevron beside it) to fold or show its sessions. A project shows its running sessions and its six latest finished ones; **Show earlier** lists the rest |
| Remove a project or a finished session | Trash icon on the project's header (hover) or in the session view |

How to read the list without reading text:

| Look | Meaning |
|---|---|
| Thin arc rotating around the shape | Working |
| Solid orange square, one damped shake | Needs your input (Claude asked a question, or a remote machine asks to pair) |
| Solid orange diamond, one damped shake | Needs your approval |
| Outline, dimmed row | Finished |
| Dashed circle | The `/optimize-prompt` step of the pipeline |
| A face | A working agent: eyes closed while it sleeps, open while it works |
| Circle with a slash, dashed machine tag | The machine is offline, asleep or quit (see Remote machines) |

A project takes the most urgent state of its sessions, and a session takes the state of its
subagents, so a single orange shape anywhere tells you where to look.

### The prompt pipeline

A prompt typed on a project first runs as `/optimize-prompt <prompt>` in a session with the model you
picked. When that session finishes, Symphony takes the fenced block under `## Optimized prompt` in its
reply and starts a new session with that text as its first message, using the same model and effort. The
optimize session's row fades out a few seconds later. If the reply has no such block, Symphony sends your
original prompt and leaves a note in the new session saying so.

Pasted images skip the optimize step's message: Claude Code only runs a slash command when the
message is plain text, so the optimizer is told that images are attached (and keeps references to
them), and the images go with the optimized prompt to the new session. Images larger than
1568 px on the long edge, the size Claude works at, are scaled down before sending; the transcript
keeps small thumbnails. If the optimize session fails, its
row stays so you can open it.

## Working agents

A working agent is a project that wakes by itself. It has a name, a role in your words, a model, a
schedule and its own Telegram bot; otherwise its sessions are sessions like any other. It works only
while its machine is on and Symphony is running there.

**Make one.** The agent button under a machine opens the editor. Start from one of the four roles or
write your own, pick a model, and optionally a folder to work in (without one it gets a new folder
under `~/symphony-agents`, where it may edit files without asking). It joins the selected workspace.

**Connect Telegram.** Each agent needs its own bot, because the bot is what carries its name.

1. For the first agent, open [@BotFather](https://t.me/BotFather), send `/newbot`, and paste the token
   into the editor.
2. Scan the QR code (or **Open in Telegram**) and press Start. The bot now talks only to you, in that
   private chat; everybody else is ignored.
3. Further agents can skip BotFather: **Create its bot** lets a connected agent's bot create the new
   one, and you only confirm it in Telegram.

**What wakes it**

| Event | What happens |
|---|---|
| A Telegram message (text, photos, files) | It works on it and its answer is sent to you. Messages that arrive while it works get 👀 and are handed over together afterwards |
| Its schedule | It runs the note of that entry, and writes to you only if it has something to say. A wake missed while Symphony was closed runs once at the next start |
| A message on the agent board | It reads it and answers there if needed. Agents on one machine know each other's names and roles. An exchange between agents stops waking them after 20 messages, so two agents cannot keep each other busy forever |
| You, in the window | **Message** opens its main chat, where all of the above arrives. Right-click the header for a separate session |

The agent can send you messages, images, videos, GIFs and files, and change its own schedule ("remind
me tomorrow at 9"). It keeps what it should remember in `NOTES.md` in its folder.

Permission prompts and questions of a turn that did not start in the window come to Telegram as
buttons; a question can also be answered in words. **Work without asking** allows the prompts instead,
except those your own ask rules force. In Telegram, `/status` says what it is doing and what is
scheduled, `/stop` stops it, and `/new` starts a fresh conversation.

On the header: the bell wakes it now, pause takes its bot offline and holds everything, the pencil
edits it. The two speech bubbles under a machine open the agent board, where you can post too.

Bot tokens are sealed with the OS keychain in `agents.json` in the userData folder and never reach the
window. Telegram bot chats are not end-to-end encrypted: Telegram can read what you and your agents
write.

## Loops

A loop is a graph of steps that belongs to one machine and runs there, until it reaches a step with
no way out. Each step is either an **agent step** (a prompt that runs as its own Claude Code
session) or a **human review** (you decide). Example: build the report, check it against the
design, and you approve; the check can send the work back to the build. Create a loop with the loop
button under a machine in the sidebar; it is listed under **Loops** in the selected workspace.

- **The editor.** The loop panel holds the loop's graph. Add agent steps, human reviews and
  folders, drag them into place, and connect them: from a step's right side to the step that comes
  next, and from its `session`, `input` or `output` handle to a folder. Click a step, folder or
  connection to edit or remove it below the graph. **Start here** on a step makes it the one every
  run starts at. A new loop starts as one agent step and one review, wired to three folders.
- **Folders.** Steps share work only through folders; nothing else is handed over. Every agent step
  has a **session folder** (its working folder: the session's CLAUDE.md, settings and GitHub
  identity come from there), an **input folder** it reads from (not its session folder), and an
  **output folder** it writes to. A human review has an input folder: what you review. Several
  steps can use one folder, so two steps can write to one output folder that a third reads. A
  folder is **temporary** (created for the loop in Symphony's data folder on that machine, kept
  between runs, deleted with the loop) or an **existing folder** you pick by its path on that
  machine (a remote machine accepts only paths inside its shared folders). **+ Subfolder** nests a
  folder inside another; it is temporary when the folder it lives in is.
- **Edges and prompts.** Click a step-to-step edge to give it a prompt. When the loop moves along
  that edge, the prompt goes in front of the next step's own prompt. Each agent step's first message
  also gives it the paths of its input and output folders, and the session may read and write both.
- **Routing.** A step with no way out finishes the loop when it ends; a step with one way out moves
  on along it. An agent step with several ways out picks one by calling the `loop_route` tool
  Symphony gives it, with the number of the next step. At a human review the loop's row turns into
  the orange square, and the loop panel shows your instructions and the files in the review's input
  folder (click one to open it here, also from a remote machine). You approve (the loop moves on,
  or finishes if the review has no way out; with several ways out you pick one), or send the loop
  back to an agent step it has already run, with a prompt that goes in front of that step's own.
- **Prompt improvement.** When a loop starts, all agent-step prompts go through `/optimize-prompt`
  in parallel, each in its step's session folder, with a note that they are loop steps. The results
  are cached and reused on later runs until you edit the step. Click a step while the loop runs to
  see both versions.
- **Limits and pauses.** A loop pauses after a number of agent runs in a row without a human
  decision (12 by default, set in the editor). It also pauses when a step with several ways out
  ends without routing even after one reminder, when you stop a step's session, when a step's
  existing folder is missing, or when Symphony closes mid-step. A paused loop asks you to continue,
  rerun the step, send the loop back, or stop.
- **In the list.** Only the running step's session is shown, under the loop's row; earlier runs
  are listed in the loop's history with "Open session". Loops saved before loops were graphs load
  as a chain of their steps, on their old project's machine, with the project folder as every agent
  step's session folder; give their steps input and output folders before running them again.

## Tools

A tool is a module of this repo with its own logic, skills, agent tools and panel, for getting one
kind of work done. Tools belong to Symphony, not to a machine: pick one from the tools button in the
dock, and its panel shows what it has on every machine. Each time you run it, you pick the machine it
runs on (this PC, or a remote machine); that run's files and sessions live there, and its sessions
appear in the list like any other. Each tool documents what it does, what it needs (API keys,
browsers, SDKs that Symphony itself does not) and how to use it:

| Tool | What it does |
|---|---|
| [Mobile UI](src/tools/mobile-ui/README.md) | A UI recipe of a mobile app (a working web replica and its documentation with screenshots), previewed full screen on your phone, where you select a component or view and ask Claude to change it |
| [Images](src/tools/images/README.md) | Images, cut-outs, icons and die-cut stickers from Gemini image models, from prompts and reference images, downloaded one by one or as a zip. Needs a Gemini API key, set in its panel |

How tools fit in:

- **One folder each.** `src/tools/<id>/` holds the tool's code, its `README.md`, and whatever it
  copies or serves (skills, templates, pages). It is registered once for the main process
  (`src/main/tools.ts`) and once for the window (`src/renderer/src/tools.ts`). Its panel uses
  `MachineSelect` (`components/ToolMenu.tsx`) to let you pick the machine a run goes to.
- **Two parts.** The tool's **core** runs inside the core of the machine it is used on and keeps its
  state there; the window reaches it with one request, `toolCall(tool, method, args, machineId)`,
  which goes over the link like every other request, so a tool works on remote machines without
  remote code of its own. Its state rides along with the snapshot and in `tool` events. A tool may
  also have a **local part**, which runs on the machine with the window (`toolLocal`, never routed),
  for things that belong where the user is, such as Mobile UI's phone preview server.
- **On remote machines**, every tool request that changes something is written to the audit log
  (methods named `get…` only read and are left out), and the read-only rule applies as for
  everything else.

## Files shown in sessions

Every session (except the optimize step) has a `show_files` tool, and its system prompt says that
the user watches from Symphony's window, possibly on another computer, so a file only reaches them
through that tool. Shown files are copied into an asset store in Symphony's data folder, named
by the SHA-256 of their content (images, PDFs, HTML and text; up to 20 files at a time, 20 MB
each). Transcripts carry only a reference and a small preview made with
Electron's `nativeImage` (PDF previews come from the OS thumbnailer on macOS and Windows). For a
remote machine, the orchestrator fetches each file once, checks it against its hash, keeps it in
its own store, and fetches new files as soon as they appear, so they can still be reviewed while
that machine sleeps.

Files are deleted with what showed them: removing a session (or its project) deletes its files,
unless another session still refers to the same file. The orchestrator records which remote
session each of its copies belongs to (`remote-files.json`), and deletes a copy once those are gone,
including ones removed while the link was down (noticed at the resync) or when the machine is
revoked. A minute after startup, a sweep deletes stored files that nothing refers to and that are
older than ten minutes, in case Symphony quit in the middle of a cleanup.

## Remote machines

Symphony on one machine (the **orchestrator**, e.g. a Windows PC) can drive Symphony on other
machines on the same local network (**remote machines**, e.g. MacBooks). Sessions, project files,
git and each machine's own Claude Code login stay on that machine; the orchestrator only prompts,
watches, approves and reviews. Every machine runs the same Symphony app from this repo; no SSH
server, system service or overlay network is needed.

Set up, once per remote machine:

1. On the orchestrator: the remote-machines button in the dock, then **Orchestrate other machines**.
   It listens on its local-network addresses (port 47821) and advertises itself over mDNS. Windows
   asks once to allow Symphony through its firewall.
2. On the remote machine: `npm install`, `npm start`, and sign in to Claude Code (**Sign in to
   Claude** in the same panel runs the Claude Code binary that ships with Symphony, if there is no
   `claude` command). Turn on **Let a Symphony on this network orchestrate this machine**, pick the
   orchestrator from the list (or enter its address), and pick the shared folders.
3. Both screens show a 6-digit code. Accept on both when they match. From then on the two accept
   only each other (pinned certificates, mutual TLS); the remote machine dials out, so no port is
   opened on it.

On the orchestrator each remote machine is listed in the sidebar under This PC, and its projects,
sessions and loops are in the list like local ones, each tagged with the machine's name. Everything works as for local
projects: the prompt pipeline with live thinking and tool calls, approvals and questions, replies,
loops (including human steps; files in their folders are fetched and opened here), the diff
viewer, CLAUDE.md, and terminals if the remote machine allows them. Its entry in the sidebar,
like This PC's, carries that machine's auto-approve toggle, a button for a new loop on it, the folder browser for adding a
project from its shared folders, a terminal button, and its battery when it runs on battery. The
usage meter is this machine's only; remote machines stop polling usage while linked. A repo cloned on two machines is two separate projects.

While linked, the remote machine's own window is read-only (enforced by its core, not only its
UI), with a banner naming the orchestrator and a **Disconnect** button that always works. If the
link drops without a goodbye, it stays read-only for a grace period (2 minutes by default,
settable, 0 to turn it off) while it redials. If the same approval is answered on both sides, the
first answer wins and the other side is told so.

Offline machines are unmistakable but never orange: the machine in the sidebar turns into a broken
ring labelled "offline", "asleep" or "quit" with the time, its tag on every session, project and loop
turns dashed and says "offline", "asleep" or "quit", its rows fade, and open panels say they show the last known state, with every action disabled. On return
the orchestrator takes a fresh snapshot and fetches open transcripts again; requests interrupted by
a drop are resent with the same id and run once. What the orchestrator knows about each machine is
saved, so after a restart every paired machine appears at once, offline, with its last state.

**Needs you**: the count at the end of the dock lists every waiting approval, question, human loop
step and pairing request on every machine, oldest first. Ctrl/⌘+J opens the oldest; pressing it
again moves to the next.

### Headless remote machine

A machine that cannot run Electron (a server without a display, a container, a VM over SSH) can
still be a remote machine. `npm run headless` runs Symphony's core and the remote machine's link
under plain Node, with no window, controlled from the command line. The orchestrator sees it like
any other remote machine and drives it the same way. The orchestrator itself is always the app.

```bash
npm install                                    # Electron's binary is only downloaded when the app is first launched
npm run headless -- login                      # sign in to Claude Code, once
npm run headless -- share ~/code ~/work        # the folders projects can be added from (default: home)
npm run headless -- terminals on               # optional
npm run headless -- pair 192.168.1.20          # or no address, to find the orchestrator over mDNS
```

`pair` shows the 6-digit code and asks you to accept it in the terminal; accept on the orchestrator
too. The client then serves the orchestrator until you stop it (Ctrl+C or SIGTERM, which sends
`quit`). After that, `npm run headless` (or `npm run headless -- run`) starts it again and redials
the paired orchestrator. Run it under the OS's service manager (systemd, launchd, a scheduled task)
to keep it up. `status` shows the settings, `log` the audit log, and `unpair` forgets the
orchestrator. Settings are read when the client starts, so stop it before changing them. The client
exits when the orchestrator revokes it.

It keeps its data in `~/.symphony-headless` (or `SYMPHONY_USER_DATA`), apart from the app's. It
differs from the app in these ways:

- **Device key.** Plain Node cannot reach the OS keychain, so the private key is stored unencrypted,
  the way SSH stores its keys. The data folder is created readable by its owner only (mode 700 on
  macOS and Linux; on Windows the profile folder's permissions apply).
- **Power.** It does not prevent idle sleep and gets no sleep or wake events. After a sleep the link
  notices the silence and redials. The battery is not reported.
- **Previews.** Without `nativeImage` there are no thumbnails: the orchestrator loads the full image
  instead.

`scripts/headless.mjs` bundles `src/headless/` with esbuild, with `electron` replaced by
`src/headless/electron.ts`, which provides those plain-Node versions of the Electron APIs on the
remote machine's path. Then it runs the bundle. Every request, event and check is the same code the
app runs in remote mode.

Each remote machine logs what the orchestrator did there (sessions started, approvals answered,
auto-approve toggled, branches switched, commits, CLAUDE.md saved, terminals opened); **Show the audit log** in its panel.
Either side can revoke the other.

### How it works

- **One core, two ways in.** `SymphonyCore` (`src/main/core.ts`) holds the services and serves every
  request. The local window reaches it over Electron IPC; an orchestrator reaches a remote machine's
  core over the link, with the same request names, arguments and events. No feature has a second,
  remote implementation.
- **Who connects to whom.** The orchestrator listens; remote machines dial out to it. Only the
  orchestrator needs a firewall exception, and nothing listens on a remote machine.
- **Identity and pairing.** Each Symphony makes a key pair and a self-signed certificate on first
  use; the private key is stored encrypted by the OS (`safeStorage`: Keychain on macOS, DPAPI on
  Windows), and the certificate's SHA-256 fingerprint is the machine's id. To pair, the remote
  machine opens a pairing connection (its own TLS ALPN name), both sides compute a 6-digit code from
  the two fingerprints, and the user accepts on both. A man-in-the-middle would present other
  certificates and produce other codes. Pairing requests are rate-limited and expire after two
  minutes.
- **After pairing.** Mutual TLS with both certificates pinned. The orchestrator refuses an unknown or
  revoked certificate right after the TLS handshake, before reading any request; the remote machine
  refuses any orchestrator but the paired one.
- **Least exposure.** Remote mode is off by default. The orchestrator listens only on loopback and
  private or link-local addresses (never a public interface) and advertises itself over mDNS only
  while orchestration is on. Projects can only be added from the remote machine's shared folders
  (paths are resolved and checked there), terminals need their own switch, and the read-only rule
  for the remote machine's window is enforced by its core. Claude, GitHub and MCP credentials never
  leave their machine, and each machine's sessions run under its own subscription check.
- **The link.** One WebSocket over TLS per remote machine, on port 47821. JSON frames, at most 32 MB
  each: `hello` (protocol and app version; the protocol must match), `snapshot`, `invoke`/`result`,
  numbered `event`s, `ping`/`pong` every 10 s (30 s of silence counts as offline), `health`
  (battery), `refresh` (window focus, at most every 10 s), and `bye` with a reason (`sleep`,
  `quit`, `disconnect`, `revoke`) so the orchestrator can tell "asleep" or "quit" from a link that
  went silent. A remote machine redials with backoff from 1 s to 30 s, and at once when its network
  changes or it wakes.
- **Staying in sync.** A gap in event numbers, or any reconnect, makes the orchestrator take a fresh
  snapshot; snapshot and transcript replies carry the event number they reflect, so nothing is
  applied twice, and transcript items are merged by id. Every request has an id: the remote machine
  remembers results for five minutes, so a request resent after a drop runs once. Requests time out
  after 30 s, except long ones such as starting a loop.
- **Routing.** Projects, sessions and loops have UUIDs, so the orchestrator keeps a table of which
  machine owns each. IDs that repeat across machines (skills, MCP servers, the `~/.claude` hub,
  terminals) carry a machine prefix in the orchestrator's window, removed before forwarding.
  Requests that name nothing a machine owns (adding a project, creating a loop, default model,
  auto-approve, GitHub sign-in) take an explicit machine id. Positions of remote nodes are the orchestrator's own and
  never cross the link.
- **Power.** While a remote machine has sessions or loops running, it prevents idle sleep
  (`powerSaveBlocker`). A closed lid still sleeps it; its sessions then stop and resume on reply,
  as after a restart.

## Auto-approve and dictation

**Auto-approve** answers Claude Code's permission prompts with "allow" for every session and loop
step on its machine while it is on; each machine in the sidebar has its own toggle. It does not answer Claude's questions, which still need you. It does not
override `ask` rules you set in Claude Code settings (those prompts are still asked), and deny rules
are applied by Claude Code before Symphony is asked. Each auto-allowed action stays in the
transcript as "auto-allowed".

**Dictation** runs speech recognition locally. Claude Code's own voice dictation uses a private
claude.ai speech endpoint that the Agent SDK does not expose, so Symphony uses Whisper (`whisper-base`,
multilingual) through Transformers.js instead: on the GPU through WebGPU when available, otherwise on
the CPU. The model (about 80–150 MB) downloads from Hugging Face on first use and is cached; audio
never leaves the machine. While you speak, the text so far is re-transcribed about once a second and
shown dimmed; when you stop, the take is transcribed once more and Claude Haiku cleans it up (filler
words, pause dots, punctuation, misheard technical terms) through Claude Code, on the subscription
like everything else. The language comes from Claude Code's `language` setting in
`~/.claude/settings.json` (the same setting Claude Code uses for its own dictation), English when
unset.

## Subscription only

Every Claude Code process Symphony starts (sessions, and the background checks for skills, MCP
servers and usage) runs on your Claude subscription, never on per-token billing. The rule lives in
`src/main/subscription.ts` and has three layers:

1. **Environment.** `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_BASE_URL`,
   `CLAUDE_CODE_USE_BEDROCK`, `CLAUDE_CODE_USE_VERTEX` and `CLAUDE_CODE_USE_FOUNDRY` are removed from
   the environment Symphony passes on, and the two key variables are blanked in the highest settings
   layer, so an `env` block in a project's `settings.json` cannot bring them back.
2. **Before the first message.** A session asks Claude Code which login it will use and sends
   nothing unless it is a Claude subscription with Anthropic as the provider and no API-key source.
   This catches an `apiKeyHelper` in any settings file and a Bedrock/Vertex/Foundry setup.
3. **Every turn.** If a turn's start ever reports an API-key source, the session is stopped.

A refused session shows why in its view, and its row stays in the list.

This applies to Claude Code processes started by Symphony. The embedded terminal is your own shell
with your own environment, so a `claude` you run there yourself is not covered.

## Decisions

| Decision | Choice | Why |
|---|---|---|
| App stack | Electron 44 + React 19 + TypeScript, built with electron-vite | The Agent SDK is a Node library, so the main process can run sessions in-process without a sidecar. One codebase for Windows and macOS. electron-vite gives a fast dev loop for main, preload and renderer together. |
| Connection to Claude Code | Agent SDK only (`@anthropic-ai/claude-agent-sdk`), no direct CLI calls | The SDK streams thinking, text and tool calls as typed messages, reports subagents (`task_started` / `task_notification`), routes every permission prompt and `AskUserQuestion` through one callback (`canUseTool`), and exposes `supportedCommands()`, `supportedModels()` and `mcpServerStatus()`. With the CLI alone, Symphony would have to scrape output and could not answer approvals. The SDK also bundles the Claude Code binary for each OS. |
| Slash commands | Sent as the prompt text (`/optimize-prompt …`) | Verified against the SDK: commands typed this way are dispatched like in the terminal unless `verbatimPrompts` is on. |
| Discovering skills and MCP servers | Start Claude Code in the folder without sending a prompt, read `initializationResult()` and `mcpServerStatus()`, then close | The CLI is the authority on what it loaded (settings sources, plugins, claude.ai connectors, scopes), and no prompt means no tokens are spent. A filesystem scan only adds the SKILL.md paths for preview. Refreshes on start, when a project is added, after a skill/MCP session, and every 3 minutes. |
| Main window | A list of sessions grouped by project, workspaces and machines in a sidebar | A graph of every session, subagent, skill and MCP server became hard to scan with many sessions; a list reads top to bottom, newest first. Positions saved by the graph version stay in the saved state, so older data loads unchanged, but the window ignores them. |
| Loop editor | React Flow (`@xyflow/react`) | A loop is a graph of steps and folders that you wire by hand. React Flow is mature, renders custom React nodes, and dragging and connecting are built in. Its background grid, minimap, controls, attribution and keyboard shortcuts are all turned off. |
| Diff, preview and editor | Monaco (the editor inside VS Code), bundled locally | The brief asks for VS Code-level diffs; Monaco's diff editor is the same component. Only the editor features and syntax tokenizers are loaded, not the language services, so read-only diffs never show error squiggles. One `Viewer` component serves the git diff, SKILL.md preview, MCP details and the CLAUDE.md editor. |
| Signal color | Safety orange `#FF6A13` | Signal yellow sits close to the bone-white type in brightness, so a yellow-filled shape would read as "highlighted" rather than "different". Orange differs from the white in both hue and brightness, and stays visible on charcoal at small sizes. |
| Greys | `#131312` background, `#1A1A18` panels, `#2A2926` / `#3B3A36` hairlines, `#5E5C56` / `#8D8A82` / `#B7B3AA` text greys, `#E9E5DC` bone type | Slightly warm neutrals so bone-white type does not look blue against the background. Syntax highlighting is monochrome too. |
| Diff tints | Desaturated green/red at 16–20% alpha | Separates added and removed lines while staying far dimmer than the signal color. |
| Type | IBM Plex Sans + IBM Plex Mono, bundled | Engineered and legible at small sizes, and avoids the generic Inter look. |
| GitHub identity | Each session is pinned to the gh account that is active for its repo's host when it starts. Symphony passes that account's token (`GH_TOKEN`) into the session and points git's credential helper for that host at `gh auth git-credential` through `GIT_CONFIG_*` environment variables | The account shown on the node is then the one the session's git and gh actually use, even if you switch gh accounts later. Nothing is written to your git config. |
| Embedded terminal | `@lydell/node-pty` + xterm.js | A real pseudo-terminal, so interactive programs, Ctrl+C and resizing work. `@lydell/node-pty` ships prebuilt binaries for Windows and macOS that load in Electron without a native rebuild. Program colors are kept but muted and desaturated, the same exception the diff viewer gets. |
| Plan usage | The Agent SDK's usage call, read through a prompt-less Claude Code start like the skill inspector, every 2 minutes and shortly after any session finishes a turn | It is the same data as the CLI's `/usage` view. The SDK marks this call **experimental** (`usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET`), so it lives in one function, `readUsage()` in `src/main/claudeConfig.ts`; if an SDK update renames it, the panel shows that usage is unavailable instead of breaking. |
| Permissions | Sessions run in Claude Code's `default` permission mode with your user/project/local settings | Approvals behave exactly as in the terminal, including your allow rules. "Always allow" applies the rule Claude Code suggests. |
| Session lifetime | A session's Claude Code process stays alive for follow-ups and closes after 10 idle minutes; a later reply resumes it by session id | Avoids keeping one process per finished session while making replies feel instant. |
| Persistence | Projects, positions and session metadata in `symphony-state.json`; each transcript in its own JSON file | Small and inspectable. Restarted sessions show as finished and resume on reply. |
| Remote machines | The same Symphony app in remote mode on each machine, dialing out to the orchestrator over the local network | Every feature is reused as it is, since a remote machine is just another Symphony core reached over a link instead of IPC. Rejected: remote desktop (one machine at a time, no shared graph), SSH from the orchestrator (needs Remote Login on the Mac, Keychain logins are unreliable over SSH, and every feature would need a remote implementation), and Claude Code Remote Control (relays through Anthropic's servers to claude.ai and covers sessions only, no diffs, files or loops). |
| Machines without Electron | `npm run headless`: the same core and link bundled for plain Node, with Electron swapped for a small stand-in at build time | No second implementation of anything the orchestrator can do, and the Electron app is untouched. Only the device key, power events and thumbnails differ, and those are the only things the stand-in provides. Rejected: a separate agent speaking its own protocol (every feature twice) and running Electron with no window (still needs Electron's binary and system libraries, which these machines lack). |
| Remote machine's own window | Read-only while the orchestrator is connected; Disconnect always works | Two people answering the same approvals would need conflict rules. The rule is enforced in the core, so a misbehaving UI cannot get around it. |
| Usage | Shown for the orchestrator's own account only | Each machine signs in to its own Claude account; remote machines do not poll usage while linked. |
| Tools | A folder per tool in `src/tools/<id>/`, with a core reached through one routed request (`toolCall`) and an optional local part on the window's machine | A tool's code, skills, templates and documentation stay together, and its requirements stay out of Symphony's setup. The core reuses remote orchestration as it is (routing, resending, audit), so no tool needs remote code. The local part exists because some things belong where the person is, not where the work runs, like a server a phone connects to. |
| Mobile UI recipe stack | Plain HTML, CSS and JavaScript modules with no build step; a hash router where every screen, view and state has a route; the Rive web runtime (`@rive-app/canvas`) copied into each recipe | Claude's edits reach the phone in about a second, with no SDK or build to install. In the DOM the phone can select a component and name it (`data-ui`), which Flutter web cannot: it draws to a canvas. Routes make every state reachable for screenshots and for returning to the same screen after a reload. Rive's official web runtime plays `.riv` files, offline. Rejected: Flutter (an SDK and a build per change, nothing selectable) and React Native / Expo (a dev server and Expo Go, and no same-document access to select elements). |
| Where recipes live | In Symphony's data folder on the recipe's machine (`tools/mobile-ui/<name>/`), and that folder is added as a project | Nothing is written into the user's own app, which sessions only read. As a project, the recipe gives its sessions a node on the graph, and its terminal and CLAUDE.md work as for any project. Like loops' temporary folders, it is created by Symphony on that machine, so it needs no shared-folder exception. |
| Phone to a remote recipe | The preview server runs on the machine with the window and relays files and comments over the existing link | Remote machines keep opening no port, the phone trusts one certificate and talks to one address, and the firewall asks once. Files are fetched with an etag, so unchanged ones do not cross the link again. Rejected: serving from the remote machine (a listening port, a certificate and a firewall exception on every machine). |
| Preview transport | HTTPS on port 47822 with a certificate signed by a local authority the phone trusts once; the authority is name-constrained to private IPv4 addresses | A secure origin lets the preview install from the home screen and open full screen, without browser bars, on Android (an HTTP page added to the home screen opens in a browser tab) as on iPhone, and keeps secure-context APIs available to recipes. The name constraints mean trusting it cannot let anything impersonate a public site, and its key is sealed by the OS. |
| Preview exposure | Off until a preview is opened, private addresses only, every path starts with a 256-bit secret; Stop ends a link for good | The server can start sessions, so it follows the remote-orchestration rules: nothing listens unless in use, never on a public interface, and nobody on the network can do anything without the link. |
| What a comment passes | The text; the selection (component or whole view, its `data-ui`/`data-screen` name, selector, text and markup); the route and screen size; a screenshot of that view at the phone's size with the selection outlined, and the page's errors | Name and selector point Claude to the code, the route lets it capture the same view again, and the picture shows what the person saw. The screenshot is taken on the recipe's machine in headless Chrome or Edge, because a phone browser cannot capture a page itself. |
| Recipe documentation | Updated after every change, for the parts that changed (text and screenshots) | A recipe is handed over as an app plus its documentation; documentation that lags behind the app is wrong in exactly the places that were just discussed. It costs a little time per comment, and the phone reloads only when the session is done. |
| Images: Gemini calls | The REST API (`generateContent`) with `fetch`, from the core of the machine that makes the images | No SDK to install or bundle, the same code runs in the headless build, and a remote machine makes images with its own key like any other tool request. The request fields were checked against the `google-genai` Python SDK the Icon Generator uses. |
| Images: the key | Saved per machine, sealed with the OS keychain (`safeStorage`, like the device key), and only its last four characters leave the core. `GEMINI_API_KEY` or `GOOGLE_API_KEY` is used when none is saved | The key is a billing credential. It never enters the window's state, a snapshot or the audit log (which records tool method names only), and Gemini checks it before it is saved. A key saved in the panel wins over the environment, so a key can be replaced without restarting. |
| Images: cut-outs and stickers | Made in the window, in a Web Worker, from the generated image; the core stores only what Gemini returned | Electron's main process has no image codec that works headless, while the window decodes any format and encodes PNG. The Icon Generator's numpy/scipy steps are ported to plain TypeScript over pixel arrays, so they are tested under Node. Switching to the sticker or another download size needs no new image. |
| Images: restarts | Images left unfinished show as stopped; nothing is made again on its own | Each image costs money, so the person decides what to make again. |
| Agents: Telegram | One bot per agent, long polling from the main process, paired by a one-time link | A bot is the only way to give each agent its own name and chat. Polling needs no public address, and the link proves the chat is yours without typing an ID. |
| Agents: one main session | Every event goes to it, and events that arrive while it works wait and arrive as one turn | The agent remembers what you said an hour ago, and two turns never edit the same folder at once. |
| Agents: scheduled turns | Silent unless the agent uses its tool to write to you; failures are reported | A watcher that says "nothing new" every three hours gets muted. |

## Code map

| Path | Role |
|---|---|
| `src/main/platform.ts` | **All platform-specific code**: config paths, PATH repair, process spawning, gh and git lookup, the git credential environment, window chrome, the bundled Claude binary path |
| `src/main/sessions.ts` | Runs sessions through the Agent SDK; turns the stream into node status and transcript items; holds approvals and questions until answered; the `show_files` tool |
| `src/main/assets.ts` | The asset store: files shown in sessions, by content hash |
| `src/renderer/src/components/Files.tsx` | File gallery and the full-window image viewer |
| `src/main/pipeline.ts` | `/optimize-prompt` command and extraction of the optimized prompt |
| `src/main/claudeConfig.ts` | Inspector query, skill discovery, MCP status, CLAUDE.md read/write |
| `src/main/git.ts` | Change counts and HEAD/working-tree contents (includes untracked files, like VS Code) |
| `src/main/github.ts` | gh accounts, per-session identity, in-app device login |
| `src/main/terminals.ts` | One pseudo-terminal per terminal panel |
| `src/main/loops.ts` | Loops: the step graph and its folders, running steps, the `loop_route` tool, human decisions, pauses, loading loops saved as chains |
| `src/main/agents/` | Working agents: `index.ts` (events, turns, schedule, pairing), `telegram.ts` (the Bot API), `asks.ts` (prompts and questions as buttons), `board.ts` (the agent board), `tools.ts` (the role prompt and the agent's own tools), `format.ts` (markdown for Telegram) |
| `src/shared/schedule.ts` | When an agent wakes, for the core and the window |
| `src/main/core.ts` | `SymphonyCore`: the services and every request, without the window; any number of event listeners; read-only enforcement for a controlled machine |
| `src/main/index.ts` | Window and IPC; every request goes through remote orchestration |
| `src/main/remote/` | Remote orchestration: `orchestrator.ts` (listener, pairing, routing, merging), `link.ts` (remote side: dialing out, serving the core, read-only control, shared folders, audit), `mirror.ts` (a remote machine's state as the orchestrator sees it), `server.ts` (request ids, sequence numbers), `wire.ts` (frames, ping, silence), `identity.ts` (certificate, pairing code), `mdns.ts`, `settings.ts` |
| `src/shared/remote.ts` | The link protocol: frames, timings, which request goes where, ID prefixes |
| `src/preload/index.ts` | The `window.symphony` bridge (context-isolated, sandboxed) |
| `src/shared/` | Types and the IPC contract shared by both sides |
| `src/renderer/src/components/SessionList.tsx` | The main list: notes, projects with their actions and sessions, subagents, loops |
| `src/renderer/src/components/Sidebar.tsx`, `Machines.tsx`, `Notes.tsx` | Workspaces, machines with their actions, GitHub account and color, the dock buttons, machine tags, sticky notes |
| `src/renderer/src/components/Glyph.tsx` | The status shape: arc, square, diamond, outline, shake |
| `src/renderer/src/components/SessionView.tsx` | Session and subagent views |
| `src/renderer/src/components/Viewer.tsx` | Diff viewer, CLAUDE.md editor |
| `src/renderer/src/components/TerminalPanel.tsx` | Floating terminal (xterm.js) |
| `src/renderer/src/components/UsagePanel.tsx` | Usage bars and reset times |
| `src/renderer/src/components/LoopPanel.tsx` | Loop editor (the graph of steps and folders), running view, human review card, history |
| `src/renderer/src/components/WorkerPanel.tsx`, `BoardPanel.tsx` | Agent editor (role, schedule, Telegram), agent board |
| `src/main/tools.ts` | The tool registry for the main process: each tool's core in the core (`ToolManager`), its local part on the window's machine (`LocalTools`) |
| `src/renderer/src/tools.ts`, `components/ToolMenu.tsx` | The tool registry for the window, the dock's tools menu, the tool panel, the machine picker tools use |
| `src/tools/<id>/` | One tool each, with its own README: [Mobile UI](src/tools/mobile-ui/README.md), [Images](src/tools/images/README.md) |
| `src/renderer/src/speech/` | Dictation: microphone capture, the local Whisper worker, live preview |
| `src/main/dictation.ts` | Clean-up of dictated text with Claude Haiku |
| `src/headless/` | The headless remote machine: `index.ts` (command line, core and link without a window), `electron.ts` (plain-Node stand-in for the Electron APIs the remote path uses); built and run by `scripts/headless.mjs` |
| `scripts/drive.mjs` | Test driver: Playwright `_electron` behind a small HTTP command server |
| `src/renderer/src/components/RemotePanel.tsx`, `MachinePanels.tsx`, `NeedsYou.tsx`, `ControlBanner.tsx` | Remote-machines panel, pairing and folder browser, the Needs you list, the read-only banner |
| `scripts/test.mjs`, `test/` | Remote-orchestration tests (an orchestrator and a remote machine in one Node process over TLS on 127.0.0.1), loop tests, working-agent tests (against a stand-in Telegram), Mobile UI preview tests, Images tests (processing, zip, prompt, and the core against a stand-in Gemini) |

## What was verified on Windows

The session list was checked in the built app, driven by Playwright, with a profile saved by the
graph version (node positions, two workspaces, notes): it opened without errors with each project's
sessions newest first, the machine tag on every row, notes rendered from markdown, switching
workspaces, a new note edited in place, the prompt bubble from New session, a session opened from its
row, a minimized panel's chip, and the color menu on a machine. Offline remote machines in the list
were not exercised with a second machine.

Earlier, these were exercised against a real git repository (a small JS project with uncommitted changes)
on Windows 11, driving the built app:

- Adding a project; +/− counts matching `git diff` plus untracked files; dragging a project and
  having its position saved.
- The pipeline: an optimize node appeared, finished, faded out; the new session started with the
  optimized prompt as its first message and the same model, with no review step.
- A subagent node appeared when the session spawned it and disappeared when it finished; its
  approval requests turned both the agent and its session into an orange diamond.
- Approving Write/Edit/PowerShell calls from the session view; answering an `AskUserQuestion`
  (orange square) and seeing Claude use the answer; follow-up replies, including after an app
  restart (resume).
- The diff viewer in both Side by side and Inline, CLAUDE.md editing and saving, SKILL.md preview (source and rendered), MCP
  details with secrets hidden.
- Right-clicking a skill and having a session edit its SKILL.md.
- The git credential environment: with a token injected, `git credential fill` inside the session
  environment returns that token through gh.
- `npm start` launching from a shell that has `ELECTRON_RUN_AS_NODE=1` set.
- Terminals: PowerShell in the home folder and in a project folder, commands and output, Ctrl+C
  interrupting a running command, resizing, several at once, and every shell ending when its
  panel closes or the app quits.
- Usage: the bars match the account's 5-hour, weekly and weekly Fable windows, with reset times.
- Loops, on this PC with an agent step on Haiku and a human review: created from the machine
  node, the starter graph wired to a picked session folder and two temporary folders, a session
  connection drawn by dragging, and an edge prompt. The step ran in its session folder and wrote
  into its temporary output folder; the review listed that folder's file; sending the loop back
  with a prompt put the prompt first in the step's next message and the file was rewritten;
  approving finished the loop; deleting it removed its temporary folders and left the picked
  folder alone. Loops on a remote machine have not been run since loops became graphs.
- Auto-approve: turning it on released a waiting Write approval (recorded as auto-allowed), and a
  session started while it was on never stopped for approval; turning it off removed the reminder.
- Dictation, with a Windows text-to-speech recording of a sentence with "um"s and "uh"s fed in
  place of the microphone: the model downloaded on first use and ran on the GPU (WebGPU); the
  words appeared dimmed in the prompt bubble while the audio played (first words about 4 s after
  starting, including loading the cached model); after stopping, the cleaned text ("Please add a
  test file for the math module. Use Node test, and run it with npm test when you are done.")
  replaced it about 5 s later, and in the reply box it was inserted at the cursor between existing
  text. Not tested with a physical microphone, and not with a language other than English.
- Pasted images: two screenshots pasted into the prompt bubble reached the real session through the
  pipeline and Claude described both; an image-only reply and a 3000×2000 image (sent at
  1568×1045) worked in a session's reply box. The test fired paste events directly rather than using
  the system clipboard.
- Subscription only: with Symphony started with a fake `ANTHROPIC_API_KEY` and an
  `ANTHROPIC_BASE_URL` pointing at a dead port, sessions still ran normally (so neither reached
  Claude Code); with an `apiKeyHelper` in a project's settings, the session was refused before
  sending anything.

- Remote orchestration, with two instances on this PC (separate `SYMPHONY_USER_DATA`,
  `SYMPHONY_REMOTE_LOOPBACK=1`): pairing by code from both windows; the remote machine as its own
  root with hub and project; adding its project through the folder browser; a Haiku pipeline on the
  remote project with live thinking, the approval answered from the orchestrator while the remote
  window showed it read-only; the diff viewer; CLAUDE.md read and saved; the per-machine
  auto-approve toggle; a loop's human step decided from the orchestrator; the audit log; quitting
  the remote instance (broken ring, "quit", faded dashed subtree, panel banner, actions disabled);
  restarting it (relinked and resynced in 2 s, read-only again); restarting the orchestrator
  (machine shown offline with its last state at once, then relinked). `npm test` covers the rest
  of the plan's protocol, control and security tests (30 tests).
- The headless remote machine, on this PC against the app as orchestrator (loopback, separate
  profiles): `pair` by code from the terminal and the app; the machine as its own root with hub and
  skills; adding a project through the shared-folder check (a folder outside it refused); a Haiku
  pipeline running on it and answered in the app; killed and started again with `run` (relinked);
  revoked from the app (the client said so and exited); `log` showing every step.
- Mobile UI, with the app as orchestrator and a headless remote machine on loopback (separate
  profiles), and Chrome at 390×844 with touch as the phone: a recipe from a prompt alone and one from
  a folder plus a prompt, on this PC and on the remote machine (Sonnet, low effort), each with an app,
  RECIPE.md and screenshots taken with `capture_screens`, the source folders untouched; the tools menu
  and panel for both machines; Preview on phone with QR code and link; on the phone, the app full
  screen, a component and a whole view selected and commented on, each comment starting a session
  under the recipe on the right machine (and in the remote machine's audit log), the change appearing
  after one reload on the same route, and RECIPE.md updated; a `.riv` file playing with the recipe's
  own runtime through the remote relay; docs with screenshots in the panel for a remote recipe; Stop
  preview ending a link; delete removing the folder, project and sessions; after a restart, recipes
  back, the server off, and an unstopped preview's link unchanged. `npm test` covers the preview
  server's exposure rules and the certificate's name constraints.
- **Images** (in the built app, driven by Playwright): the key form without a key; an invalid key
  refused by the real Gemini API with its message, and nothing saved; a key from `GEMINI_API_KEY`
  shown by its last four characters; a batch of two prompts sent to the real API and each image
  showing Gemini's refusal of that key; a pasted reference image with its style/input choice and the
  cost estimate; the cut-out of an anti-aliased icon on white (background and an enclosed hole
  transparent, subject framed to fill) and its die-cut sticker; the full-window viewer; Download all
  building a zip with the sticker version at 256 px, named after the prompts (read back in the page;
  the save dialog itself was not opened); delete on the second click; an image whose remake failed
  keeping its last version; images kept across a restart. `npm test` covers the processing, the zip,
  the prompt, and the core against a stand-in Gemini (key checks, batches, retries, refusals,
  references, remakes, deletes while running, restarts).

Not verified on this machine:

- **Images with a working Gemini key.** No paid key was used, so no image was actually generated:
  the request format follows the `google-genai` SDK the Icon Generator uses with Flash and Flash
  Lite, and Nano Banana 2.1 and Pro are listed from Google's docs without being tried.

- **Mobile UI on a real phone and network**: installing and trusting the certificate on iOS and
  Android, adding the preview to the home screen and opening it full screen, phone browsers honoring
  the name constraints, and Windows Firewall for port 47822. The phone was emulated in desktop Chrome
  with certificate errors ignored, on loopback.

- **Remote orchestration on a real network**: mDNS discovery, a remote machine on another computer,
  Windows Firewall, sleep and wake, and Wi-Fi changes (the two-instance test runs on loopback).
  These need two real machines.
- **The headless remote machine on Linux or macOS, or on another computer.** It was run on Windows only,
  on loopback.
- **Remote terminals in the window.** Routing, the switch and the ID handling are covered by
  `npm test`; a remote terminal panel was not opened in the app.

- **The GitHub identity shown when an account is signed in.** gh had no account here, so sessions
  showed "no GitHub account". The token injection and the parsing of gh's login output were tested
  separately. The in-app login panel was not opened, so the browser approval step was not run.
- **Packaging into an installer.** Symphony runs from source (`npm start`). `platform.ts` already
  resolves the Claude binary from an unpacked asar, but no electron-builder config exists yet.

## Still to check on macOS

All of this lives in `src/main/platform.ts` unless noted.

- `npm install` pulls the `@anthropic-ai/claude-agent-sdk-darwin-*` binary, and `claudeExecutable()`
  finds it.
- The Claude login stored in the macOS Keychain is visible to sessions started from the app.
- `repairPath()`: when launched from Finder or the Dock, the login-shell PATH is picked up, so `git`,
  `gh` (Homebrew in `/opt/homebrew/bin` or `/usr/local/bin`) and MCP server commands are found.
- `ghCredentialEnv()`: the `!'…/gh' auth git-credential` helper runs under macOS's `sh`.
- `windowChrome()`: the inset traffic lights do not overlap the "Symphony" mark
  (`.platform-darwin .app-mark` in `styles.css`), and the window drags from the top strip.
- `samePath()`: case-sensitive APFS volumes; `claudeJsonProjectKeys()` uses the path unchanged.
- The app stays open with no windows and reopens from the Dock (`quitWhenAllWindowsClosed`).
- Dropping a folder from Finder adds it (`webUtils.getPathForFile` in the preload).
- ⌘+Enter in the composer and ⌘+S in the CLAUDE.md editor.
- Dictation: `ensureMicAccess()` triggers the macOS microphone prompt (a packaged app also needs
  `NSMicrophoneUsageDescription` in its Info.plist); WebGPU is used on Apple GPUs, with the CPU
  fallback otherwise.
- Remote orchestration: the device key in the Keychain through `safeStorage`
  (`sealSecret()`), `scutil --get ComputerName` for the machine name, `pmset` for the battery
  (`readHealth()`), sleep and wake through `powerMonitor` (`onPower()`), `powerSaveBlocker`
  (`keepAwake()`), mDNS discovery of the orchestrator, and **Sign in to Claude** running the
  bundled binary with `/login`.
- Terminals: `npm install` pulls the `@lydell/node-pty-darwin-*` binary; `terminalShell()` opens `pwsh`
  when PowerShell is installed (for example `brew install powershell`) and otherwise the login shell
  (zsh), and the panel title then says so; ⌘+C copies a selection and ⌘+V pastes.

## Known limitations

- Telegram lets a bot fetch files up to 20 MB and send files up to 50 MB.
- The cost shown at the end of each turn is the session's running total, as the SDK reports it.
- Every MCP check starts Claude Code and connects all configured servers for a few seconds. Symphony
  still discovers skills and MCP servers in the background; the window no longer lists them.
