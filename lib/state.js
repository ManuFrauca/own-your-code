const fs = require('fs'), os = require('os'), path = require('path')
const { execFileSync } = require('child_process')

const CONFIG = () => path.join(os.homedir(), '.config', 'own-your-code')
const isLink = p => { try { return fs.lstatSync(p).isSymbolicLink() } catch { return false } }
const clean = (s, max) => String(s).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)

// What the push hook does: `gate` (default), `warn` or `off`. One word in the user's own config, never read from a repository.
function mode() {
  try { const m = fs.readFileSync(path.join(CONFIG(), 'mode'), 'utf8').trim(); return ['warn', 'off'].includes(m) ? m : 'gate' } catch { return 'gate' }
}

// The repository's own config can name a command as its remote, and git runs it to fetch a missing object. The hook runs
// before the user approves anything, so git must never contact a remote from here.
const git = (cwd, args, opts) => execFileSync('git', ['-C', cwd, ...args], {
  cwd: __dirname, timeout: 2000, encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'], maxBuffer: 2 ** 28,
  env: { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none' }, ...opts,
}).trim()

// A revision's commit SHA, or null. Revisions that look like options are refused.
function commitOf(cwd, rev) {
  if (typeof rev !== 'string' || !rev || rev.startsWith('-')) return null
  try { return git(cwd, ['rev-parse', '--verify', '--quiet', rev + '^{commit}']) || null } catch { return null }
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
  if (shas.length) fs.appendFileSync(f, shas.map(x => x + '\n').join(''))
}

// `git push` with no refspec follows this configuration when it exists, instead of sending HEAD.
function pushIsConfigured(cwd) {
  try { return /^remote\..*\.(push |mirror true)|^push\.default matching/m.test(git(cwd, ['config', '--get-regexp', '^(remote\\..*\\.(push|mirror)|push\\.default)$'])) } catch { return false }
}

// The commits reachable from `revs` (revisions, `--branches`, `--tags`) that are not on a remote-tracking branch and
// not reachable from an asked commit. One git process whatever the number of branches. A revision that does not
// resolve becomes `--branches`. `heads` are the commits nothing else in the set builds on, so recording those as asked
// covers the set; `bounds` are where the set stops. Throws when git fails or takes over 8 seconds.
function unasked(cwd, revs) {
  const all = revs.includes('HEAD') && pushIsConfigured(cwd) ? [...revs, '--branches', '--tags'] : revs
  const args = [...new Set(all.map(r => r === '--branches' || r === '--tags' ? r : commitOf(cwd, r) || '--branches'))]
  const res = { args, commits: [], heads: [], bounds: [] }
  if (!listPath(cwd, 'asked')) return res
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

// Remembers what a push with OYC_DEFER=1 sends: once pushed, those commits are on a remote and `unasked` skips them.
function markDeferred(cwd, revs) {
  const known = new Set(readList(cwd, 'deferred'))
  appendList(cwd, 'deferred', unasked(cwd, revs).commits.filter(x => !known.has(x)))
}

// Appends the commit of each revision (default HEAD). `--branches` and `--tags` mean every tip, `--deferred=<n>` the
// first n deferred commits. Throws a message the CLI prints, and then records nothing.
function markAsked(cwd, revs = ['HEAD']) {
  if (!listPath(cwd, 'asked')) throw new Error('not inside a git repository')
  const shas = revs.flatMap(r => {
    if (r === '--branches' || r === '--tags') return git(cwd, ['rev-parse', r]).split('\n').filter(Boolean)
    const n = r.match(/^--deferred=(\d+)$/)
    if (n) return readList(cwd, 'deferred').slice(0, +n[1])
    const x = commitOf(cwd, r)
    if (!x) throw new Error(`not a commit: ${clean(r, 80)}`)
    return [x]
  })
  appendList(cwd, 'asked', shas)
  return shas
}

module.exports = { CONFIG, isLink, clean, mode, commitOf, listPath, readList, unasked, markDeferred, markAsked }
