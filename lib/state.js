const fs = require('fs'), path = require('path'), crypto = require('crypto')
const { execFileSync } = require('child_process')

const DIR = '.own-your-code'
const STATUSES = ['open', 'cleared', 'skipped']
const MAX_LINE = 4096, MAX_ITEMS_FILE = 5e6, MAX_CONFIG = 64 * 1024
const file = (root, name) => path.join(root, DIR, name)

const today = () => {
  const d = new Date(), p = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

const isLink = p => { try { return fs.lstatSync(p).isSymbolicLink() } catch { return false } }

// True when the folder (if present) and each direct entry are real, not symlinks.
function stateIsSafe(state) {
  try {
    if (!fs.lstatSync(state).isDirectory()) return false
    if (fs.readdirSync(state).some(e => isLink(path.join(state, e)))) return false
    const cs = path.join(state, 'cheatsheets')
    return !(fs.existsSync(cs) && fs.lstatSync(cs).isDirectory() && fs.readdirSync(cs).some(e => isLink(path.join(cs, e))))
  } catch { return false }
}

// shortcut: only the uid is compared; on Windows (no getuid) the check is skipped.
const isForeignOwned = (st, uid) => uid !== undefined && st.uid !== uid

// A symlinked folder or entry means the project is untrusted: treated as not activated.
function findProject(cwd) {
  let dir = path.resolve(cwd)
  for (;;) {
    const state = path.join(dir, DIR)
    if (fs.existsSync(state) || isLink(state)) {
      const foreign = process.getuid && isLink(state) === false && isForeignOwned(fs.lstatSync(state), process.getuid())
      return stateIsSafe(state) && !foreign ? dir : null
    }
    const up = path.dirname(dir)
    if (up === dir) return null
    dir = up
  }
}

const isItem = o => o && typeof o === 'object' &&
  ['id', 'date', 'author', 'title', 'question'].every(k => typeof o[k] === 'string') &&
  /^[0-9a-f]{8}$/.test(o.id) && /^\d{4}-\d{2}-\d{2}$/.test(o.date) &&
  STATUSES.includes(o.status) && typeof o.weak === 'boolean' && typeof o.recalled === 'boolean'

function readItems(root) {
  let text
  try {
    const f = file(root, 'items.jsonl')
    if (fs.statSync(f).size > MAX_ITEMS_FILE) return []
    text = fs.readFileSync(f, 'utf8')
  } catch { return [] }
  const out = []
  for (const l of text.split('\n')) {
    if (!l.trim() || Buffer.byteLength(l) > MAX_LINE) continue
    try { const o = JSON.parse(l); if (isItem(o)) out.push(o) } catch {}
  }
  return out
}

const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { cwd: __dirname, timeout: 2000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()

function gitUser(root) {
  try { return git(root, 'config', 'user.name') || 'unknown' } catch { return 'unknown' }
}

// A revision's commit SHA, or null. Revisions that look like options are refused.
function commitOf(cwd, rev) {
  if (typeof rev !== 'string' || !rev || rev.startsWith('-')) return null
  try { return git(cwd, 'rev-parse', '--verify', '--quiet', rev + '^{commit}') || null } catch { return null }
}
const refTips = (cwd, refs) => { try { return git(cwd, 'for-each-ref', '--format=%(*objectname) %(objectname)', refs).split('\n').map(l => l.trim().split(' ')[0]).filter(Boolean) } catch { return [] } }
const branchTips = cwd => refTips(cwd, 'refs/heads')
// Annotated tags are peeled to their commit.
const tagTargets = cwd => refTips(cwd, 'refs/tags')

// True when every commit reachable from sha is already on a remote-tracking branch.
function onRemotes(cwd, sha) {
  try { return git(cwd, 'rev-list', '-n1', sha, '--not', '--remotes') === '' } catch { return false }
}

// Local lists of commit SHAs (asked about; pushed with OYC_DEFER=1). They live in the common git dir, so worktrees
// share them. git answers relative to the physical folder, so a symlinked cwd is resolved first.
function listPath(cwd, name) {
  try { const real = fs.realpathSync(cwd); return path.join(path.resolve(real, git(real, 'rev-parse', '--git-common-dir')), name) } catch { return null }
}
const askedPath = cwd => listPath(cwd, 'own-your-code-asked')

const SHA = /^[0-9a-f]{40}$|^[0-9a-f]{64}$/

function readList(f) {
  if (!f || isLink(f)) return []
  try { return fs.readFileSync(f, 'utf8').split('\n').filter(l => SHA.test(l)) } catch { return [] }
}
const readAsked = cwd => readList(askedPath(cwd))
const readDeferred = cwd => readList(listPath(cwd, 'own-your-code-deferred'))

function appendList(f, shas) {
  if (!f) throw new Error('not inside a git repository')
  if (isLink(f)) throw new Error('list file is a symbolic link; refusing to write')
  if (shas.length) fs.appendFileSync(f, shas.map(x => x + '\n').join(''))
}
const markDeferred = (cwd, shas) => appendList(listPath(cwd, 'own-your-code-deferred'), shas.filter(x => SHA.test(x)))

// Most recently recorded of the last 10 asked SHAs that is an ancestor of sha, or null; other branches' entries are skipped.
function lastAskedBase(cwd, sha, asked) {
  for (const a of asked.slice(-10).reverse()) {
    try { git(cwd, 'merge-base', '--is-ancestor', a, sha); return a } catch {}
  }
  return null
}

// Appends the commit of each revision (default HEAD). Throws a message the CLI prints.
function markAsked(cwd, revs = ['HEAD']) {
  const f = askedPath(cwd)
  if (!f) throw new Error('not inside a git repository')
  if (isLink(f)) throw new Error('asked file is a symbolic link; refusing to write')
  const shas = revs.map(r => { const x = commitOf(cwd, r); if (!x) throw new Error(`not a commit: ${clean(r, 80)}`); return x })
  appendList(f, shas)
  return shas
}

function addItem(root, { title, question, status = 'open', weak = false }) {
  const item = { id: crypto.randomBytes(4).toString('hex'), date: today(), author: gitUser(root), title, question, status, weak, recalled: false }
  fs.appendFileSync(file(root, 'items.jsonl'), JSON.stringify(item) + '\n')
  return item
}

// Rewrites via temp file + rename. Only valid items are kept, so corrupt lines are dropped on write.
function rewrite(root, items) {
  const target = file(root, 'items.jsonl'), tmpFile = target + '.' + process.pid + '.tmp'
  fs.writeFileSync(tmpFile, items.map(i => JSON.stringify(i) + '\n').join(''))
  fs.renameSync(tmpFile, target)
}

function update(root, match, patch) {
  const items = readItems(root); let n = 0
  for (const i of items) if (match(i)) { Object.assign(i, patch); n++ }
  if (n) rewrite(root, items)
  return n
}

function setStatus(root, ids, status, { weak } = {}) {
  const patch = { status }
  if (weak !== undefined) patch.weak = weak
  return update(root, i => ids.includes(i.id), patch)
}

function markRecalled(root, id, { weak } = {}) {
  const patch = { recalled: true }
  if (weak !== undefined) patch.weak = weak
  return update(root, i => i.id === id, patch) > 0
}

const openCount = (root, author) => readItems(root).filter(i => i.author === author && i.status === 'open').length

function recallCandidate(root, author, day) {
  return readItems(root).filter(i => i.author === author && i.date < day && !i.recalled)
    .sort((a, b) => a.date.localeCompare(b.date))[0] || null
}

function readConfig(root) {
  const c = { gate: 'gate', deployCommands: [], shared: false }
  let o
  try {
    const f = file(root, 'config.json')
    if (fs.statSync(f).size > MAX_CONFIG) return c
    o = JSON.parse(fs.readFileSync(f, 'utf8'))
  } catch { return c }
  if (!o || typeof o !== 'object') return c
  if (o.gate === 'warn') c.gate = 'warn'
  if (Array.isArray(o.deployCommands)) c.deployCommands = o.deployCommands.filter(x => typeof x === 'string').map(x => x.trim()).filter(x => x && x.length <= 200).slice(0, 20)
  if (o.shared === true) c.shared = true
  return c
}

function init(root, { shared }) {
  const dir = path.join(root, DIR)
  if (isLink(dir) || (fs.existsSync(dir) && !stateIsSafe(dir))) throw new Error(`${DIR} is or contains a symbolic link; refusing to write`)
  fs.mkdirSync(path.join(dir, 'cheatsheets'), { recursive: true })
  const make = (name, content) => { try { fs.writeFileSync(path.join(dir, name), content, { flag: 'wx' }) } catch (e) { if (e.code !== 'EEXIST') throw e } }
  make('items.jsonl', '')
  make('log.md', '# Log\n')
  make('glossary.md', '# Glossary\n')
  make('audiences.md', '# Audiences\n')
  make('config.json', JSON.stringify({ gate: 'gate', deployCommands: [], shared: false }, null, 2) + '\n')
  // Fail-safe: shared only when the exclude line is verifiably gone; otherwise local.
  const excluded = shared && unexcludeFromGit(root) ? 'shared' : excludeFromGit(root) ? 'git-exclude' : 'self-ignore'
  setShared(root, excluded === 'shared')
  // Local must stay local even when the exclude file cannot be written: the folder then ignores itself.
  fs.writeFileSync(path.join(dir, '.gitignore'), excluded === 'self-ignore' ? '*\n' : 'cheatsheets/\n')
  return excluded
}

// Rewrites config.json only when `shared` changes; temp file + rename, so a symlink is replaced, never followed.
function setShared(root, shared) {
  const c = readConfig(root)
  if (c.shared === shared) return
  const f = file(root, 'config.json'), tmp = f + '.tmp-' + process.pid
  fs.writeFileSync(tmp, JSON.stringify({ gate: c.gate, deployCommands: c.deployCommands, shared }, null, 2) + '\n', { flag: 'wx' })
  fs.renameSync(tmp, f)
}

// True when `.own-your-code/` is not in .git/info/exclude (already absent, or just removed). Other lines stay.
function unexcludeFromGit(root) {
  try {
    const git = path.join(root, '.git')
    if (!fs.existsSync(git)) return true // no git yet: nothing to exclude from
    if (!fs.statSync(git).isDirectory()) return false // worktree: exclude lives elsewhere, ambiguous
    const ex = path.join(git, 'info', 'exclude')
    if (isLink(path.join(git, 'info')) || isLink(ex)) return false
    let cur = ''
    try { cur = fs.readFileSync(ex, 'utf8') } catch (e) { if (e.code === 'ENOENT') return true; throw e }
    const lines = cur.split('\n')
    if (lines.includes(DIR + '/')) fs.writeFileSync(ex, lines.filter(l => l !== DIR + '/').join('\n'))
    return true
  } catch { return false }
}

// True when `.own-your-code/` is listed in .git/info/exclude (already, or just added).
function excludeFromGit(root) {
  try {
    const git = path.join(root, '.git')
    if (!fs.existsSync(git) || !fs.statSync(git).isDirectory()) return false
    const info = path.join(git, 'info'), ex = path.join(info, 'exclude')
    if (isLink(info) || isLink(ex)) return false
    let cur = ''
    try { cur = fs.readFileSync(ex, 'utf8') } catch {}
    if (!cur.split('\n').includes(DIR + '/')) {
      fs.mkdirSync(info, { recursive: true })
      fs.appendFileSync(ex, (cur && !cur.endsWith('\n') ? '\n' : '') + DIR + '/\n')
    }
    return true
  } catch { return false }
}

const clean = (s, max) => String(s).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)

module.exports = { clean, findProject, readItems, addItem, setStatus, markRecalled, openCount, recallCandidate, gitUser, commitOf, branchTips, tagTargets, onRemotes, listPath, askedPath, readAsked, readDeferred, markDeferred, lastAskedBase, markAsked, readConfig, today, init, isForeignOwned }
