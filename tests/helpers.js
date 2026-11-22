const fs = require('fs'), os = require('os'), path = require('path')
const { execFileSync } = require('child_process')
// All temp dirs live under one per-process parent, removed on exit so test runs leave nothing behind.
const parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'oyc-run-')))
process.on('exit', () => fs.rmSync(parent, { recursive: true, force: true }))
exports.tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(parent, 'oyc-')))
exports.project = () => {
  const root = exports.tmp()
  fs.mkdirSync(path.join(root, '.own-your-code'))
  return root
}
exports.itemsPath = root => path.join(root, '.own-your-code', 'items.jsonl')
exports.line = (o = {}) => JSON.stringify({ id: 'aaaaaaaa', date: '2026-11-13', author: 'ana', title: 't', question: 'q', status: 'open', weak: false, recalled: false, ...o })
exports.write = (root, lines) => fs.writeFileSync(exports.itemsPath(root), lines.join('\n') + '\n')
// Env without inherited GIT_* vars, so test repos never touch the parent repo.
exports.gitEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')))
exports.git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env: exports.gitEnv(), stdio: ['ignore', 'pipe', 'pipe'] }).trim()
// A git repo with local identity; one empty commit unless `commit` is false.
exports.repo = (commit = true) => {
  const d = exports.tmp()
  exports.git(d, 'init', '-q')
  exports.git(d, 'config', 'user.name', 'tester'); exports.git(d, 'config', 'user.email', 't@example.com'); exports.git(d, 'config', 'commit.gpgsign', 'false')
  if (commit) exports.git(d, 'commit', '-q', '--allow-empty', '-m', 'x')
  return d
}
