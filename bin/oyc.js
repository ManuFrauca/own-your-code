#!/usr/bin/env node
const fs = require('fs'), path = require('path')
const s = require('../lib/state')

const MAX = 500
const fail = msg => { process.stderr.write(msg + '\n'); process.exit(1) }
const out = v => process.stdout.write(JSON.stringify(v) + '\n')

const [cmd, ...rest] = process.argv.slice(2)
const flags = {}, pos = []
for (let i = 0; i < rest.length; i++) {
  const a = rest[i]
  if (!a.startsWith('--')) pos.push(a)
  else if (['--title', '--question', '--status', '--reason'].includes(a)) flags[a.slice(2)] = rest[++i]
  else flags[a.slice(2)] = true
}
const text = (name, required) => {
  const v = flags[name]
  if (v === undefined || v === true || v === '') { if (required) fail(`--${name} is required`); return undefined }
  if (v.length > MAX) fail(`--${name} is over ${MAX} characters`)
  return v
}
const idArg = () => /^[0-9a-f]{8}$/.test(pos[0] || '') ? pos[0] : fail('invalid id')
// Items of other authors are never changed from here.
const mineOrFail = id => { const it = s.readItems(root).find(i => i.id === id); if (it && it.author !== me) fail('not your item') }

if (cmd === 'init') {
  const root = process.cwd()
  let excluded
  try { excluded = s.init(root, { shared: !!flags.shared }) } catch (e) {
    if (/symbolic link/.test(e.message)) fail('refusing to use .own-your-code: symbolic link found')
    throw e
  }
  out({ root, shared: !!flags.shared, excluded })
  process.exit(0)
}
if (cmd === 'asked') {
  let sha = null
  try { sha = s.markAsked(process.cwd()) } catch (e) { fail(e.message) }
  if (!sha) fail('not a git repository with commits')
  out({ asked: sha })
  process.exit(0)
}
if (!['add', 'clear', 'skip-open', 'recalled', 'status', 'list'].includes(cmd)) fail('usage: oyc init|asked|add|clear|skip-open|recalled|status|list')

const root = s.findProject(process.cwd())
if (!root) fail('not activated: run `oyc init` in the project root')
const me = s.gitUser(root)

if (cmd === 'add') {
  const status = flags.status === undefined ? 'open' : flags.status
  if (!['open', 'cleared'].includes(status)) fail('--status must be open or cleared')
  out(s.addItem(root, { title: text('title', true), question: text('question', true), status, weak: !!flags.weak }))
} else if (cmd === 'clear') {
  const id = idArg()
  mineOrFail(id)
  if (!s.setStatus(root, [id], 'cleared', { weak: !!flags.weak })) fail('no such item')
  out({ id, status: 'cleared', weak: !!flags.weak })
} else if (cmd === 'recalled') {
  const id = idArg()
  mineOrFail(id)
  if (!s.markRecalled(root, id, { weak: !!flags.weak })) fail('no such item')
  out({ id, recalled: true })
} else if (cmd === 'skip-open') {
  const reason = s.clean(text('reason', true), 500)
  if (!reason) fail('reason required')
  const ids = s.readItems(root).filter(i => i.author === me && i.status === 'open').map(i => i.id)
  s.setStatus(root, ids, 'skipped')
  fs.appendFileSync(path.join(root, '.own-your-code', 'log.md'), `\n- ${s.today()} ${s.clean(me, 100)}: skipped ${ids.length} open item(s). Reason: ${reason}\n`)
  out({ skipped: ids.length })
} else if (cmd === 'status') {
  out({
    open: s.openCount(root, me),
    weak: s.readItems(root).filter(i => i.author === me && i.weak).length,
    recall: s.recallCandidate(root, me, s.today()),
  })
} else {
  out(s.readItems(root).filter(i => (flags.all || i.author === me) && (!flags.open || i.status === 'open') && (!flags.weak || i.weak)))
}
