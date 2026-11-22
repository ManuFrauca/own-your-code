const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs'), path = require('path')
const BAD = /\b(https?|net|dgram)\b|\bfetch\s*\(|shell:\s*true|\bexec\(|execSync\(/
test('no network or shell use in lib/, bin/, hooks/', () => {
  for (const d of ['lib', 'bin', 'hooks']) {
    const dir = path.join(__dirname, '..', d)
    if (!fs.existsSync(dir)) continue
    for (const f of fs.readdirSync(dir)) assert.doesNotMatch(fs.readFileSync(path.join(dir, f), 'utf8'), BAD, `${d}/${f}`)
  }
})
