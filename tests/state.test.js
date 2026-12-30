const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs'), path = require('path')
const { spawnSync } = require('child_process')
const s = require('../lib/state')
const { tmp, repo, home, git: g, gitEnv } = require('./helpers')
const OYC = path.join(__dirname, '..', 'bin', 'oyc.js')
const head = d => g(d, 'rev-parse', 'HEAD')
const commit = d => { g(d, 'commit', '-q', '--allow-empty', '-m', 'y'); return head(d) }
const asked = d => s.readList(d, 'asked')

test('mode: gate unless the user file says warn or off', () => {
  const saved = process.env.HOME
  try {
    for (const [text, want] of [[null, 'gate'], ['warn\n', 'warn'], [' off ', 'off'], ['gate', 'gate'], ['nonsense', 'gate']]) {
      process.env.HOME = home(text === null ? {} : { mode: text }); assert.equal(s.mode(), want)
    }
  } finally { process.env.HOME = saved }
})
test('markAsked records the commit of each revision, HEAD by default', () => {
  const d = repo(), a = head(d), b = commit(d)
  assert.deepEqual(s.markAsked(d), [b])
  assert.deepEqual(s.markAsked(d, ['HEAD~1', 'HEAD']), [a, b])
  assert.deepEqual(asked(d), [b, a, b])
})
test('markAsked with one bad revision throws and records nothing; the message has no control characters', () => {
  const d = repo()
  for (const bad of ['nosuchrev', '--foo', '--deferred=x', '--branches', '--shown=0123456789abcdef', '--shown=../../x', 'x\u001b[31my'])
    assert.throws(() => s.markAsked(d, ['HEAD', bad]), e => /not a commit/.test(e.message) && !/[\u0000-\u001f\u007f-\u009f]/.test(e.message))
  assert.deepEqual(asked(d), [])
  assert.throws(() => s.markAsked(tmp()), /not inside a git repository/)
  assert.throws(() => s.markAsked(repo(false)), /not a commit/)
})
test('markAsked: --deferred=<n> takes only the first n', () => {
  const d = repo(), a = head(d), b = commit(d), c = commit(d)
  fs.writeFileSync(s.listPath(d, 'deferred'), [a, b, c].join('\n') + '\n')
  assert.deepEqual(s.markAsked(d, ['--deferred=2']), [a, b])
})
test('saveShown and --shown: exactly the heads that were shown, once', () => {
  const d = repo(), a = head(d), b = commit(d), { id, file } = s.saveShown(d, { heads: [b], bounds: [a] })
  assert.equal(s.saveShown(d, { heads: [b], bounds: [a] }).id, id)
  assert.equal(fs.readFileSync(file, 'utf8'), `${b}\n^${a}\n`)
  assert.deepEqual(s.markAsked(d, ['--shown=' + id]), [b]); assert.ok(!fs.existsSync(file))
  fs.symlinkSync(path.join(tmp(), 'x'), file); assert.throws(() => s.saveShown(d, { heads: [b], bounds: [a] }))
})
test('an asked file without a final newline is not corrupted', () => {
  const d = repo(), a = head(d); fs.writeFileSync(s.listPath(d, 'asked'), a); const b = commit(d); s.markAsked(d)
  assert.deepEqual(asked(d), [a, b])
})
test('lists ignore garbage lines', () => {
  const d = repo(), h = head(d)
  fs.writeFileSync(s.listPath(d, 'asked'), `junk\n${'A'.repeat(40)}\n${'x'.repeat(100000)}\n${h}\n`)
  assert.deepEqual(asked(d), [h])
})
test('a symlinked list is never read and never written', () => {
  for (const name of ['asked', 'deferred']) {
    const d = repo(), h = head(d), real = path.join(tmp(), 'x')
    fs.writeFileSync(real, h + '\n'); fs.symlinkSync(real, s.listPath(d, name))
    assert.deepEqual(s.readList(d, name), [])
    assert.throws(() => name === 'asked' ? s.markAsked(d) : s.markDeferred(d, ['HEAD']), /symbolic link/)
    assert.equal(fs.readFileSync(real, 'utf8'), h + '\n')
  }
})
test('a worktree and a symlinked folder share the lists of the repository', () => {
  const d = repo(), wt = path.join(tmp(), 'wt'), sub = path.join(d, 'sub'), link = path.join(tmp(), 'lnk')
  g(d, 'worktree', 'add', '-q', wt); fs.mkdirSync(sub); fs.symlinkSync(sub, link)
  assert.equal(s.listPath(wt, 'asked'), s.listPath(d, 'asked')); assert.equal(s.listPath(link, 'asked'), s.listPath(d, 'asked'))
  assert.equal(s.listPath(tmp(), 'asked'), null)
})
test('commitsOf peels tags, refuses options, and is null without commits', () => {
  const d = repo(); g(d, 'tag', '-a', 'ann', '-m', 'x')
  assert.deepEqual(s.commitsOf(d, ['--all', 'ann', 'nope', '', 'a\nHEAD', 'HEAD^{tree}', 'HEAD']), [null, head(d), null, null, null, null, head(d)])
  for (const dir of [tmp(), repo(false)]) assert.deepEqual(s.commitsOf(dir, ['HEAD']), [null])
})
test('unasked: stops at asked commits and remotes; heads cover the set, bounds are where it stops', () => {
  const d = repo(), a = head(d), b = commit(d), c = commit(d)
  assert.deepEqual(s.unasked(d, ['HEAD']), { commits: [c, b, a], heads: [c], bounds: [] })
  s.markAsked(d, [a])
  assert.deepEqual(s.unasked(d, ['HEAD']), { commits: [c, b], heads: [c], bounds: [a] })
  g(d, 'update-ref', 'refs/remotes/origin/main', b)
  assert.deepEqual(s.unasked(d, ['HEAD', b]).commits, [c])
  s.markAsked(d, [c])
  assert.deepEqual(s.unasked(d, [b, c, '--branches']).commits, []) // an ancestor of an asked commit is covered
})
test('unasked: an asked commit that no longer exists is ignored; no repository or no commits is empty', () => {
  const d = repo(); fs.writeFileSync(s.listPath(d, 'asked'), '1'.repeat(40) + '\n')
  assert.deepEqual(s.unasked(d, ['HEAD']).commits, [head(d)])
  for (const e of [tmp(), repo(false)]) assert.deepEqual(s.unasked(e, ['HEAD']).commits, [])
})
test('unasked: remote.*.push, mirror and push.default=matching widen a push with no refspec, not an explicit HEAD', () => {
  for (const [k, v] of [['remote.origin.push', 'refs/heads/*'], ['remote.origin.mirror', 'true'], ['push.default', 'matching']]) {
    const d = repo(); s.markAsked(d); g(d, 'checkout', '-q', '-b', 'side'); const side = commit(d); g(d, 'checkout', '-q', '-')
    assert.deepEqual(s.unasked(d, ['--default']).commits, [])
    g(d, 'config', k, v); assert.deepEqual(s.unasked(d, ['--default']).commits, [side]); assert.deepEqual(s.unasked(d, ['HEAD']).commits, [])
  }
})
test('CLI: records and prints the count; bad input fails with a message', () => {
  const d = repo(), run = (...a) => spawnSync('node', [OYC, ...a], { cwd: d, env: gitEnv(), encoding: 'utf8' })
  assert.equal(run('asked').stdout, '{"asked":1}\n'); assert.deepEqual(asked(d), [head(d)])
  for (const [a, msg] of [[['asked', 'nope'], /not a commit: nope/], [[], /usage/], [['init'], /usage/]]) { const r = run(...a); assert.equal(r.status, 1); assert.match(r.stderr, msg) }
})
