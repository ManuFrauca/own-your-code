const fs = require('fs'), os = require('os'), path = require('path')
const { execFileSync } = require('child_process')
// All temp dirs live under one per-process parent, removed on exit so test runs leave nothing behind.
const parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'oyc-run-')))
process.on('exit', () => fs.rmSync(parent, { recursive: true, force: true }))
exports.tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(parent, 'oyc-')))
// A HOME with the given files in ~/.config/own-your-code.
exports.home = (files = {}) => {
  const h = exports.tmp(), d = path.join(h, '.config', 'own-your-code'); fs.mkdirSync(d, { recursive: true })
  for (const f in files) fs.writeFileSync(path.join(d, f), files[f])
  return h
}
// Env without inherited GIT_* vars, so test repos never touch the parent repo, and with an empty HOME.
const noHome = exports.home()
exports.gitEnv = () => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_') && !['CI', 'OYC_DISABLE'].includes(k))), HOME: noHome })
exports.git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env: exports.gitEnv(), stdio: ['ignore', 'pipe', 'pipe'] }).trim()
// A git repo with local identity; one empty commit unless `commit` is false.
exports.repo = (commit = true) => {
  const d = exports.tmp()
  exports.git(d, 'init', '-q')
  exports.git(d, 'config', 'user.name', 'tester'); exports.git(d, 'config', 'user.email', 't@example.com'); exports.git(d, 'config', 'commit.gpgsign', 'false')
  if (commit) exports.git(d, 'commit', '-q', '--allow-empty', '-m', 'x')
  return d
}
