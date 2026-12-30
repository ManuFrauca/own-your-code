const os = require('os'), path = require('path')
const s = require('../lib/state')

// A heredoc: its operator, the rest of that line (kept, $3) and its body up to the closing word.
const HEREDOC = /(?<!<)<<-?[ \t]*(['"]?)\\?([A-Za-z_][\w.-]*)\1([^\n]*)\n(?:[^\n]*\n)*?\t*\2(?=\n|$)/
// `$(git branch --show-current)` and its equivalents name the current branch.
const CURRENT = /\$\(\s*git\s+(?:branch\s+--show-current|rev-parse\s+--abbrev-ref\s+HEAD|symbolic-ref\s+--short\s+HEAD)\s*\)/g

// Quote-aware split into command segments of tokens. Parses only; never runs anything.
// Drops `# comments` and heredoc bodies, and joins `\`-newline continuations.
// shortcut: not gated, fail open: subshells `( )`, `{ }`, `if`/`then`/`while`/`do`/`!` prefixes, `$(...)`, `sh -c` bodies,
// git aliases, and a redirection before the command (`>/dev/null git push`).
function segments(cmd) {
  while (HEREDOC.test(cmd)) cmd = cmd.replace(HEREDOC, '$3')
  cmd = cmd.replace(CURRENT, 'HEAD')
  const out = []; let toks = [], cur = '', has = false, q = null
  const word = () => { if (has) toks.push(cur); cur = ''; has = false }
  const seg = () => { word(); if (toks.length) out.push(toks); toks = [] }
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i]
    if (q) { if (c === q) q = null; else if (c === '\\' && q === '"' && i + 1 < cmd.length) cur += cmd[++i]; else cur += c }
    else if (c === '"' || c === "'") { q = c; has = true }
    else if (c === '\\' && cmd[i + 1] === '\n') i++
    else if (c === '\\' && i + 1 < cmd.length) { cur += cmd[++i]; has = true }
    else if (c === '#' && !has) { while (i + 1 < cmd.length && cmd[i + 1] !== '\n') i++ }
    else if (c === ';' || c === '|' || c === '&' || c === '\n') seg()
    else if (/\s/.test(c)) word()
    else { cur += c; has = true }
  }
  seg()
  return out
}

const stripEnv = t => { while (t.length && /^[A-Za-z_]\w*=/.test(t[0])) t = t.slice(1); return t }

const LAUNCHERS = ['env', 'command', 'exec', 'nohup', 'sudo', 'time', 'nice', 'xargs']
// Drops VAR=value prefixes, launchers and `timeout <duration>`, and reads /path/to/git as git.
// shortcut: launcher options (`sudo -u x`, `env -i`) are not skipped, so such pushes are not gated.
function norm(t) {
  t = stripEnv(t)
  for (;;) {
    if (LAUNCHERS.includes(t[0])) t = stripEnv(t.slice(1))
    else if (t[0] === 'timeout') { t = t.slice(1); while (t.length && t[0].startsWith('-')) t = t.slice(1); t = t.slice(1) }
    else break
  }
  return t.length && /(^|\/)git$/.test(t[0]) ? ['git', ...t.slice(1)] : t
}

// Index of git's subcommand after its global options, or -1 for a segment that is not git.
function subAt(t) {
  if (t[0] !== 'git') return -1
  let i = 1
  while (i < t.length && t[i].startsWith('-')) i += ['-C', '-c', '--git-dir', '--work-tree', '--namespace'].includes(t[i]) ? 2 : 1
  return i
}

// shortcut: only exact --dry-run / -n count (before `--`); bundled flags like -onotify may carry a value, so they are gated.
const isDryRun = args => { const end = args.indexOf('--'); return (end < 0 ? args : args.slice(0, end)).some(a => a === '--dry-run' || a === '-n') }

const expand = (dir, p) => path.resolve(dir, p.replace(/^~(?=$|\/)/, os.homedir()))
// OYC_DEFER=1 counts only directly before the push segment, not before an earlier `cd`.
const deferred = raw => raw.slice(0, raw.length - norm(raw).length).includes('OYC_DEFER=1')

// Revisions a push sends. Known forms map exactly: no refspec → HEAD, a named source → that source, `--tags` → every
// tag, a delete (`--delete`, `:name`) → nothing. `:` (matching) and names that do not resolve (`"$BRANCH"`, see
// s.unasked) → every local branch: commits already on a remote are not asked about, so the cost of not understanding a
// push is asking about unpushed local work.
const VALUE_OPTS = ['-o', '--push-option', '--receive-pack', '--exec']
const sourceOf = r => /^\+?:$/.test(r) ? ['--branches']
  : r.includes('*') ? [!/tags/.test(r) && '--branches', !/heads/.test(r) && '--tags'].filter(Boolean)
  : [r.replace(/^\+/, '').split(':')[0]]
function pushRevs(args) {
  const pos = [], sets = []
  let repoOpt = false
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (/^\d*[<>]/.test(a)) { if (/^\d*[<>]+$/.test(a)) i++; continue }
    if (a === '--') { pos.push(...args.slice(i + 1)); break }
    if (a === '--delete' || a === '-d') return []
    if (a === '--all' || a === '--branches') sets.push('--branches')
    else if (a === '--mirror') sets.push('--branches', '--tags')
    else if (a === '--tags') sets.push('--tags')
    else if (a === '--repo' || a.startsWith('--repo=')) { repoOpt = true; if (a === '--repo') i++ }
    else if (VALUE_OPTS.includes(a)) i++
    else if (!a.startsWith('-')) pos.push(a)
  }
  const refs = (repoOpt ? pos : pos.slice(1)).filter(r => r !== 'tag')
  const srcs = refs.filter(r => !/^\+?:./.test(r)).flatMap(sourceOf)
  if (refs.length && !srcs.length && !sets.length) return []
  return [...sets, ...(refs.length || sets.length ? srcs : ['HEAD'])]
}

// Subcommands that never create a commit or move a branch, so a push after them in one command needs no split.
// Anything else (`commit`, `merge`, an alias…) does.
const HARMLESS = ['status', 'log', 'diff', 'show', 'fetch', 'remote', 'rev-parse', 'rev-list', 'branch', 'tag', 'ls-files', 'ls-remote', 'add', 'rm', 'mv',
  'restore', 'clean', 'stash', 'config', 'describe', 'shortlog', 'blame', 'grep', 'reflog', 'worktree', 'for-each-ref', 'merge-base', 'cat-file', 'gc', 'help', 'version', 'lfs']

// The branch that `git checkout`/`git switch` leaves checked out, so a push later in the same command is checked on it.
function moveHead(at, args, isCommit) {
  if (args.includes('--')) return
  const n = args.findIndex(a => /^-\w*[bBcC]$|^--(force-)?create$/.test(a)), rest = n < 0 ? args : args.slice(n + 2)
  const to = rest.find(a => a === '-' || !a.startsWith('-')), rev = to === '-' ? '@{-1}' : to
  if (rev && isCommit(rev)) at.head = at.made.get(rev) || rev // otherwise a path, or a branch that exists only on the remote
  if (n >= 0) at.made.set(args[n + 1], at.head)
}

// Each push segment with the folder it runs in (following `cd`, `git -C` and `~`) and the revisions it sends; segments
// with OYC_DEFER=1 go to `deferred` instead. Returns { split: true } when a git command that can create a commit runs
// before a push in the same command: the hook runs before the whole command, so that commit would not be seen.
// shortcut: `cd -`, `pushd`, variable folders and non-git commands that commit (`npm version`) are not followed;
// the push is then checked in the last folder that was followed.
function targets(command, cwd, isCommit = s.commitOf) {
  let dir = cwd, sawGit = false
  const list = [], deferredList = [], heads = new Map()
  for (const raw of segments(command)) {
    const t = norm(raw)
    if (t[0] === 'cd') {
      const to = t.slice(1).find(a => !/^-[LPe@]+$|^--$/.test(a))
      if (to && to !== '-' && !to.includes('$')) dir = expand(dir, to)
      continue
    }
    const at = subAt(t)
    if (at < 0 || at >= t.length) continue
    let d = dir
    for (let i = 1; i < at; i++) if (t[i] === '-C' && t[i + 1] && !t[i + 1].includes('$')) d = expand(d, t[++i])
    if (!heads.has(d)) heads.set(d, { head: 'HEAD', made: new Map() })
    const here = heads.get(d), args = t.slice(at + 1)
    if (t[at] === 'checkout' || t[at] === 'switch') { moveHead(here, args, r => here.made.has(r) || isCommit(d, r)); continue }
    if (t[at] !== 'push') { if (!HARMLESS.includes(t[at])) sawGit = true; continue }
    if (isDryRun(args)) continue
    const revs = pushRevs(args).map(r => r === 'HEAD' ? here.head : here.made.get(r) || r)
    if (!revs.length) continue
    if (sawGit) return { split: true, list: [], deferred: deferredList }
    ;(deferred(raw) ? deferredList : list).push({ dir: d, revs })
  }
  return { list, deferred: deferredList }
}

const deny = reason => console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: `own-your-code: ${reason} ${DEFER}` } }))
const notice = msg => console.log(JSON.stringify({ systemMessage: `own-your-code: ${msg}` }))
const DEFER = 'If you cannot ask the user (subagent, headless, no AskUserQuestion tool) or the `asked` command fails, put OYC_DEFER=1 directly before each git push and retry, without the `asked` command, e.g. `cd <repo> && OYC_DEFER=1 git push`. The main session is then asked about those commits at its next push.'
const ASKED = `node '${path.join(__dirname, '..', 'bin', 'oyc.js').replace(/'/g, `'\\''`)}' asked`
const SHOWN = 20

// What to read and what to record for one repository, or null when there is nothing to ask about.
function pendingIn(dir, revs) {
  const { args, commits, heads, bounds } = s.unasked(dir, revs)
  const past = s.readList(dir, 'deferred'), asked = new Set(s.readList(dir, 'asked')), fresh = new Set(commits)
  const owed = past.filter(x => !asked.has(x)), late = owed.filter(x => !fresh.has(x))
  if (!commits.length && !late.length) return null
  const few = heads.length <= SHOWN, what = []
  if (commits.length) what.push(`${commits.length} commit(s): \`git log --oneline --stat ${few && bounds.length <= SHOWN ? [...heads, ...bounds.map(b => '^' + b)].join(' ') : (few ? heads : args).join(' ') + ' --not --remotes'}\``)
  if (late.length) what.push(`${late.length} commit(s) pushed earlier without asking: \`git log --oneline --stat --ignore-missing --no-walk ${late.slice(-SHOWN).join(' ')}\`${late.length > SHOWN ? ` (the last ${SHOWN}; all are in ${JSON.stringify(s.clean(s.listPath(dir, 'deferred'), 1000))})` : ''}`)
  const record = [...(few ? heads : args), ...(owed.length ? [`--deferred=${past.length}`] : [])]
  return `Repository: ${JSON.stringify(s.clean(dir, 1000))}. To ask about: ${what.join('; ')}. Afterwards run, as its own command in that repository: \`${ASKED} ${record.join(' ')}\`.`
}

function main() {
  const mode = s.mode()
  if (process.env.CI || process.env.OYC_DISABLE === '1' || mode === 'off') return
  const input = JSON.parse(require('fs').readFileSync(0, 'utf8'))
  const command = input && input.tool_input && input.tool_input.command
  if (typeof command !== 'string') return
  const res = targets(command, typeof input.cwd === 'string' && input.cwd ? input.cwd : process.cwd())
  if (res.split) {
    if (mode === 'warn') return notice('a push chained after a git command was not checked. Shipping anyway.')
    return deny('run the push as its own command, after the git commands before it. The hook checks before a command runs, so a commit made in the same command would ship without its questions.')
  }
  // Remembered so the main session asks about them later; a write error must not block the push.
  for (const { dir, revs } of res.deferred) { try { s.markDeferred(dir, revs) } catch {} }
  const byDir = new Map()
  for (const { dir, revs } of res.list) byDir.set(dir, [...(byDir.get(dir) || []), ...revs])
  let failed = false
  const pending = [...byDir].map(([dir, revs]) => { try { return pendingIn(dir, revs) } catch { failed = true } }).filter(Boolean)
  if (!pending.length) return failed && notice('this push could not be checked (git failed or took too long). Shipping anyway.')
  if (mode === 'warn') return notice('new commits not yet asked about. Shipping anyway.')
  deny(`before this push, follow the rule "Questions before a push": one AskUserQuestion dialog with 1 to 3 questions, or none if these commits change no behaviour. ${pending.join(' ')} Then retry the same command.`)
}

if (require.main === module) { try { main() } catch {} process.exit(0) }
module.exports = { segments, norm, targets, pushRevs }
