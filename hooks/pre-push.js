const os = require('os'), path = require('path')
const s = require('../lib/state')

// Quote-aware split into command segments of tokens. Parses only; never runs anything.
// Drops `# comments` and joins `\`-newline continuations.
// shortcut: not gated, fail open: subshells `( )`, `{ }`, `if`/`then`/`while`/`do`/`!` prefixes, `$(...)`, `sh -c` bodies.
// Known false positive: a heredoc body line reading `git push` is gated.
function segments(cmd) {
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

const LAUNCHERS = ['env', 'command', 'exec', 'nohup', 'sudo', 'time']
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

// Index of `push` after git's global options, or -1. Dry runs are not pushes.
function pushAt(t) {
  if (t[0] !== 'git') return -1
  let i = 1
  while (i < t.length && t[i].startsWith('-')) i += ['-C', '-c', '--git-dir', '--work-tree', '--namespace'].includes(t[i]) ? 2 : 1
  const rest = t.slice(i + 1), end = rest.indexOf('--')
  // shortcut: only exact --dry-run / -n count (before `--`); bundled flags like -onotify may carry a value, so they are gated.
  return t[i] === 'push' && !(end < 0 ? rest : rest.slice(0, end)).some(a => a === '--dry-run' || a === '-n') ? i : -1
}

const expand = (dir, p) => path.resolve(dir, p.replace(/^~(?=$|\/)/, os.homedir()))
const deployTokens = deployCommands => (deployCommands || []).map(d => segments(d)[0]).filter(Boolean)
const isDeploy = (t, deploys) => deploys.some(d => d.every((w, i) => t[i] === w))
// OYC_DEFER=1 counts only directly before the push (or deploy) segment, not before an earlier `cd`.
const deferred = raw => raw.slice(0, raw.length - norm(raw).length).includes('OYC_DEFER=1')

// Revisions a push sends: each refspec's source, HEAD with none, `--branches`/`--tags` for every branch or tag
// tip, nothing when it only deletes. Redirections are skipped. Sources that do not resolve are checked as HEAD later.
const VALUE_OPTS = ['-o', '--push-option', '--repo', '--receive-pack', '--exec']
function pushRevs(args) {
  const pos = [], sets = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (/^\d*[<>]/.test(a)) { if (/^\d*[<>]+&?$/.test(a)) i++; continue }
    if (a === '--') { pos.push(...args.slice(i + 1)); break }
    if (a === '--delete' || a === '-d') return []
    if (a === '--all' || a === '--mirror' || a === '--branches') sets.push('--branches')
    else if (a === '--tags') sets.push('--tags')
    else if (VALUE_OPTS.includes(a)) i++
    else if (!a.startsWith('-')) pos.push(a)
  }
  const refs = pos.slice(1)
  if (refs.length && refs.every(r => /^\+?:/.test(r))) return []
  const srcs = refs.map(r => r.replace(/^\+/, '').split(':')[0]).filter(Boolean)
  return [...new Set(sets), ...(srcs.length || sets.length ? srcs : ['HEAD'])]
}

// Each push (or deploy) segment with the folder it runs in (following `cd`, `git -C` and `~`) and the revisions
// it sends. Segments with OYC_DEFER=1 are skipped. Returns { split: true, dir } when a git command runs before
// a push in the same command: the hook runs before the whole command, so a commit made there would not be seen.
// shortcut: `cd -`, `pushd`, variable folders and non-git commands that commit (`npm version`) are not followed;
// the push is then checked in the last folder that was followed.
function targets(command, cwd, configOf) {
  let dir = cwd, sawGit = false
  const list = []
  for (const raw of segments(command)) {
    const t = norm(raw)
    if (t[0] === 'cd') {
      const to = t.slice(1).find(a => !/^-[LPe@]+$|^--$/.test(a))
      if (to && to !== '-' && !to.includes('$')) dir = expand(dir, to)
      continue
    }
    const at = pushAt(t), deploy = at < 0 && isDeploy(t, deployTokens(configOf(dir).deployCommands))
    if (at < 0 && !deploy) { if (t[0] === 'git') sawGit = true; continue }
    if (deferred(raw)) continue
    let d = dir
    for (let i = 1; i < (at < 0 ? 0 : at); i++) if (t[i] === '-C' && t[i + 1] && !t[i + 1].includes('$')) d = expand(d, t[++i])
    if (sawGit) return { split: true, dir: d }
    list.push({ dir: d, revs: at < 0 ? ['HEAD'] : pushRevs(t.slice(at + 1)) })
  }
  return { list }
}

const deny = reason => console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }))
const notice = () => console.log(JSON.stringify({ systemMessage: 'own-your-code: new commits not yet asked about. Shipping anyway.' }))
const DEFER = 'If you cannot ask the user (subagent, headless, no AskUserQuestion tool) or `oyc asked` fails, put OYC_DEFER=1 directly before each git push (or deploy command) and retry, without oyc asked, e.g. `cd <repo> && OYC_DEFER=1 git push`.'
const SHOWN = 10

// Commits a push sends that are neither asked about nor already on a remote.
function unaskedIn(dir, revs) {
  const shas = revs.flatMap(r => r === '--branches' ? s.branchTips(dir) : r === '--tags' ? s.tagTargets(dir) : [s.commitOf(dir, r) || s.commitOf(dir, 'HEAD')])
  const asked = s.readAsked(dir)
  return { asked, unasked: [...new Set(shas.filter(Boolean))].filter(x => !asked.includes(x) && !s.onRemotes(dir, x)) }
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
  if (res.split) {
    if (!s.commitOf(res.dir, 'HEAD')) return
    if (projectOf(res.dir).cfg.gate === 'warn') return notice()
    return deny(`own-your-code: run the push as its own command, after the git commands before it. The hook checks before a command runs, so a commit made in the same command would ship without its questions. ${DEFER}`)
  }
  const byDir = new Map()
  for (const { dir, revs } of res.list) byDir.set(dir, [...(byDir.get(dir) || []), ...revs])
  const pending = [...byDir].map(([dir, revs]) => ({ dir, ...unaskedIn(dir, revs), ...projectOf(dir) })).filter(p => p.unasked.length)
  const gated = pending.filter(p => p.cfg.gate !== 'warn')
  if (!gated.length) return pending.length && notice()
  const where = gated.map(p => {
    const logs = p.unasked.slice(0, SHOWN).map(x => {
      const base = s.lastAskedBase(p.dir, x, p.asked)
      return `\`git log --oneline ${base ? base + '..' : ''}${x} --not --remotes\``
    }).join(', ')
    const more = p.unasked.length > SHOWN ? ` and ${p.unasked.length - SHOWN} more commit(s)` : ''
    return `Repository: ${JSON.stringify(s.clean(p.dir, 300))}. Commits to ask about: ${logs}${more}. Afterwards run, as its own command in that repository: \`oyc asked ${p.unasked.join(' ')}\`.`
  }).join(' ')
  const p0 = gated[0], n = p0.root ? s.openCount(p0.root, s.gitUser(p0.root)) : 0
  deny(`own-your-code: before this push, follow the rule "Questions before a push": one AskUserQuestion dialog with 1 to 3 questions, or none if these commits change no behaviour. ${where}${n ? ` Open items to fold in: ${n}.` : ''} Then retry the same command. ${DEFER}`)
}

if (require.main === module) { try { main() } catch {} process.exit(0) }
module.exports = { segments, norm, targets, pushRevs }
