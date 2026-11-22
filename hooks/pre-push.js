const os = require('os'), path = require('path')
const s = require('../lib/state')

// Quote-aware split into command segments of tokens. Parses only; never runs anything.
// Drops `# comments` and heredoc bodies, and joins `\`-newline continuations.
// shortcut: not gated, fail open: subshells `( )`, `{ }`, `if`/`then`/`while`/`do`/`!` prefixes, `$(...)`, `sh -c` bodies,
// git aliases, and a redirection before the command (`>/dev/null git push`).
function segments(cmd) {
  const out = [], docs = []; let toks = [], cur = '', has = false, q = null
  const word = () => { if (has) toks.push(cur); cur = ''; has = false }
  const seg = () => { word(); if (toks.length) out.push(toks); toks = [] }
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i]
    if (q) { if (c === q) q = null; else if (c === '\\' && q === '"' && i + 1 < cmd.length) cur += cmd[++i]; else cur += c }
    else if (c === '"' || c === "'") { q = c; has = true }
    else if (c === '\\' && cmd[i + 1] === '\n') i++
    else if (c === '\\' && i + 1 < cmd.length) { cur += cmd[++i]; has = true }
    else if (c === '#' && !has) { while (i + 1 < cmd.length && cmd[i + 1] !== '\n') i++ }
    else if (c === '<' && cmd.startsWith('<<<', i)) { cur += '<<<'; has = true; i += 2 }
    else if (c === '<' && cmd[i + 1] === '<' && cmd[i + 2] !== '<') {
      const m = cmd.slice(i).match(/^<<-?\s*(['"]?)([A-Za-z_][\w.-]*)\1/)
      if (m) { docs.push(m[2]); i += m[0].length - 1 } else { cur += c; has = true }
    }
    else if (c === '\n' && docs.length) {
      seg()
      // Skip each pending heredoc body, up to its closing word on a line of its own.
      while (docs.length) {
        const d = docs.shift()
        for (let e = i; e < cmd.length; ) {
          const n = cmd.indexOf('\n', e + 1), end = n < 0 ? cmd.length : n
          i = end
          if (cmd.slice(e + 1, end).replace(/^\t+/, '') === d) break
          e = end
        }
      }
    }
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

// Index of `push` in a git segment, or -1. Dry runs are not pushes.
function pushAt(t) {
  const i = subAt(t)
  if (i < 0) return -1
  const rest = t.slice(i + 1), end = rest.indexOf('--')
  // shortcut: only exact --dry-run / -n count (before `--`); bundled flags like -onotify may carry a value, so they are gated.
  return t[i] === 'push' && !(end < 0 ? rest : rest.slice(0, end)).some(a => a === '--dry-run' || a === '-n') ? i : -1
}

const expand = (dir, p) => path.resolve(dir, p.replace(/^~(?=$|\/)/, os.homedir()))
const deployTokens = deployCommands => (deployCommands || []).map(d => segments(d)[0]).filter(Boolean).map(norm)
const isDeploy = (t, deploys) => deploys.some(d => d.every((w, i) => t[i] === w))
// OYC_DEFER=1 counts only directly before the push (or deploy) segment, not before an earlier `cd`.
const deferred = raw => raw.slice(0, raw.length - norm(raw).length).includes('OYC_DEFER=1')

// Revisions a push sends. Known forms map exactly: no refspec → HEAD, a named source → that source, `--tags` → every
// tag tip, a delete (`--delete`, `:name`) → nothing. Anything else (`:` matching, wildcards, `$(...)`, names that do
// not resolve, which main() maps the same way) → `--branches`, every local branch tip: commits already on a remote
// are not asked about, so the cost of not understanding a push is asking about unpushed local work, never skipping it.
const VALUE_OPTS = ['-o', '--push-option', '--repo', '--receive-pack', '--exec']
function pushRevs(args) {
  const pos = [], sets = []
  let repoOpt = false
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (/^\d*[<>]/.test(a)) { if (/^\d*[<>]+$/.test(a)) i++; continue }
    if (a === '--') { pos.push(...args.slice(i + 1)); break }
    if (a === '--delete' || a === '-d') return []
    if (a === '--all' || a === '--mirror' || a === '--branches') sets.push('--branches')
    else if (a === '--tags') sets.push('--tags')
    else if (a === '--repo' || a.startsWith('--repo=')) { repoOpt = true; if (a === '--repo') i++ }
    else if (VALUE_OPTS.includes(a)) i++
    else if (!a.startsWith('-')) pos.push(a)
  }
  const refs = (repoOpt ? pos : pos.slice(1)).filter(r => r !== 'tag')
  const srcs = refs.filter(r => !/^\+?:./.test(r)).map(r => /^\+?:$/.test(r) || r.includes('*') ? '--branches' : r.replace(/^\+/, '').split(':')[0])
  if (refs.length && !srcs.length && !sets.length) return []
  return [...sets, ...(refs.length || sets.length ? srcs : ['HEAD'])]
}

// Subcommands that never create a commit or move a branch, so a push after them in one command needs no split.
const READ_ONLY = ['status', 'log', 'diff', 'show', 'fetch', 'remote', 'rev-parse', 'branch', 'tag', 'ls-files', 'add', 'config', 'describe', 'shortlog', 'blame', 'grep']

// Each push (or deploy) segment with the folder it runs in (following `cd`, `git -C` and `~`) and the revisions
// it sends; segments with OYC_DEFER=1 go to `deferred` instead. Returns { split: true, dir } when a git command that
// can create a commit runs before a push in the same command: the hook runs before the whole command, so that commit
// would not be seen.
// shortcut: `cd -`, `pushd`, variable folders and non-git commands that commit (`npm version`) are not followed;
// the push is then checked in the last folder that was followed.
function targets(command, cwd, configOf) {
  let dir = cwd, sawGit = false
  const list = [], deferredList = []
  for (const raw of segments(command)) {
    const t = norm(raw)
    if (t[0] === 'cd') {
      const to = t.slice(1).find(a => !/^-[LPe@]+$|^--$/.test(a))
      if (to && to !== '-' && !to.includes('$')) dir = expand(dir, to)
      continue
    }
    const at = pushAt(t), deploy = at < 0 && isDeploy(t, deployTokens(configOf(dir).deployCommands))
    if (at < 0 && !deploy) {
      const sub = subAt(t)
      if (sub > 0 && !READ_ONLY.includes(t[sub]) && t[sub] !== 'push') sawGit = true
      continue
    }
    let d = dir
    for (let i = 1; i < at; i++) if (t[i] === '-C' && t[i + 1] && !t[i + 1].includes('$')) d = expand(d, t[++i])
    const entry = { dir: d, revs: at < 0 ? ['HEAD'] : pushRevs(t.slice(at + 1)) }
    if (deferred(raw)) { deferredList.push(entry); continue }
    if (sawGit) return { split: true, dir: d, deferred: deferredList }
    list.push(entry)
  }
  return { list, deferred: deferredList }
}

const deny = reason => console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }))
const notice = msg => console.log(JSON.stringify({ systemMessage: `own-your-code: ${msg}` }))
const DEFER = 'If you cannot ask the user (subagent, headless, no AskUserQuestion tool) or `oyc asked` fails, put OYC_DEFER=1 directly before each git push (or deploy command) and retry, without oyc asked, e.g. `cd <repo> && OYC_DEFER=1 git push`. The main session is then asked about those commits at its next push.'
const SHOWN = 10

const shasOf = (dir, revs) => [...new Set(revs.flatMap(r => r === '--branches' ? s.branchTips(dir) : r === '--tags' ? s.tagTargets(dir)
  : s.commitOf(dir, r) ? [s.commitOf(dir, r)] : s.branchTips(dir)).filter(Boolean))]

// Commits to ask about: those the push sends that are neither asked about nor on a remote, plus earlier deferred
// pushes not asked about yet (those are on a remote by now, so they are listed without `--not --remotes`).
function unaskedIn(dir, revs) {
  const asked = s.readAsked(dir)
  const fresh = shasOf(dir, revs).filter(x => !asked.includes(x) && !s.onRemotes(dir, x))
  const late = [...new Set(s.readDeferred(dir))].filter(x => !asked.includes(x) && !fresh.includes(x) && s.commitOf(dir, x))
  return { asked, fresh, late, unasked: [...fresh, ...late] }
}

function main() {
  if (process.env.CI || process.env.OYC_DISABLE === '1') return
  const input = JSON.parse(require('fs').readFileSync(0, 'utf8'))
  const command = input && input.tool_input && input.tool_input.command
  if (typeof command !== 'string') return
  const cache = {}
  const projectOf = dir => {
    if (!(dir in cache)) { const root = s.findProject(dir); cache[dir] = { root, cfg: root ? s.readConfig(root) : {} } }
    return cache[dir]
  }
  const res = targets(command, typeof input.cwd === 'string' && input.cwd ? input.cwd : process.cwd(), dir => projectOf(dir).cfg)
  // Deferred pushes are remembered so the main session asks about them later; a write error must not block the push.
  for (const { dir, revs } of res.deferred) { try { s.markDeferred(dir, shasOf(dir, revs).filter(x => !s.onRemotes(dir, x))) } catch {} }
  if (res.split) {
    if (projectOf(res.dir).cfg.gate === 'warn') return notice('a push chained after a git command was not checked. Shipping anyway.')
    return deny(`own-your-code: run the push as its own command, after the git commands before it. The hook checks before a command runs, so a commit made in the same command would ship without its questions. ${DEFER}`)
  }
  const byDir = new Map()
  for (const { dir, revs } of res.list) byDir.set(dir, [...(byDir.get(dir) || []), ...revs])
  const pending = [...byDir].map(([dir, revs]) => ({ dir, ...unaskedIn(dir, revs), ...projectOf(dir) })).filter(p => p.unasked.length)
  const gated = pending.filter(p => p.cfg.gate !== 'warn')
  if (!gated.length) return pending.length && notice('new commits not yet asked about. Shipping anyway.')
  const where = gated.map(p => {
    const logs = p.unasked.slice(0, SHOWN).map(x => {
      const base = s.lastAskedBase(p.dir, x, p.asked)
      return `\`git log --oneline ${base ? base + '..' + x : '-n 20 ' + x}${p.fresh.includes(x) ? ' --not --remotes' : ''}\``
    }).join(', ')
    const more = p.unasked.length > SHOWN ? ` and ${p.unasked.length - SHOWN} more commit(s)` : ''
    return `Repository: ${JSON.stringify(s.clean(p.dir, 1000))}. Commits to ask about: ${logs}${more}. Afterwards run, as its own command in that repository: \`oyc asked ${p.unasked.join(' ')}\`.`
  }).join(' ')
  const p0 = gated[0], n = p0.root ? s.openCount(p0.root, s.gitUser(p0.root)) : 0
  deny(`own-your-code: before this push, follow the rule "Questions before a push": one AskUserQuestion dialog with 1 to 3 questions, or none if these commits change no behaviour. ${where}${n ? ` Open items to fold in: ${n}.` : ''} Then retry the same command. ${DEFER}`)
}

if (require.main === module) { try { main() } catch {} process.exit(0) }
module.exports = { segments, norm, targets, pushRevs }
