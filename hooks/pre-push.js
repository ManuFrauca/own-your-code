const os = require('os'), path = require('path')
const s = require('../lib/state')

// `$(git branch --show-current)` and its equivalents name the current branch.
const CURRENT = /\$\(\s*git\s+(?:branch\s+--show-current|rev-parse\s+--abbrev-ref\s+HEAD|symbolic-ref\s+--short\s+HEAD)\s*\)/g
const HEREDOC = /<<(-?)[ \t]*(?:'([^'\n]+)'|"([^"\n]+)"|\\?([A-Za-z_][\w.-]*))/y

// Quote-aware split into command segments of tokens. Parses only; never runs anything.
// Drops `# comments` and heredoc bodies, and joins `\`-newline continuations.
// shortcut: not gated, fail open: subshells `( )`, `{ }`, `if`/`then`/`while`/`do`/`!` prefixes, backticks, `sh -c` bodies,
// git aliases, and a redirection before the command (`>/dev/null git push`).
function segments(cmd, depth = 0) {
  cmd = cmd.replace(CURRENT, 'HEAD')
  // subs: one entry per open `$(`, which is part of one word and inside which quotes start afresh: the parentheses open
  // in it, and the quote to go back to.
  const out = [], docs = [], subs = []; let toks = [], cur = '', has = false, q = null, redir = -1, heredocs = true
  const word = () => { if (has) toks.push(cur); cur = ''; has = false }
  const seg = () => { word(); if (toks.length) out.push(toks); toks = [] }
  const add = x => { cur += x; has = true }
  const open = i => { subs.push({ depth: 0, q, from: i + 2 }); q = null; add('$(') }
  // A push inside `$(…)` cannot be followed (its `cd` ends with it), so it counts as lost; other git commands in it run first.
  const inner = body => {
    const parts = depth < 9 ? segments(body, depth + 1) : Object.assign([], { lost: true })
    if (parts.lost || parts.some(p => { const t = norm(p), at = subAt(t); return at > 0 && t[at] === 'push' && !isDryRun(t.slice(at + 1)) })) out.lost = true
    out.push(...parts.filter(p => norm(p)[0] === 'git'))
  }
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i], next = cmd[i + 1]
    if (q === "'") { if (c === q) q = null; else cur += c }
    else if (c === '\\' && next === '\n') i++
    else if (c === '\\' && next !== undefined) { add(next); i++ }
    else if (q) {
      if (c === q) q = null
      else if (c === '$' && next === '(') { open(i); i++ }
      else cur += c
    }
    else if (c === '"' || c === "'") { q = c; has = true }
    else if (c === '<' && next === '<' && heredocs) {
      HEREDOC.lastIndex = i
      const m = cmd[i + 2] !== '<' && cmd.match(HEREDOC)
      if (m) { docs.push({ tabs: m[1], end: m[2] || m[3] || m[4] }); i = HEREDOC.lastIndex - 1 } else { add('<<<'); i += cmd[i + 2] === '<' ? 2 : 1 }
    }
    else if (c === '\n' && docs.length) {
      // Skip each pending heredoc body, up to its closing word on a line of its own. Without one it was not a heredoc
      // (`$((1<<x))`), so the text is read as commands.
      const start = i
      let line = null
      for (const d of docs.splice(0)) for (line = null; line !== d.end && i < cmd.length;) {
        const n = cmd.indexOf('\n', i + 1), to = n < 0 ? cmd.length : n
        line = cmd.slice(i + 1, to); if (d.tabs) line = line.replace(/^\t+/, '')
        i = to
        if (line !== d.end && i === cmd.length) heredocs = false
      }
      if (!heredocs) i = start
      if (subs.length) cur += ' '; else seg()
    }
    else if (c === '#' && (subs.length ? /[\s(]/.test(cmd[i - 1]) : !has)) { while (i + 1 < cmd.length && cmd[i + 1] !== '\n') i++ }
    else if (subs.length) {
      const sub = subs[subs.length - 1]
      if (c === '$' && next === '(') { open(i); i++; continue }
      if (c === '(') sub.depth++
      else if (c === ')' && !sub.depth--) { q = subs.pop().q; if (!subs.length) inner(cmd.slice(sub.from, i)) }
      cur += c
    }
    else if (redir === i - 1 && (c === '&' || (c === '|' && cmd[i - 1] === '>'))) add(c) // `2>&1`, `>|`
    else if (c === '&' && next === '>') { word(); add(c) }
    else if (c === '$' && next === '(') { open(i); i++ }
    else if (c === ';' || c === '|' || c === '&' || c === '\n') seg()
    else if (/\s/.test(c)) word()
    else { add(c); if (c === '<' || c === '>') redir = i }
  }
  seg()
  // An open quote at the end means this parser lost track, perhaps with a push inside it.
  if (q || subs.length) out.lost = out.lost || /\bgit\b.*\bpush\b/.test(cmd)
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

// Revisions a push sends. Known forms map exactly: no refspec → `--default`, a named source → that source, `--tags` → every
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
    if (/^(\d*|&)[<>]/.test(a)) { if (/^(\d*|&)[<>]+[&|]?$/.test(a)) i++; continue }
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
  return [...sets, ...(refs.length || sets.length ? srcs : ['--default'])]
}

// Subcommands that never create a commit or move a branch, so a push after them in one command is checked as usual.
const HARMLESS = ['status', 'log', 'diff', 'show', 'fetch', 'remote', 'rev-parse', 'rev-list', 'ls-files', 'ls-remote', 'add', 'rm', 'mv',
  'restore', 'clean', 'stash', 'config', 'describe', 'shortlog', 'blame', 'grep', 'reflog', 'for-each-ref', 'merge-base', 'cat-file', 'gc', 'help', 'version', 'lfs']
// These move HEAD, a branch or a tag, but only among commits that exist already. `git branch` and `git tag` just list without a name.
const moves = (sub, args) => ['checkout', 'switch', 'worktree'].includes(sub) || (['branch', 'tag'].includes(sub) && args.some(a => !a.startsWith('-')))

// Each push segment with the folder it runs in (following `cd`, `git -C` and `~`) and the revisions it sends; segments
// with OYC_DEFER=1 go to `deferred` instead. The hook runs before the whole command, so what an earlier part changes is
// not visible yet: `split` is true when a git command before a push can create a commit (`commit`, `merge`, an alias…) or the parser lost track,
// and `moved` has the folders and names to check when one only moves HEAD, a branch or a tag.
// shortcut: `cd -`, `pushd`, variable folders and non-git commands that commit (`npm version`) are not followed;
// the push is then checked in the last folder that was followed.
function targets(command, cwd) {
  let dir = cwd, sawCommit = false
  const res = { list: [], deferred: [], split: false, moved: [] }, movedIn = []
  const parts = segments(command)
  for (const raw of parts) {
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
    const args = t.slice(at + 1)
    if (t[at] !== 'push') {
      if (moves(t[at], args)) movedIn.push({ dir: d, revs: args.map(a => a === '-' ? '@{-1}' : a).filter(a => !a.startsWith('-')) })
      else if (!HARMLESS.includes(t[at]) && !['branch', 'tag'].includes(t[at])) sawCommit = true
      continue
    }
    if (isDryRun(args)) continue
    const revs = pushRevs(args)
    if (!revs.length) continue
    if (sawCommit) res.split = true
    if (movedIn.length) res.moved.push(...movedIn, { dir: d, revs })
    ;(deferred(raw) ? res.deferred : res.list).push({ dir: d, revs })
  }
  if (parts.lost) res.split = true
  return res
}

let antigravity = false
const deny = why => {
  const reason = `own-your-code: ${why} ${DEFER}`
  console.log(JSON.stringify(antigravity ? { decision: 'deny', reason } : { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }))
}
// shortcut: Antigravity has no way to show a notice without also deciding on the command, so there it is not shown.
const notice = msg => antigravity || console.log(JSON.stringify({ systemMessage: `own-your-code: ${msg}` }))
const DEFER = 'If nobody can answer (a subagent, a headless run, Claude Code without its AskUserQuestion tool), put OYC_DEFER=1 directly before each git push and retry, without the `asked` command, e.g. `cd <repo> && OYC_DEFER=1 git push`. If the `asked` command is refused by a sandbox, request the permission you would request for a git commit. The main session is then asked about those commits at its next push.'
const quote = f => `'${f.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, '').replace(/'/g, `'\\''`)}'`
const ASKED = `node ${quote(path.join(__dirname, '..', 'bin', 'oyc.js'))} asked`
const SHOWN = 20

// What to read and what to record for one repository, or null when there is nothing to ask about.
function pendingIn(dir, revs) {
  const set = s.unasked(dir, revs), { commits, heads, bounds } = set
  const past = s.readList(dir, 'deferred'), asked = new Set(s.readList(dir, 'asked')), fresh = new Set(commits)
  const owed = past.filter(x => !asked.has(x)), late = owed.filter(x => !fresh.has(x))
  if (!commits.length && !late.length) return null
  const what = [], record = []
  if (heads.length + bounds.length > SHOWN) {
    const { id, file } = s.saveShown(dir, set)
    what.push(`${commits.length} commit(s): \`git log --oneline --stat --stdin < ${quote(file)}\``); record.push('--shown=' + id)
  } else if (commits.length) { what.push(`${commits.length} commit(s): \`git log --oneline --stat ${[...heads, ...bounds.map(b => '^' + b)].join(' ')}\``); record.push(...heads) }
  if (late.length) what.push(`${late.length} commit(s) pushed earlier without asking: \`git log --oneline --stat --ignore-missing --no-walk ${late.slice(-SHOWN).join(' ')}\`${late.length > SHOWN ? ` (the last ${SHOWN}; all are in ${quote(s.listPath(dir, 'deferred'))})` : ''}`)
  if (owed.length) record.push('--deferred=' + past.length)
  return `Repository: ${JSON.stringify(s.clean(dir, 1000))}. To ask about: ${what.join('; ')}. Afterwards run, as its own command in that repository: \`${ASKED} ${record.join(' ')}\`.`
}

const byFolder = entries => { const m = new Map(); for (const { dir, revs } of entries) m.set(dir, [...(m.get(dir) || []), ...revs]); return m }

function main() {
  const mode = s.mode()
  if (process.env.CI || process.env.OYC_DISABLE === '1' || mode === 'off') return
  // Under the hook's own 10 second limit, past which the push would go ahead with no notice.
  const start = Date.now(), LIMIT = 8000
  s.limit(LIMIT)
  const input = s.readInput()
  antigravity = s.isAntigravity(input)
  const command = antigravity ? input.toolCall && input.toolCall.args && input.toolCall.args.CommandLine : input.tool_input && input.tool_input.command
  if (typeof command !== 'string') return
  const res = targets(command, typeof input.cwd === 'string' && input.cwd ? input.cwd : process.cwd())
  const FAILED = 'this push could not be checked (git failed or took too long). Shipping anyway.'
  let failed = false
  // Moving a branch creates no commit, so when every local commit (and any commit named) has been asked about there is nothing to miss.
  for (const [dir, revs] of byFolder(res.moved)) { try { res.split = res.split || s.unasked(dir, ['HEAD', '--branches', '--tags', ...revs]).commits.length > 0 } catch { failed = true } }
  if (res.split) {
    if (mode === 'warn') return notice('a push chained after a git command was not checked. Shipping anyway.')
    return deny('run the push as its own command, after the git commands before it. The hook checks before a command runs, so what those commands change would ship without its questions.')
  }
  // Remembered so the main session asks about them later; a write error must not block the push.
  for (const { dir, revs } of res.deferred) { try { s.markDeferred(dir, revs) } catch {} }
  const pending = [...byFolder(res.list)].map(([dir, revs]) => { try { return pendingIn(dir, revs) } catch { failed = true } }).filter(Boolean)
  if (!pending.length) return (failed || Date.now() - start >= LIMIT) && notice(FAILED)
  if (mode === 'warn') return notice('new commits not yet asked about. Shipping anyway.')
  deny(`before this push, follow the rule "Questions before a push": ask the user 1 to 3 questions together, or none if these commits change no behaviour. ${pending.join(' ')} Then retry the same command.`)
}

if (require.main === module) { try { main() } catch {} }
module.exports = { segments, norm, targets, pushRevs }
