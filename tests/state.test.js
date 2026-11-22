const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs'), path = require('path')
const s = require('../lib/state')
const { tmp, project, itemsPath, line, write, repo, git: g } = require('./helpers')
const { execFileSync } = require('child_process')

test('findProject walks upward', () => {
  const root = project(); const deep = path.join(root, 'a', 'b'); fs.mkdirSync(deep, { recursive: true })
  assert.equal(s.findProject(deep), root)
})
test('findProject returns null when not activated', () => {
  assert.equal(s.findProject(tmp()), null)
})
test('findProject returns null for a symlinked folder', () => {
  const root = tmp(), real = tmp()
  fs.symlinkSync(real, path.join(root, '.own-your-code'))
  assert.equal(s.findProject(root), null)
})
test('findProject returns null when an entry inside is a symlink, without searching further', () => {
  const outer = project(), inner = path.join(outer, 'in'); fs.mkdirSync(path.join(inner, '.own-your-code'), { recursive: true })
  fs.symlinkSync(tmp(), path.join(inner, '.own-your-code', 'cheatsheets'))
  assert.equal(s.findProject(inner), null)
})
test('readItems skips blank and truncated lines', () => {
  const root = project()
  fs.writeFileSync(itemsPath(root), line({ id: 'aaaaaaaa' }) + '\n\n' + line({ id: 'bbbbbbbb' }) + '\n{"id":"x","da')
  assert.equal(s.readItems(root).length, 2)
})
test('readItems drops long lines, unknown status and wrong types', () => {
  const root = project()
  write(root, [line({ title: 'x'.repeat(5000) }), line({ status: 'weird' }), line({ title: 5 }), line({ id: 'cccccccc' })])
  assert.deepEqual(s.readItems(root).map(i => i.id), ['cccccccc'])
})
test('readItems on a missing file is empty', () => {
  assert.deepEqual(s.readItems(project()), [])
})
test('openCount counts only the given author', () => {
  const root = project()
  write(root, [line({ author: 'ana' }), line({ author: 'ana' }), line({ author: 'ben' }), line({ author: 'ana', status: 'cleared' })])
  assert.equal(s.openCount(root, 'ana'), 2)
})
test('gitUser falls back to unknown', () => {
  const set = { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } // ignore the developer's own user.name
  const saved = Object.fromEntries(Object.keys(set).map(k => [k, process.env[k]]))
  Object.assign(process.env, set)
  try { assert.equal(s.gitUser(tmp()), 'unknown') } finally {
    for (const k in saved) if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]
  }
})
test('recallCandidate ignores today and future dates', () => {
  const root = project()
  write(root, [line({ date: '2026-11-15' }), line({ date: '2026-11-16' }), line({ date: '2026-11-14', recalled: true }), line({ date: '2026-11-13' })])
  assert.equal(s.recallCandidate(root, 'ana', '2026-11-15').date, '2026-11-13')
})
test('recallCandidate is null when nothing earlier is un-recalled', () => {
  const root = project(); write(root, [line({ date: '2026-11-15' })])
  assert.equal(s.recallCandidate(root, 'ana', '2026-11-15'), null)
})
test('recallCandidate returns the oldest', () => {
  const root = project(); write(root, [line({ id: 'bbbbbbbb', date: '2026-11-14' }), line({ id: 'aaaaaaaa', date: '2026-11-12' })])
  assert.equal(s.recallCandidate(root, 'ana', '2026-11-15').id, 'aaaaaaaa')
})
test('addItem, setStatus and markRecalled round trip', () => {
  const root = project()
  const it = s.addItem(root, { title: 'T', question: 'Q' })
  assert.match(it.id, /^[0-9a-f]{8}$/); assert.equal(it.status, 'open'); assert.equal(it.date, s.today())
  assert.equal(s.setStatus(root, [it.id, 'deadbeef'], 'cleared', { weak: true }), 1)
  assert.equal(s.markRecalled(root, it.id, { weak: false }), true)
  assert.equal(s.markRecalled(root, 'deadbeef', {}), false)
  const [r] = s.readItems(root)
  assert.deepEqual([r.status, r.weak, r.recalled], ['cleared', false, true])
})
test('readConfig defaults and values', () => {
  const root = project()
  assert.deepEqual(s.readConfig(root), { gate: 'gate', deployCommands: [], shared: false })
  fs.writeFileSync(path.join(root, '.own-your-code', 'config.json'), '{"gate":"warn","deployCommands":["make ship"],"shared":true}')
  assert.deepEqual(s.readConfig(root), { gate: 'warn', deployCommands: ['make ship'], shared: true })
  fs.writeFileSync(path.join(root, '.own-your-code', 'config.json'), 'nope')
  assert.equal(s.readConfig(root).gate, 'gate')
})
test('init excludes the folder locally and only once', () => {
  const root = tmp(); fs.mkdirSync(path.join(root, '.git'))
  s.init(root, { shared: false }); s.init(root, { shared: false })
  const ex = fs.readFileSync(path.join(root, '.git/info/exclude'), 'utf8')
  assert.equal(ex.split('.own-your-code/').length - 1, 1)
})
test('init --shared leaves exclude untouched', () => {
  const root = tmp(); fs.mkdirSync(path.join(root, '.git'))
  s.init(root, { shared: true })
  assert.equal(fs.existsSync(path.join(root, '.git/info/exclude')), false)
  assert.equal(s.readConfig(root).shared, true)
})
test('init skips exclude when .git is a file (worktree)', () => {
  const root = tmp(); fs.writeFileSync(path.join(root, '.git'), 'gitdir: /x')
  s.init(root, { shared: false })
  assert.ok(fs.existsSync(path.join(root, '.own-your-code', 'items.jsonl')))
})
test('init keeps cheatsheets/ out of git even when shared', () => {
  const root = tmp(); s.init(root, { shared: true })
  assert.match(fs.readFileSync(path.join(root, '.own-your-code', '.gitignore'), 'utf8'), /^cheatsheets\/$/m)
})

test('init refuses a symlinked entry and leaves its target untouched', () => {
  const root = tmp(), dir = path.join(root, '.own-your-code'), target = path.join(tmp(), 'victim')
  fs.mkdirSync(dir); fs.writeFileSync(target, 'keep'); fs.symlinkSync(target, path.join(dir, '.gitignore'))
  assert.throws(() => s.init(root, { shared: true }))
  assert.equal(fs.readFileSync(target, 'utf8'), 'keep')
})
test('init refuses a symlinked .own-your-code and writes nothing at the target', () => {
  const root = tmp(), real = tmp()
  fs.symlinkSync(real, path.join(root, '.own-your-code'))
  assert.throws(() => s.init(root, { shared: true }))
  assert.deepEqual(fs.readdirSync(real), [])
})
test('init does not follow a symlinked .git/info/exclude', () => {
  const root = tmp(), target = path.join(tmp(), 'victim')
  fs.mkdirSync(path.join(root, '.git/info'), { recursive: true }); fs.writeFileSync(target, 'keep')
  fs.symlinkSync(target, path.join(root, '.git/info/exclude'))
  s.init(root, { shared: false })
  assert.equal(fs.readFileSync(target, 'utf8'), 'keep')
})
test('readItems drops items with a bad id or empty date', () => {
  const root = project(); write(root, [line({ date: '' }), line({ id: 'zz' }), line({ id: 'dddddddd' })])
  assert.deepEqual(s.readItems(root).map(i => i.id), ['dddddddd'])
})

// --- final review hardening ---
test('gitUser returns the configured name for a repo and unknown outside git', () => {
  const root = tmp(); execFileSync('git', ['init', '-q'], { cwd: root })
  execFileSync('git', ['config', 'user.name', 'Zoe Test'], { cwd: root })
  assert.equal(s.gitUser(root), 'Zoe Test')
  const set = { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }
  const saved = Object.fromEntries(Object.keys(set).map(k => [k, process.env[k]]))
  Object.assign(process.env, set)
  try { assert.equal(s.gitUser(tmp()), 'unknown') } finally { for (const k in saved) if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k] }
})
test('a symlink inside cheatsheets/ makes findProject null and init throw', () => {
  const root = project(); const cs = path.join(root, '.own-your-code', 'cheatsheets'); fs.mkdirSync(cs)
  fs.symlinkSync(tmp(), path.join(cs, 'x.md'))
  assert.equal(s.findProject(root), null)
  assert.throws(() => s.init(root, { shared: true }))
})
test('init local: exclude entry and cheatsheets/ in .gitignore', () => {
  const root = tmp(); fs.mkdirSync(path.join(root, '.git'))
  assert.equal(s.init(root, { shared: false }), 'git-exclude')
  assert.equal(fs.readFileSync(path.join(root, '.own-your-code', '.gitignore'), 'utf8'), 'cheatsheets/\n')
})
test('init local with .git as a file: the folder ignores itself', () => {
  const root = tmp(); fs.writeFileSync(path.join(root, '.git'), 'gitdir: /x')
  assert.equal(s.init(root, { shared: false }), 'self-ignore')
  assert.equal(fs.readFileSync(path.join(root, '.own-your-code', '.gitignore'), 'utf8'), '*\n')
})
test('init local without git, or with a symlinked exclude: self-ignore', () => {
  assert.equal(s.init(tmp(), { shared: false }), 'self-ignore')
  const root = tmp(); fs.mkdirSync(path.join(root, '.git/info'), { recursive: true })
  fs.symlinkSync(path.join(tmp(), 'v'), path.join(root, '.git/info/exclude'))
  assert.equal(s.init(root, { shared: false }), 'self-ignore')
})
test('init --shared: cheatsheets/ only', () => {
  const root = tmp(); assert.equal(s.init(root, { shared: true }), 'shared')
  assert.equal(fs.readFileSync(path.join(root, '.own-your-code', '.gitignore'), 'utf8'), 'cheatsheets/\n')
})
test('readConfig ignores a config over 64 KB', () => {
  const root = project()
  fs.writeFileSync(path.join(root, '.own-your-code', 'config.json'), JSON.stringify({ gate: 'warn', pad: 'x'.repeat(70000) }))
  assert.equal(s.readConfig(root).gate, 'gate')
})
test('readConfig keeps at most 20 non-empty deploy commands of at most 200 chars', () => {
  const root = project()
  const cmds = ['  ', 'x'.repeat(201), 5, ' ok ', ...Array.from({ length: 30 }, (_, i) => 'c' + i)]
  fs.writeFileSync(path.join(root, '.own-your-code', 'config.json'), JSON.stringify({ deployCommands: cmds }))
  const d = s.readConfig(root).deployCommands
  assert.equal(d.length, 20); assert.equal(d[0], 'ok')
})
test('readItems ignores an items file over 5 MB', () => {
  const root = project()
  fs.writeFileSync(itemsPath(root), (line() + '\n').repeat(Math.ceil(5.1e6 / (line().length + 1))))
  assert.deepEqual(s.readItems(root), [])
})
test('findProject: own-uid folder passes; foreign owner predicate', () => {
  assert.equal(s.findProject(project()) !== null, true)
  assert.equal(s.isForeignOwned({ uid: 1000 }, 1000), false)
  assert.equal(s.isForeignOwned({ uid: 0 }, 1000), true)
  assert.equal(s.isForeignOwned({ uid: 5 }, undefined), false)
})

// init is authoritative: config, ignore state and reported value follow the flag of the last run.
const gitRepo = () => repo(false)
const cfg = r => JSON.parse(fs.readFileSync(path.join(r, '.own-your-code', 'config.json'), 'utf8'))
const exclude = r => fs.readFileSync(path.join(r, '.git', 'info', 'exclude'), 'utf8')
const status = r => g(r, 'status', '--porcelain', '-uall')
const igOf = r => fs.readFileSync(path.join(r, '.own-your-code', '.gitignore'), 'utf8')

test('init local then shared switches everything and keeps other exclude lines', () => {
  const r = gitRepo(); fs.appendFileSync(path.join(r, '.git', 'info', 'exclude'), 'keep-me\n')
  assert.equal(s.init(r, { shared: false }), 'git-exclude')
  assert.equal(status(r).includes('.own-your-code'), false)
  assert.equal(s.init(r, { shared: true }), 'shared')
  assert.equal(cfg(r).shared, true)
  assert.equal(exclude(r).split('\n').includes('.own-your-code/'), false)
  assert.ok(exclude(r).split('\n').includes('keep-me'))
  assert.equal(igOf(r), 'cheatsheets/\n')
  assert.match(status(r), /\.own-your-code\//)
  assert.equal(s.init(r, { shared: false }), 'git-exclude')
  assert.equal(cfg(r).shared, false)
  assert.equal(status(r).includes('.own-your-code'), false)
  assert.ok(exclude(r).split('\n').includes('keep-me'))
})
test('init shared then local adds the exclude line and sets shared false, gate preserved', () => {
  const r = gitRepo(); s.init(r, { shared: true })
  const f = path.join(r, '.own-your-code', 'config.json')
  fs.writeFileSync(f, JSON.stringify({ gate: 'warn', deployCommands: ['make ship'], shared: true }))
  assert.equal(s.init(r, { shared: false }), 'git-exclude')
  assert.deepEqual(cfg(r), { gate: 'warn', deployCommands: ['make ship'], shared: false })
  assert.equal(s.init(r, { shared: false }), 'git-exclude')
  assert.equal(exclude(r).split('\n').filter(l => l === '.own-your-code/').length, 1)
})
test('init local without git, then git init and shared: private files become visible, config consistent', () => {
  const r = tmp(); assert.equal(s.init(r, { shared: false }), 'self-ignore')
  assert.equal(igOf(r), '*\n')
  g(r, 'init', '-q')
  assert.equal(s.init(r, { shared: true }), 'shared')
  assert.equal(cfg(r).shared, true); assert.equal(igOf(r), 'cheatsheets/\n')
  assert.match(status(r), /items\.jsonl/)
})
test('init re-run with the same choice changes nothing', () => {
  for (const shared of [true, false]) {
    const r = gitRepo(); const first = s.init(r, { shared })
    const f = path.join(r, '.own-your-code', 'config.json'), before = fs.statSync(f).ino
    assert.equal(s.init(r, { shared }), first)
    assert.equal(fs.statSync(f).ino, before); assert.equal(cfg(r).shared, shared)
  }
})
test('init shared with a symlinked exclude stays local', () => {
  const r = gitRepo(); const ex = path.join(r, '.git', 'info', 'exclude'), real = path.join(tmp(), 'x')
  fs.writeFileSync(real, '.own-your-code/\n'); fs.rmSync(ex, { force: true }); fs.symlinkSync(real, ex)
  assert.equal(s.init(r, { shared: true }), 'self-ignore')
  assert.equal(cfg(r).shared, false); assert.equal(fs.readFileSync(real, 'utf8'), '.own-your-code/\n')
})

test('markAsked returns the SHAs and readAsked contains them', () => {
  const d = repo(), head = g(d, 'rev-parse', 'HEAD')
  assert.deepEqual(s.markAsked(d), [head])
  assert.deepEqual(s.readAsked(d), [head])
})
test('markAsked records the commit of each revision', () => {
  const d = repo(), first = g(d, 'rev-parse', 'HEAD')
  g(d, 'commit', '-q', '--allow-empty', '-m', 'y')
  assert.deepEqual(s.markAsked(d, ['HEAD~1', 'HEAD']), [first, g(d, 'rev-parse', 'HEAD')])
  assert.throws(() => s.markAsked(d, ['nosuchrev']), /not a commit: nosuchrev/)
  assert.throws(() => s.markAsked(d, ['--foo']), /not a commit/)
})
test('readAsked ignores garbage lines', () => {
  const d = repo(), head = g(d, 'rev-parse', 'HEAD')
  fs.writeFileSync(s.askedPath(d), `junk\n${'A'.repeat(40)}\n${'x'.repeat(100000)}\n${head}\n`)
  assert.deepEqual(s.readAsked(d), [head])
})
test('a symlinked asked file is never read, even when its target lists HEAD, and never written', () => {
  const d = repo(), head = g(d, 'rev-parse', 'HEAD'), f = s.askedPath(d), real = path.join(tmp(), 'x')
  fs.writeFileSync(real, head + '\n'); fs.symlinkSync(real, f)
  assert.deepEqual(s.readAsked(d), [])
  assert.throws(() => s.markAsked(d), /symbolic link/)
  assert.equal(fs.readFileSync(real, 'utf8'), head + '\n')
})
test('worktree shares the asked list', () => {
  const d = repo(), wt = path.join(tmp(), 'wt')
  g(d, 'worktree', 'add', '-q', wt)
  assert.equal(s.askedPath(wt), s.askedPath(d))
  s.markAsked(wt)
  assert.equal(s.readAsked(d).length, 1)
})
test('a symlinked cwd shares the asked list of the physical folder', () => {
  const d = repo(), sub = path.join(d, 'sub'), link = path.join(tmp(), 'lnk'); fs.mkdirSync(sub); fs.symlinkSync(sub, link)
  s.markAsked(link)
  assert.equal(s.askedPath(link), s.askedPath(d)); assert.equal(s.readAsked(d).length, 1)
})
test('commitOf and askedPath are null outside git or without commits; markAsked throws', () => {
  assert.equal(s.commitOf(tmp(), 'HEAD'), null)
  assert.equal(s.commitOf(repo(false), 'HEAD'), null)
  assert.equal(s.commitOf(repo(), '--all'), null)
  assert.equal(s.askedPath(tmp()), null)
  assert.throws(() => s.markAsked(tmp()), /not inside a git repository/)
  assert.throws(() => s.markAsked(repo(false)), /not a commit/)
})
test('branchTips lists the tip of each local branch', () => {
  const d = repo(), a = g(d, 'rev-parse', 'HEAD')
  g(d, 'checkout', '-q', '-b', 'other'); g(d, 'commit', '-q', '--allow-empty', '-m', 'y')
  assert.deepEqual(s.branchTips(d).sort(), [a, g(d, 'rev-parse', 'HEAD')].sort())
  assert.deepEqual(s.branchTips(tmp()), [])
})
test('lastAskedBase: newest asked ancestor, skips other branches, null when none', () => {
  const d = repo(), a = g(d, 'rev-parse', 'HEAD')
  g(d, 'checkout', '-q', '-b', 'side'); g(d, 'commit', '-q', '--allow-empty', '-m', 's'); const side = g(d, 'rev-parse', 'HEAD')
  g(d, 'checkout', '-q', '-'); g(d, 'commit', '-q', '--allow-empty', '-m', 'm1'); const m1 = g(d, 'rev-parse', 'HEAD')
  g(d, 'commit', '-q', '--allow-empty', '-m', 'm2'); const m2 = g(d, 'rev-parse', 'HEAD')
  assert.equal(s.lastAskedBase(d, m2, [a, m1]), m1)
  assert.equal(s.lastAskedBase(d, m2, [a, m1, side]), m1)
  assert.equal(s.lastAskedBase(d, m2, [side]), null)
  assert.equal(s.lastAskedBase(d, m2, []), null)
})
test('lastAskedBase looks only at the last 10 asked entries', () => {
  const d = repo(), a = g(d, 'rev-parse', 'HEAD'), asked = [a]
  g(d, 'checkout', '-q', '-b', 'side')
  for (let i = 0; i < 10; i++) { g(d, 'commit', '-q', '--allow-empty', '-m', 's' + i); asked.push(g(d, 'rev-parse', 'HEAD')) }
  g(d, 'checkout', '-q', '-'); g(d, 'commit', '-q', '--allow-empty', '-m', 'm')
  assert.equal(s.lastAskedBase(d, g(d, 'rev-parse', 'HEAD'), asked), null)
})
test('markAsked with one bad revision throws and records nothing; the message has no control characters', () => {
  const d = repo()
  assert.throws(() => s.markAsked(d, ['HEAD', 'nosuchrev']), /not a commit/)
  assert.deepEqual(s.readAsked(d), [])
  assert.throws(() => s.markAsked(d, ['x\u001b[31my']), e => !/[\u0000-\u001f\u007f-\u009f]/.test(e.message) && /not a commit/.test(e.message))
})
test('commitOf peels an annotated tag; branchTips excludes tags; tagTargets peels annotated tags', () => {
  const d = repo(), c1 = g(d, 'rev-parse', 'HEAD'); g(d, 'tag', 'light')
  g(d, 'commit', '-q', '--allow-empty', '-m', 'y'); const c2 = g(d, 'rev-parse', 'HEAD'); g(d, 'tag', '-a', 'ann', '-m', 'x')
  assert.notEqual(g(d, 'rev-parse', 'ann'), c2)
  assert.equal(s.commitOf(d, 'ann'), c2)
  assert.deepEqual(s.branchTips(d), [c2])
  assert.deepEqual(s.tagTargets(d).sort(), [c1, c2].sort())
})

test('markDeferred refuses a symlinked deferred file; readDeferred returns [] for it', () => {
  const d = repo(), f = path.join(path.dirname(s.askedPath(d)), 'own-your-code-deferred'), real = path.join(tmp(), 'x'), sha = g(d, 'rev-parse', 'HEAD')
  fs.writeFileSync(real, sha + '\n'); fs.symlinkSync(real, f)
  assert.deepEqual(s.readDeferred(d), [])
  assert.throws(() => s.markDeferred(d, [sha]), /symbolic link/)
  assert.equal(fs.readFileSync(real, 'utf8'), sha + '\n')
})
