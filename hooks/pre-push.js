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

function isShipCommand(command, deployCommands) {
  if (typeof command !== 'string') return false
  const deploys = (deployCommands || []).map(d => segments(d)[0]).filter(Boolean)
  return segments(command).map(stripEnv).some(t => isPush(t) || deploys.some(d => d.every((w, i) => t[i] === w)))
}

function main() {
  if (process.env.CI || process.env.OYC_DISABLE === '1') return
  const input = JSON.parse(require('fs').readFileSync(0, 'utf8'))
  const command = input && input.tool_input && input.tool_input.command
  if (typeof command !== 'string') return
  const root = s.findProject(typeof input.cwd === 'string' && input.cwd ? input.cwd : process.cwd())
  if (!root) return
  const cfg = s.readConfig(root)
  if (!isShipCommand(command, cfg.deployCommands)) return
  const n = s.openCount(root, s.gitUser(root))
  if (!n) return
  if (cfg.gate === 'warn') return console.log(JSON.stringify({ systemMessage: `own-your-code: ${n} open understanding item(s). Shipping anyway.` }))
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny',
    permissionDecisionReason: `own-your-code: ${n} open understanding item(s) for this work. Go through them with the user now (pending skill, at most 10 questions). If the user explicitly says to ship anyway, run \`oyc skip-open --reason '<their words>'\` as plain text with no backticks, $ or quote characters, and retry.` } }))
}

if (require.main === module) { try { main() } catch {} process.exit(0) }
module.exports = { isShipCommand }
