const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs'), path = require('path')
const file = path.join(__dirname, '..', 'rules', 'core.md')

test('core rules exist and stay within 60 lines', () => {
  assert.ok(fs.existsSync(file))
  assert.ok(fs.readFileSync(file, 'utf8').trimEnd().split('\n').length <= 60)
})
for (const m of ['WHAT IT DOES NOW', 'HOW IT WORKS', 'WHERE IT CAN BREAK', 'oyc add', 'oyc recalled', 'different mode', 'YOUR TURN:', 'NOT VERIFIED:'])
  test(`core rules contain ${m}`, () => assert.ok(fs.readFileSync(file, 'utf8').includes(m)))
test('core rules keep the closing-question template line and the precedence line', () => {
  const t = fs.readFileSync(file, 'utf8')
  assert.ok(t.includes('A question worth asking me'))
  assert.match(t, /other style instructions/i)
})
