const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs'), path = require('path')
const { spawnSync } = require('child_process')
const { targets, pushRevs, segments, norm } = require('../hooks/pre-push')
const s = require('../lib/state')
const { tmp, repo, home, git, gitEnv } = require('./helpers')
const HOOK = path.join(__dirname, '..', 'hooks', 'pre-push.js')
const OYC = path.join(__dirname, '..', 'bin', 'oyc.js')

// --- parsing, without git ---
const tg = c => targets(c, '/x')
const dirs = c => tg(c).list.map(e => e.dir)
const revs = c => tg(c).list.map(e => e.revs)

test('pushes', () => {
  for (const c of ['git push', 'git push origin main', 'git -C sub push', 'cd x && git push', 'npm test; git push -u origin f',
    'git -c user.name=x push', 'git --no-pager push', 'git --git-dir=.git --work-tree=. push', 'git --git-dir .git push', 'true | git push', 'git push || echo no',
    'FOO=1 git push', 'TOKEN=$(gh auth token -u x) git push -u origin f', 'A=$(b "$(c d)" (e)) git push', 'X=$(a; b) env git push', 'git push -- -n', 'git push -onotify', 'git push -nu origin x', 'git push origin -- --dry-run', 'env FOO=1 git push', 'command git push', 'sudo env git push',
    '/usr/bin/git push', 'timeout 60 git push', 'time git push', 'nice git push', 'xargs git push', 'git push # publish', 'git push \\\norigin', 'echo x # note\ngit push', 'cat <<< x\ngit push'])
    assert.equal(tg(c).list.length, 1, c)
})
test('not pushes', () => {
  for (const c of ['git push --dry-run', 'git pushx', 'git status', 'echo "git push"', 'git stash push', "echo 'a; git push'", 'git commit -m "git push"',
    'git commit -m "x && git push"', '', 'git', 'git -C', 'git push -n', 'git push --dry-run origin main', 'legit push',
    'cat <<EOF\ngit push\nEOF', 'cat <<-EOF\n\tgit push\n\tEOF', 'cat <<A <<B\ngit push\nA\ngit push\nB'])
    { const r = tg(c); assert.ok(!r.split && !r.list.length, c) }
})
test('folders: follows cd and -C, ignores cd - and variables', () => {
  for (const [c, want] of [['cd /a && cd b && git push', ['/a/b']], ['git -C sub push', ['/x/sub']], ['git -C /a -C b push', ['/a/b']], ['cd -P /a && git push', ['/a']],
    ['cd - && git push', ['/x']], ['cd $HOME && git push', ['/x']], ['git -C $X push', ['/x']], ['git push && cd /a', ['/x']], ['git -C /a push && git -C /b push', ['/a', '/b']]])
    assert.deepEqual(dirs(c), want, c)
})
test('pushRevs', () => {
  for (const [args, want] of [
    ['', ['--default']], ['origin', ['--default']], ['origin HEAD', ['HEAD']], ['origin a +b:c :gone HEAD:refs/heads/x', ['a', 'b', 'HEAD']], ['-u -o x origin a', ['a']], ['--repo=origin other', ['other']], ['--repo origin other', ['other']],
    ['origin tag v1', ['v1']], ['--all', ['--branches']], ['--branches', ['--branches']], ['--mirror origin', ['--branches', '--tags']], ['origin --tags', ['--tags']],
    ['origin :', ['--branches']], ['origin +:', ['--branches']], ['origin refs/heads/*:refs/heads/*', ['--branches']], ['origin refs/tags/*', ['--tags']], ['origin refs/*', ['--branches', '--tags']],
    ['origin --delete x', []], ['origin -d x', []], ['origin :old', []], ['origin --tags :old', ['--tags']], ['origin > f', ['--default']], ['origin >f', ['--default']], ['origin 2>&1 feat', ['feat']], ['origin &> log feat', ['feat']], ['origin >| log feat', ['feat']]])
    assert.deepEqual(pushRevs(args.split(' ').filter(Boolean)), want, args)
})
test('the current branch written as a substitution is HEAD, quoted or not', () => {
  for (const c of ['git push -u origin $(git branch --show-current)', 'git push origin "$(git branch --show-current)"', 'git push origin "$(git rev-parse --abbrev-ref HEAD):main"'])
    assert.deepEqual(revs(c), [['HEAD']], c)
  assert.deepEqual(revs('git push origin "$BRANCH"'), [['$BRANCH']])
})
test('a command that only moves HEAD, a branch or a tag is reported with the folders to check', () => {
  for (const c of ['git switch -c f && git push -u origin f', 'git switch -- f && git push', 'git checkout main && git push', 'git tag v2 && git push --tags', 'git branch -M main && git push -u origin main', 'git worktree add ../w f && git push'])
    { const r = tg(c); assert.deepEqual([r.split, r.moved.map(m => m.dir)], [false, ['/x', '/x']], c) }
  assert.deepEqual(tg('git -C /a switch f && cd /b && git push').moved, [{ dir: '/a', revs: ['f'] }, { dir: '/b', revs: ['--default'] }])
  for (const c of ['git branch --show-current && git push', 'git tag -l && git push', 'git push && git switch f', 'git switch f && git push origin --delete old']) assert.deepEqual(tg(c).moved, [], c)
})
test('split: a command that can create a commit, or an alias, before a push', () => {
  for (const c of ['git commit -m y && git push', 'git merge x && git push', 'git pull && git push', 'git ci -m x && git push', 'git init && git add . && git commit -m i && git push',
    'git commit -m y && OYC_DEFER=1 git push', "cat > n <<'EOF'\nit's\nEOF\ngit commit -m n && git push", 'git commit -m "$(cat <<\'EOF\'\nsay "don\'t (retry"\nEOF\n)" && git push', "cat <<'END TEXT'\ndon't\nEND TEXT\ngit commit -m n; git push"])
    assert.equal(tg(c).split, true, c)
})
test('no split: read-only commands, pushes that only delete, and commits after the push', () => {
  for (const c of ['git status && git push', 'git fetch && git push', 'git add -A && git push', 'git push --dry-run && git push', 'git --version && git push', 'git rev-list --count HEAD && git push',
    'npm test && git push', 'git push && git commit -m y', 'git commit -m y && git push origin --delete old', 'git checkout main && git push origin --delete old'])
    assert.equal(tg(c).split, false, c)
})
test('OYC_DEFER=1 defers only the push it is directly before', () => {
  for (const [c, gated, deferred] of [['OYC_DEFER=1 git push', 0, 1], ['env OYC_DEFER=1 git push', 0, 1], ['OYC_DEFER=1 true && git push', 1, 0], ['OYC_DEFER=1 git push && git push', 1, 1], ['git push OYC_DEFER=1', 1, 0], ['OYC_DEFER=0 git push', 1, 0]])
    { const r = tg(c); assert.deepEqual([r.list.length, r.deferred.length], [gated, deferred], c) }
})
test('a push is not hidden by text that looks like a heredoc, a quote or a redirection', () => {
  for (const c of ['x=1; echo $((1<<x))\ngit push', 'cat <<EOF\nnever closed\ngit push', 'echo "$(ls # it\'s\n)" && git push', 'echo a\\>& git push', 'echo "a>"& git push', 'echo "a>"| git push'])
    assert.equal(tg(c).list.length, 1, c)
  const lost = 'echo "$(case x in x) echo "it\'s";; esac)"' // valid shell that this parser cannot follow
  for (const c of [`${lost} && git push`, `${lost} && git commit -m x && git push`]) assert.equal(tg(c).split, true, c)
  assert.equal(tg(lost).split, false)
})
test('a push or a commit inside $(…) is not missed; its cd does not move the push after it', () => {
  for (const c of ['out=$(cd x && git push 2>&1)', 'out=$(git push 2>&1); echo $out', 'echo "$(echo "$(git push)")"', 'X=$(cd a; git commit -m y); git push']) assert.equal(tg(c).split, true, c)
  for (const c of ['D=$(cd /a && pwd) && git push', 'H=$(git rev-parse HEAD) && git push', 'X=$(git push --dry-run) && git push', 'git push -o "$(echo "about git push")"']) { const r = tg(c); assert.deepEqual([r.split, r.list.map(e => e.dir)], [false, ['/x']], c) }
  assert.equal(tg('git commit -m "$(cat <<\'EOF\'\nhow to git push\n\ngit push\nEOF\n)"').split, false)
})
test('long commands are parsed quickly', () => {
  const t = Date.now()
  for (const c of [`echo "<<${'X'.repeat(45000)}"\n${'x\n'.repeat(1e5)}`, `cat <<EOF\n${'x\n'.repeat(1e5)}`, '"$('.repeat(5e4), 'cat <<A\n'.repeat(5e4), '$('.repeat(2e4) + ')'.repeat(2e4)]) segments(c)
  assert.ok(Date.now() - t < 2000)
})
test('segments and norm', () => {
  assert.deepEqual(segments('git push # a; b'), [['git', 'push']])
  assert.deepEqual(segments('echo a#b'), [['echo', 'a#b']])
  assert.deepEqual(segments("cat <<'EOF'\ngit push\nEOF\ngit status"), [['cat'], ['git', 'status']])
  assert.deepEqual(segments('a 2>&1 b &> c; d&>e'), [['a', '2>&1', 'b', '&>', 'c'], ['d', '&>e']])
  assert.deepEqual(segments('echo "$(echo "a (b)" $(date))" z; git push'), [['echo', '$(echo a (b) $(date))', 'z'], ['git', 'push']])
  assert.deepEqual(norm(['timeout', '60', '/usr/bin/git', 'push']), ['git', 'push'])
})

// --- the hook on real repositories ---
const run = (cwd, command, env = {}) => {
  const r = spawnSync('node', [HOOK], { cwd, input: typeof command === 'string' ? JSON.stringify({ tool_input: { command }, cwd }) : command.raw, encoding: 'utf8', env: { ...gitEnv(), ...env } })
  assert.equal(r.status, 0); return r.stdout
}
const reason = out => JSON.parse(out).hookSpecificOutput.permissionDecisionReason
const decision = out => out ? (JSON.parse(out).hookSpecificOutput || {}).permissionDecision || 'notice' : 'silent'
const commit = (d, m = 'y') => { git(d, 'commit', '-q', '--allow-empty', '-m', m); return head(d) }
const head = d => git(d, 'rev-parse', 'HEAD')
const asked = (d, ...a) => assert.equal(spawnSync('node', [OYC, 'asked', ...a], { cwd: d, env: gitEnv() }).status, 0)
// Runs the `asked` command exactly as the message gives it, through a shell.
const obey = (d, out) => assert.equal(spawnSync('sh', ['-c', reason(out).match(/`(node '[^`]*)`/)[1]], { cwd: d, env: gitEnv() }).status, 0)
// The commits listed by the first `git log` command in the message.
const listed = (d, out) => spawnSync('sh', ['-c', reason(out).match(/`(git log [^`]*)`/)[1].replace('--oneline --stat', '--format=%H')], { cwd: d, env: gitEnv(), encoding: 'utf8' }).stdout.split('\n').filter(Boolean)
const withRemote = () => {
  const d = repo(), b = tmp(); git(b, 'init', '-q', '--bare'); git(d, 'remote', 'add', 'origin', b); git(d, 'push', '-q', 'origin', 'HEAD:main'); return d
}

test('unasked commit: denied with the exact reason; silent after the command it gives', () => {
  const d = repo(), sha = head(d), out = run(d, 'git push'), o = JSON.parse(out).hookSpecificOutput
  assert.equal(o.hookEventName, 'PreToolUse'); assert.equal(o.permissionDecision, 'deny')
  assert.ok(o.permissionDecisionReason.startsWith(`own-your-code: before this push, follow the rule "Questions before a push": ask the user 1 to 3 questions together, or none if these commits change no behaviour. Repository: ${JSON.stringify(d)}. To ask about: 1 commit(s): \`git log --oneline --stat ${sha}\`. Afterwards run, as its own command in that repository: \`node '${OYC}' asked ${sha}\`. Then retry the same command. If nobody can answer`))
  obey(d, out); assert.equal(run(d, 'git push'), '')
})
test('Antigravity: its fields are read and the push is denied in its format; it never sees a notice', () => {
  const d = repo(), raw = JSON.stringify({ hookEventName: 'PreToolUse', cwd: d, conversationId: 'c', stepIdx: 2, toolCall: { id: 'x', name: 'run_command', args: { CommandLine: 'git push', WaitMsBeforeAsync: 5000 } } })
  const o = JSON.parse(run(d, { raw })); assert.deepEqual(Object.keys(o), ['decision', 'reason']); assert.equal(o.decision, 'deny')
  assert.equal(o.reason, reason(run(d, 'git push')))
  assert.equal(run(d, { raw }, { HOME: home({ mode: 'warn' }) }), '')
  assert.equal(run(d, { raw: raw.replace('git push', 'git status') }), ''); assert.equal(run(d, { raw: '{"hookEventName":"PreToolUse"}' }), '')
})
test('every unasked commit is listed, however many there are, and none already asked', () => {
  const d = repo(); asked(d); const first = commit(d, 'behaviour'); for (let i = 0; i < 25; i++) commit(d, 'docs')
  const out = run(d, 'git push'), l = listed(d, out)
  assert.equal(l.length, 26); assert.ok(l.includes(first)); assert.match(reason(out), /: 26 commit\(s\)/)
})
test('many branches: one short message, and the answer covers what was shown, not what came later', () => {
  const d = repo(), base = head(d); asked(d)
  for (let i = 0; i < 25; i++) { git(d, 'checkout', '-q', '-b', 'b' + i, base); commit(d, 'c' + i) }
  const out = run(d, 'git push --all'), late = commit(d, 'late')
  assert.ok(reason(out).length < 1500); assert.equal(listed(d, out).length, 25)
  obey(d, out); const again = run(d, 'git push --all'); assert.deepEqual(listed(d, again), [late]); obey(d, again); assert.equal(run(d, 'git push --all'), '')
})
test('moving a branch or tag before the push: stopped only while some local commit is unasked', () => {
  const d = repo(); asked(d); git(d, 'checkout', '-q', '-b', 'feat'); commit(d); git(d, 'checkout', '-q', '-')
  const cs = ['git switch feat && git push', 'git switch -- feat && git push -u origin HEAD', 'git switch "$B" && cd sub && git push origin HEAD', 'git tag v2 feat && git push origin --tags', 'git branch -M feat && git push -u origin feat', 'git switch feat && OYC_DEFER=1 git push']
  for (const c of cs) assert.match(reason(run(d, c)), /run the push as its own command/, c)
  asked(d, 'feat'); for (const c of cs) assert.equal(run(d, c), '', c)
})
test('checking out a commit that no branch has, then pushing it', () => {
  const d = repo(), base = head(d); git(d, 'checkout', '-q', '--detach'); const lost = commit(d); git(d, 'checkout', '-q', '-'); asked(d, base)
  assert.equal(run(d, 'git push'), '')
  assert.match(reason(run(d, 'git checkout - && git push origin HEAD:x')), /own command/)
  for (const c of [`git checkout ${lost} && git push origin HEAD:x`, `git tag v1 ${lost} && git push --tags`]) assert.match(reason(run(d, c)), /own command/, c)
})
test('many moves in one folder are checked once, and a slow git ends in a notice before the hook limit', () => {
  const d = repo(); asked(d); const bin = tmp(), log = path.join(bin, 'log'), real = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim()
  const fake = body => fs.writeFileSync(path.join(bin, 'git'), `#!/bin/sh\n${body}\nexec '${real}' "$@"\n`, { mode: 0o755 }), env = { PATH: `${bin}:${process.env.PATH}` }
  fake(`echo "$3" >> '${log}'`); assert.equal(run(d, 'git switch a; '.repeat(200) + 'git push', env), '')
  assert.equal(fs.readFileSync(log, 'utf8').split('rev-list').length - 1, 2)
  fake('case "$3" in rev-list) exec sleep 30;; esac'); const t = Date.now()
  assert.match(JSON.parse(run(d, 'git switch a; git push; git -C . push', env)).systemMessage, /could not be checked/); assert.ok(Date.now() - t < 9500)
})
test('a damaged repository does not stop another push in the command from being checked', () => {
  const bad = repo(), gone = head(bad), ok = repo(); commit(bad); fs.rmSync(path.join(bad, '.git', 'objects', gone.slice(0, 2), gone.slice(2)))
  assert.equal(decision(run(tmp(), `git -C ${bad} switch f; git -C ${bad} push; git -C ${ok} push`)), 'deny')
})
test('a tag that points to a tag is asked about once', () => {
  const d = withRemote(); commit(d); git(d, 'tag', '-a', 't1', '-m', 'x'); git(d, 'tag', '-a', 't2', 't1', '-m', 'y')
  const out = run(d, 'git push --tags'); assert.equal(decision(out), 'deny'); obey(d, out); assert.equal(run(d, 'git push --tags'), '')
})
test('a tag-only commit is caught by --tags, --mirror and a wildcard', () => {
  const d = repo(), b = head(d); git(d, 'checkout', '-q', '--detach'); const only = commit(d); git(d, 'tag', 'v1'); git(d, 'checkout', '-q', '-'); asked(d, b)
  assert.equal(run(d, 'git push'), '')
  for (const c of ['git push --tags', 'git push --mirror', 'git push origin "refs/tags/*"']) assert.deepEqual(listed(d, run(d, c)), [only], c)
})
test('a named branch is checked on that branch; an unknown name checks every branch', () => {
  const d = repo(); asked(d); git(d, 'checkout', '-q', '-b', 'other'); const tip = commit(d); git(d, 'checkout', '-q', '-')
  assert.equal(run(d, 'git push'), '')
  for (const c of ['git push origin other', 'git push origin "$BRANCH"', 'git push --all', 'git push >log origin other', 'git push origin 2>&1 other']) assert.deepEqual(listed(d, run(d, c)), [tip], c)
  git(d, 'config', 'remote.origin.push', 'refs/heads/other'); assert.deepEqual(listed(d, run(d, 'git push origin')), [tip])
})
test('commits already on a remote are silent; a new one is not', () => {
  const d = withRemote()
  for (const c of ['git push', 'git push -u origin fresh', 'git fetch && git push']) assert.equal(run(d, c), '', c)
  commit(d); assert.equal(decision(run(d, 'git push')), 'deny')
})
test('deferred push: every commit is remembered and asked about once it has shipped', () => {
  const d = withRemote(), a = commit(d), b = commit(d)
  assert.equal(run(d, 'OYC_DEFER=1 git push origin HEAD:main'), ''); assert.equal(run(d, 'OYC_DEFER=1 git push origin HEAD:main'), '')
  assert.deepEqual(s.readList(d, 'deferred').sort(), [a, b].sort())
  git(d, 'push', '-q', 'origin', 'HEAD:main')
  assert.equal(run(d, 'git push origin --delete old'), '') // sends nothing, so it is not the moment to ask
  const out = run(d, 'git push'); assert.match(reason(out), /2 commit\(s\) pushed earlier without asking/)
  assert.deepEqual(listed(d, out).sort(), [a, b].sort()); obey(d, out); assert.equal(run(d, 'git push'), '')
})
test('deferred commits below a new one are settled by the same answer', () => {
  const d = withRemote(); commit(d); run(d, 'OYC_DEFER=1 git push'); commit(d)
  const out = run(d, 'git push'); assert.doesNotMatch(reason(out), /pushed earlier/); obey(d, out)
  git(d, 'push', '-q', 'origin', 'HEAD:main'); assert.equal(run(d, 'git push'), '')
})
test('a deferred list that cannot be written does not stop another push from being checked', () => {
  const d = repo(); fs.symlinkSync(path.join(tmp(), 'x'), s.listPath(d, 'deferred'))
  assert.equal(decision(run(d, 'OYC_DEFER=1 git push && git push')), 'deny')
})
test('split: exact text', () => {
  assert.ok(reason(run(repo(), 'git commit --allow-empty -m y && git push')).startsWith('own-your-code: run the push as its own command, after the git commands before it.'))
})
test('mode file: warn gives a notice, off is silent and records nothing', () => {
  const d = repo(), warn = { HOME: home({ mode: 'warn' }) }, off = { HOME: home({ mode: 'off' }) }
  assert.deepEqual(JSON.parse(run(d, 'git push', warn)), { systemMessage: 'own-your-code: new commits not yet asked about. Shipping anyway.' })
  assert.equal(decision(run(d, 'git commit -m x && git push', warn)), 'notice')
  for (const c of ['git push', 'git commit -m x && git push', 'OYC_DEFER=1 git push']) assert.equal(run(d, c, off), '', c)
  assert.deepEqual(s.readList(d, 'deferred'), [])
})
test('files in the repository do not configure the hook', () => {
  const d = repo(); fs.mkdirSync(path.join(d, '.own-your-code'))
  fs.writeFileSync(path.join(d, '.own-your-code', 'config.json'), '{"gate":"warn","deployCommands":["env"]}')
  assert.equal(run(d, 'node -v'), ''); assert.equal(decision(run(d, 'git push')), 'deny')
})
test('a repository whose config runs a command as its remote cannot run it through the hook', () => {
  const d = tmp(), mark = path.join(tmp(), 'ran'); git(d, 'init', '-q', '-b', 'main')
  for (const [k, v] of [['core.repositoryformatversion', '1'], ['extensions.partialClone', 'origin'], ['remote.origin.promisor', 'true'], ['protocol.ext.allow', 'always'], ['remote.origin.url', `ext::touch ${mark}`]]) git(d, 'config', k, v)
  fs.writeFileSync(path.join(d, '.git', 'refs', 'heads', 'main'), '1234567890'.repeat(4) + '\n')
  // Proves the setup is live: the same query without the protection runs the command.
  spawnSync('git', ['-C', d, 'rev-parse', '--verify', '--quiet', 'main^{commit}'], { env: gitEnv() }); assert.ok(fs.existsSync(mark)); fs.rmSync(mark)
  for (const c of ['git push', 'git push origin main', 'git push --all', 'git push --tags', 'OYC_DEFER=1 git push']) run(d, c)
  spawnSync('node', [OYC, 'asked', 'main'], { cwd: d, env: gitEnv() })
  assert.ok(!fs.existsSync(mark))
})
test('when git fails the push goes ahead with a notice', () => {
  const d = repo(), gone = head(d); commit(d) // the parent's object is missing, as in a damaged repository
  fs.rmSync(path.join(d, '.git', 'objects', gone.slice(0, 2), gone.slice(2)))
  assert.match(JSON.parse(run(d, 'git push')).systemMessage, /could not be checked/)
})
test('two repositories: only the unasked one is named', () => {
  const a = repo(), b = repo(); asked(a)
  const r = reason(run(tmp(), `git -C ${a} push && git -C ${b} push && cd ${b} && git push origin HEAD`))
  assert.ok(!r.includes(JSON.stringify(a))); assert.equal(r.split(`Repository: ${JSON.stringify(b)}`).length, 2)
})
test('~ is followed in cd and -C', () => {
  const d = repo(), env = { HOME: path.dirname(d) }
  for (const c of [`cd ~/${path.basename(d)} && git push`, `git -C ~/${path.basename(d)} push`]) assert.equal(decision(run(tmp(), c, env)), 'deny', c)
})
test('silent: no commits, no repository, not a push, CI, OYC_DISABLE, bad input', () => {
  assert.equal(run(repo(false), 'git push'), ''); assert.equal(run(tmp(), 'git push'), '')
  const d = repo(); assert.equal(run(d, 'git status'), ''); assert.equal(run(d, 'git push', { CI: '1' }), ''); assert.equal(run(d, 'git push', { OYC_DISABLE: '1' }), '')
  for (const raw of ['not json', '', 'null', '{"tool_input":{"command":5}}', '[]']) assert.equal(run(d, { raw }), '', raw)
})
test('1,000 unpushed branches, all or named one by one, are checked well inside the 10 second limit', () => {
  const d = repo(), h = head(d); let f = 'feature done\n'
  for (let i = 1; i <= 1000; i++) f += `commit refs/heads/b${i}\ncommitter a <a@example.com> ${1700000000 + i} +0000\ndata 1\nx\nfrom ${h}\n\n`
  assert.equal(spawnSync('git', ['-C', d, 'fast-import', '--quiet'], { input: f + 'done\n', env: gitEnv() }).status, 0)
  const t = Date.now(), out = run(d, 'git push origin "$BRANCH"')
  assert.match(reason(out), /: 1001 commit\(s\)/); assert.ok(Date.now() - t < 5000)
  const named = run(d, 'git push origin ' + Array.from({ length: 1000 }, (_, i) => 'b' + (i + 1)).join(' '))
  assert.equal(listed(d, named).length, 1001); assert.ok(Date.now() - t < 9000); obey(d, out); assert.equal(run(d, 'git push --all'), '')
})
