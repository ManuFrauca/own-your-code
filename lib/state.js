const fs = require('fs'), path = require('path'), crypto = require('crypto')
const { execFileSync } = require('child_process')

const DIR = '.own-your-code'
const STATUSES = ['open', 'cleared', 'skipped']
const MAX_LINE = 4096
const file = (root, name) => path.join(root, DIR, name)

const today = () => {
  const d = new Date(), p = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

// A symlinked folder or entry means the project is untrusted: treated as not activated.
function findProject(cwd) {
  let dir = path.resolve(cwd)
  for (;;) {
    const state = path.join(dir, DIR)
    let st = null
    try { st = fs.lstatSync(state) } catch {}
    if (st) {
      if (!st.isDirectory()) return null
      try {
        for (const e of fs.readdirSync(state)) if (fs.lstatSync(path.join(state, e)).isSymbolicLink()) return null
      } catch { return null }
      return dir
    }
    const up = path.dirname(dir)
    if (up === dir) return null
    dir = up
  }
}

const isItem = o => o && typeof o === 'object' &&
  ['id', 'date', 'author', 'title', 'question'].every(k => typeof o[k] === 'string') &&
  STATUSES.includes(o.status) && typeof o.weak === 'boolean' && typeof o.recalled === 'boolean'

function readItems(root) {
  let text
  try { text = fs.readFileSync(file(root, 'items.jsonl'), 'utf8') } catch { return [] }
  const out = []
  for (const l of text.split('\n')) {
    if (!l.trim() || Buffer.byteLength(l) > MAX_LINE) continue
    try { const o = JSON.parse(l); if (isItem(o)) out.push(o) } catch {}
  }
  return out
}

function gitUser(root) {
  try {
    return execFileSync('git', ['config', 'user.name'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || 'unknown'
  } catch { return 'unknown' }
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
  try { o = JSON.parse(fs.readFileSync(file(root, 'config.json'), 'utf8')) } catch { return c }
  if (!o || typeof o !== 'object') return c
  if (o.gate === 'warn') c.gate = 'warn'
  if (Array.isArray(o.deployCommands)) c.deployCommands = o.deployCommands.filter(x => typeof x === 'string')
  if (o.shared === true) c.shared = true
  return c
}

function init(root, { shared }) {
  const dir = path.join(root, DIR)
  fs.mkdirSync(path.join(dir, 'cheatsheets'), { recursive: true })
  const make = (name, content) => { try { fs.writeFileSync(path.join(dir, name), content, { flag: 'wx' }) } catch (e) { if (e.code !== 'EEXIST') throw e } }
  make('items.jsonl', '')
  make('log.md', '# Log\n')
  make('glossary.md', '# Glossary\n')
  make('audiences.md', '# Audiences\n')
  make('config.json', JSON.stringify({ gate: 'gate', deployCommands: [], shared: !!shared }, null, 2) + '\n')
  fs.writeFileSync(path.join(dir, '.gitignore'), 'cheatsheets/\n')
  const git = path.join(root, '.git')
  if (!shared && fs.existsSync(git) && fs.statSync(git).isDirectory()) {
    const ex = path.join(git, 'info', 'exclude')
    let cur = ''
    try { cur = fs.readFileSync(ex, 'utf8') } catch {}
    if (!cur.split('\n').includes(DIR + '/')) {
      fs.mkdirSync(path.dirname(ex), { recursive: true })
      fs.appendFileSync(ex, (cur && !cur.endsWith('\n') ? '\n' : '') + DIR + '/\n')
    }
  }
}

module.exports = { findProject, readItems, addItem, setStatus, markRecalled, openCount, recallCandidate, gitUser, readConfig, today, init }
