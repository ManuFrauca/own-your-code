const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto')
const { execFileSync } = require('child_process')

const CONFIG = () => path.join(os.homedir(), '.config', 'own-your-code')
const isLink = p => { try { return fs.lstatSync(p).isSymbolicLink() } catch { return false } }
const clean = (s, max) => String(s).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)

// The JSON a hook receives, or {}. Antigravity's has its own field names, with `hookEventName`; Claude Code and Codex share one format.
function readInput() {
  try { return JSON.parse(fs.readFileSync(0, 'utf8')) || {} } catch { return {} }
}
const isAntigravity = input => typeof input.hookEventName === 'string'
// Prints text for the agent to read, in the format of the program that runs the hook.
const addContext = (input, event, text) => process.stdout.write(JSON.stringify(isAntigravity(input)
  ? { injectSteps: [{ systemMessage: { systemMessage: text } }] }
  : { hookSpecificOutput: { hookEventName: event, additionalContext: text } }) + '\n')

// What the push hook does: `gate` (default), `warn` or `off`. One word in the user's own config, never read from a repository.
function mode() {
  try { const m = fs.readFileSync(path.join(CONFIG(), 'mode'), 'utf8').trim(); return ['warn', 'off'].includes(m) ? m : 'gate' } catch { return 'gate' }
}

// The repository's own config can name a command as its remote, and git runs it to fetch a missing object. The hook runs
// before the user approves anything, so git must never contact a remote from here.
let deadline = Infinity
const limit = ms => { deadline = Date.now() + ms } // for all later git calls together
const git = (cwd, args, { timeout = 2000, ...opts } = {}) => execFileSync('git', ['-C', cwd, ...args], {
  cwd: __dirname, timeout: Math.max(1, Math.min(timeout, deadline - Date.now())), encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'], maxBuffer: 2 ** 28,
  env: { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none' }, ...opts,
}).trim()

// The commit SHA of each revision, or null, in one git process. Revisions that look like options are refused.
function commitsOf(cwd, revs) {
  const ok = revs.map(r => typeof r === 'string' && r !== '' && !/^-|\n/.test(r))
  try {
    const lines = git(cwd, ['cat-file', '--batch-check=%(objectname) %(objecttype)'], { input: revs.map((r, i) => (ok[i] ? r + '^{commit}' : '-') + '\n').join('') }).split('\n')
    return revs.map((_, i) => (ok[i] && lines[i].match(/^([0-9a-f]{40,64}) commit$/) || [])[1] || null)
  } catch { return revs.map(() => null) }
}

// Lists of commit SHAs (asked about; pushed with OYC_DEFER=1). They live in the common git dir, so worktrees share
// them. git answers relative to the physical folder, so a symlinked cwd is resolved first.
function listPath(cwd, name) {
  try { const real = fs.realpathSync(cwd); return path.join(path.resolve(real, git(real, ['rev-parse', '--git-common-dir'])), 'own-your-code-' + name) } catch { return null }
}
const SHA = /^[0-9a-f]{40}$|^[0-9a-f]{64}$/
function readList(cwd, name) {
  const f = listPath(cwd, name)
  if (!f || isLink(f)) return []
  try { return fs.readFileSync(f, 'utf8').split('\n').filter(l => SHA.test(l)) } catch { return [] }
}
function appendList(cwd, name, shas) {
  const f = listPath(cwd, name)
  if (!f) throw new Error('not inside a git repository')
  if (isLink(f)) throw new Error(`${name} file is a symbolic link; refusing to write`)
  if (shas.length) fs.appendFileSync(f, `\n${shas.join('\n')}\n`) // the leading newline protects a file edited by hand
}

// `git push` with no refspec follows this configuration when it exists, instead of sending HEAD.
function pushIsConfigured(cwd) {
  try { return /^remote\..*\.(push |mirror true)|^push\.default matching/m.test(git(cwd, ['config', '--get-regexp', '^(remote\\..*\\.(push|mirror)|push\\.default)$'])) } catch { return false }
}

// The commits reachable from `revs` that are not on a remote-tracking branch and not reachable from an asked commit.
// One rev-list whatever the number of branches. `revs` are revisions, `--branches`, `--tags` or `--default` (a push
// with no refspec); one that does not resolve becomes `--branches`. `heads` are the commits nothing else in the set
// builds on, so recording those as asked covers the set; `bounds` are where the set stops. Throws when git fails or
// takes over 8 seconds.
function unasked(cwd, revs) {
  const res = { commits: [], heads: [], bounds: [] }
  if (!listPath(cwd, 'asked')) return res
  const all = revs.flatMap(r => r !== '--default' ? [r] : pushIsConfigured(cwd) ? ['HEAD', '--branches', '--tags'] : ['HEAD'])
  const isSet = r => r === '--branches' || r === '--tags', named = all.filter(r => !isSet(r))
  const args = new Set([...all.filter(isSet), ...commitsOf(cwd, named).map(x => x || '--branches')])
  const lines = git(cwd, ['rev-list', '--ignore-missing', '--children', '--boundary', ...args, '--stdin', '--not', '--remotes'],
    { timeout: 8000, input: readList(cwd, 'asked').map(x => `^${x}\n`).join('') })
  for (const l of lines.split('\n').filter(Boolean)) {
    const [sha, child] = l.split(' ')
    if (sha[0] === '-') { res.bounds.push(sha.slice(1)); continue }
    res.commits.push(sha)
    if (!child) res.heads.push(sha)
  }
  return res
}

// Too many heads to fit in a message: saves them in a file named after its content, so the later `asked` command records
// what was shown, not what the branches point to by then. Returns the id and the path.
function saveShown(cwd, { heads, bounds }) {
  const text = [...heads, ...bounds.map(b => '^' + b)].join('\n') + '\n'
  const id = crypto.createHash('sha256').update(text).digest('hex').slice(0, 16), f = listPath(cwd, 'shown-' + id)
  try { fs.writeFileSync(f, text, { flag: 'wx' }) } catch (e) { if (e.code !== 'EEXIST' || isLink(f)) throw e }
  return { id, file: f }
}

// Remembers what a push with OYC_DEFER=1 sends: once pushed, those commits are on a remote and `unasked` skips them.
function markDeferred(cwd, revs) {
  const known = new Set(readList(cwd, 'deferred'))
  appendList(cwd, 'deferred', unasked(cwd, revs).commits.filter(x => !known.has(x)))
}

// Appends the commit of each revision (default HEAD). `--deferred=<n>` means the first n deferred commits and
// `--shown=<id>` the commits saved by saveShown. Throws a message the CLI prints, and then records nothing.
function markAsked(cwd, revs = ['HEAD']) {
  if (!listPath(cwd, 'asked')) throw new Error('not inside a git repository')
  const used = []
  const shas = revs.flatMap(r => {
    const n = r.match(/^--deferred=(\d+)$/), id = r.match(/^--shown=([0-9a-f]{16})$/)
    if (n) return readList(cwd, 'deferred').slice(0, +n[1])
    const found = id ? readList(cwd, 'shown-' + id[1]) : commitsOf(cwd, [r]).filter(Boolean)
    if (!found.length) throw new Error(`not a commit: ${clean(r, 80)}`)
    if (id) used.push(listPath(cwd, 'shown-' + id[1]))
    return found
  })
  appendList(cwd, 'asked', shas)
  for (const f of used) fs.rmSync(f, { force: true })
  return shas
}

module.exports = { readInput, isAntigravity, addContext, CONFIG, isLink, clean, mode, limit, commitsOf, listPath, readList, unasked, saveShown, markDeferred, markAsked }
