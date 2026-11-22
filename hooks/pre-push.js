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

const isPush = t => {
  if (t[0] !== 'git') return false
  let i = 1
  while (i < t.length && t[i].startsWith('-')) i += ['-C', '-c', '--git-dir', '--work-tree', '--namespace'].includes(t[i]) ? 2 : 1
  const rest = t.slice(i + 1), end = rest.indexOf('--')
  // shortcut: only exact --dry-run / -n count (before `--`); bundled flags like -onotify may carry a value, so they are gated.
  return t[i] === 'push' && !(end < 0 ? rest : rest.slice(0, end)).some(a => a === '--dry-run' || a === '-n')
}

const isShipSeg = (t, deploys) => isPush(t) || deploys.some(d => d.every((w, i) => t[i] === w))
const deployTokens = deployCommands => (deployCommands || []).map(d => segments(d)[0]).filter(Boolean)

function isShipCommand(command, deployCommands) {
  if (typeof command !== 'string') return false
  const deploys = deployTokens(deployCommands)
  return segments(command).some(t => isShipSeg(stripEnv(t), deploys))
}

// True when every ship segment carries OYC_DEFER=1 among its leading VAR=value tokens.
function isDeferred(command, deployCommands) {
  const deploys = deployTokens(deployCommands)
  const ship = segments(command).filter(t => isShipSeg(stripEnv(t), deploys))
  return ship.length > 0 && ship.every(t => t.slice(0, t.length - stripEnv(t).length).includes('OYC_DEFER=1'))
}

// Folder the push runs in: follows `cd <dir>` segments before it and `git -C <dir>`, so `cd repo && git push` from another folder is seen.
// shortcut: `cd` with no argument, `cd -`, `pushd` and variables are not followed; the session folder is kept then.
function pushDir(command, cwd) {
  let dir = cwd
  for (const raw of segments(command)) {
    const t = stripEnv(raw)
    if (t[0] === 'cd' && t[1] && t[1] !== '-' && !t[1].includes('$')) dir = path.resolve(dir, t[1].replace(/^~(?=$|\/)/, os.homedir()))
    else if (isPush(t)) {
      const c = t.indexOf('-C')
      return c > 0 && c < t.indexOf('push') && t[c + 1] ? path.resolve(dir, t[c + 1]) : dir
    }
  }
  return dir
}

function main() {
  if (process.env.CI || process.env.OYC_DISABLE === '1') return
  const input = JSON.parse(require('fs').readFileSync(0, 'utf8'))
  const command = input && input.tool_input && input.tool_input.command
  if (typeof command !== 'string') return
  const cwd = pushDir(command, typeof input.cwd === 'string' && input.cwd ? input.cwd : process.cwd())
  const root = s.findProject(cwd)
  const cfg = root ? s.readConfig(root) : { gate: 'gate', deployCommands: [] }
  if (!isShipCommand(command, cfg.deployCommands) || isDeferred(command, cfg.deployCommands)) return
  const head = s.gitHead(cwd)
  if (!head) return
  const asked = s.readAsked(cwd)
  if (asked.includes(head)) return
  if (root && cfg.gate === 'warn') return console.log(JSON.stringify({ systemMessage: 'own-your-code: new commits not yet asked about. Shipping anyway.' }))
  const n = root ? s.openCount(root, s.gitUser(root)) : 0
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny',
    permissionDecisionReason: `own-your-code: before this push, ask the user about the commits not yet asked about, as the rule "Questions before a push" says (one AskUserQuestion dialog, 1 to 3 questions). Last asked: ${asked[asked.length - 1] || 'none'}.${n ? ` Open items to fold in: ${n}.` : ''} Then run \`oyc asked\` and retry. If you cannot ask the user (subagent, headless, no AskUserQuestion tool), retry as OYC_DEFER=1 git push … without running oyc asked.` } }))
}

if (require.main === module) { try { main() } catch {} process.exit(0) }
module.exports = { isShipCommand, isDeferred, pushDir }
