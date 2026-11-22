const os = require('os'), path = require('path')
const s = require('../lib/state')

// Quote-aware split into command segments of tokens. Parses only; never runs anything.
// shortcut: not gated, fail open: subshells `( )`, `{ }`, `then`/`!`/`time` prefixes, `$(...)`, `sh -c` bodies.
// Known false positive: a bare heredoc body line reading `git push` is gated.
function segments(cmd) {
  const out = []; let toks = [], cur = '', has = false, q = null
  const word = () => { if (has) toks.push(cur); cur = ''; has = false }
  const seg = () => { word(); if (toks.length) out.push(toks); toks = [] }
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i]
    if (q) { if (c === q) q = null; else if (c === '\\' && q === '"' && i + 1 < cmd.length) cur += cmd[++i]; else cur += c }
    else if (c === '"' || c === "'") { q = c; has = true }
    else if (c === '\\' && i + 1 < cmd.length) { cur += cmd[++i]; has = true }
    else if (c === ';' || c === '|' || c === '&' || c === '\n') seg()
    else if (/\s/.test(c)) word()
    else { cur += c; has = true }
  }
  seg()
  return out
}

const stripEnv = t => { while (t.length && /^[A-Za-z_]\w*=/.test(t[0])) t = t.slice(1); return t }

const LAUNCHERS = ['env', 'command', 'exec', 'nohup', 'sudo']
// Drops VAR=value prefixes and launchers, and reads /path/to/git as git.
// shortcut: launcher options (`sudo -u x`, `env -i`) are not skipped, so such pushes are not gated.
function norm(t) {
  t = stripEnv(t)
  while (LAUNCHERS.includes(t[0])) t = stripEnv(t.slice(1))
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
const deferred = raw => raw.slice(0, raw.length - norm(raw).length).includes('OYC_DEFER=1')

function isShipCommand(command, deployCommands) {
  if (typeof command !== 'string') return false
  const deploys = deployTokens(deployCommands)
  return segments(command).some(raw => { const t = norm(raw); return pushAt(t) >= 0 || isDeploy(t, deploys) })
}

// True when every ship segment carries OYC_DEFER=1 before the command.
function isDeferred(command, deployCommands) {
  const deploys = deployTokens(deployCommands)
  const ship = segments(command).filter(raw => { const t = norm(raw); return pushAt(t) >= 0 || isDeploy(t, deploys) })
  return ship.length > 0 && ship.every(deferred)
}

// Revisions a push sends: each refspec's source, HEAD with none, every branch for --all/--mirror, none for --delete.
const VALUE_OPTS = ['-o', '--push-option', '--repo', '--receive-pack', '--exec']
function pushRevs(args) {
  const pos = []; let all = false
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--') { pos.push(...args.slice(i + 1)); break }
    if (a === '--delete' || a === '-d') return []
    if (a === '--all' || a === '--mirror' || a === '--branches') all = true
    else if (VALUE_OPTS.includes(a)) i++
    else if (!a.startsWith('-')) pos.push(a)
  }
  if (all) return ['--branches']
  const srcs = pos.slice(1).map(r => r.replace(/^\+/, '').split(':')[0]).filter(Boolean)
  return srcs.length ? srcs : ['HEAD']
}

// Each ship segment with the folder it runs in (following `cd` and `git -C`) and the revisions it sends.
// Returns { split: true } when a git command runs before a push in the same command: the hook runs before the
// whole command, so a commit made there would not be seen.
// shortcut: `cd -`, `pushd`, variables and non-git commands that commit (`npm version`) are not followed.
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
    if (sawGit) return { split: true }
    let d = dir
    for (let i = 1; i < (at < 0 ? 0 : at); i++) if (t[i] === '-C' && t[i + 1] && !t[i + 1].includes('$')) d = expand(d, t[++i])
    list.push({ dir: d, revs: at < 0 ? ['HEAD'] : pushRevs(t.slice(at + 1)) })
  }
  return { list }
}

const deny = reason => console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }))

function main() {
  if (process.env.CI || process.env.OYC_DISABLE === '1') return
  const input = JSON.parse(require('fs').readFileSync(0, 'utf8'))
  const command = input && input.tool_input && input.tool_input.command
  if (typeof command !== 'string') return
  const cache = {}
  const projectOf = dir => cache[dir] || (cache[dir] = (root => ({ root, cfg: root ? s.readConfig(root) : {} }))(s.findProject(dir)))
  const res = targets(command, typeof input.cwd === 'string' && input.cwd ? input.cwd : process.cwd(), dir => projectOf(dir).cfg)
  if (res.split) return deny('own-your-code: run the push as its own command, after the git commands before it. The hook checks before a command runs, so a commit made in the same command would ship without its questions.')
  const pending = []
  for (const { dir, revs } of res.list) {
    const shas = [...new Set(revs.flatMap(r => r === '--branches' ? s.branchTips(dir) : [s.commitOf(dir, r)]).filter(Boolean))]
    const asked = s.readAsked(dir), unasked = shas.filter(x => !asked.includes(x))
    if (unasked.length) pending.push({ dir, unasked, asked, ...projectOf(dir) })
  }
  const gated = pending.filter(p => !(p.root && p.cfg.gate === 'warn'))
  if (!gated.length) return pending.length && console.log(JSON.stringify({ systemMessage: 'own-your-code: new commits not yet asked about. Shipping anyway.' }))
  const where = gated.map(p => `Repository: ${JSON.stringify(s.clean(p.dir, 300))}. Commits to ask about: ${p.unasked.map(x => {
    const base = s.lastAskedBase(p.dir, x, p.asked)
    return `git log --oneline ${base ? base + '..' : ''}${x} --not --remotes`
  }).join(' ; ')}. Afterwards run, as its own command in that repository: oyc asked ${p.unasked.join(' ')}.`).join(' ')
  const p0 = gated[0], n = p0.root ? s.openCount(p0.root, s.gitUser(p0.root)) : 0
  deny(`own-your-code: before this push, follow the rule "Questions before a push": one AskUserQuestion dialog with 1 to 3 questions, or none if these commits change no behaviour. ${where}${n ? ` Open items to fold in: ${n}.` : ''} Then retry the same command. If you cannot ask the user (subagent, headless, no AskUserQuestion tool) or oyc asked fails, retry the same command prefixed with OYC_DEFER=1, without oyc asked.`)
}

if (require.main === module) { try { main() } catch {} process.exit(0) }
module.exports = { isShipCommand, isDeferred, targets, pushRevs }
