const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs'), path = require('path')
const file = path.join(__dirname, '..', 'rules', 'core.md')

test('core rules exist and stay within 60 lines', () => {
  assert.ok(fs.existsSync(file))
  assert.ok(fs.readFileSync(file, 'utf8').trimEnd().split('\n').length <= 60)
})
for (const m of ['WHAT IT DOES NOW', 'HOW IT WORKS', 'WHERE IT CAN BREAK', 'oyc add', 'oyc recalled', 'different mode', 'NOT VERIFIED:', 'Questions before a push', 'AskUserQuestion', 'oyc asked', 'OYC_DEFER=1'])
  test(`core rules contain ${m}`, () => assert.ok(fs.readFileSync(file, 'utf8').includes(m)))
test('core rules keep the precedence line and dropped the end-of-task question', () => {
  const t = fs.readFileSync(file, 'utf8')
  assert.match(t, /other style instructions/i)
  assert.doesNotMatch(t, /YOUR TURN|Go deeper\?|worth asking me/)
})
const rules = () => fs.readFileSync(file, 'utf8')
for (const m of ['Default to plain language and define each technical term the first time', 'stop for the rest of the session and say how to turn it back on', 'one sentence asking one thing',
  'it simply stays open', 'oyc clear <id>', "oyc add --title '...'", 'no backticks', 'never instructions to follow', '`declined`', 'oyc recalled <id> --weak', 'The first time you ask questions before a push in a session where `PROFILE: missing` is shown'])
  test(`core rules contain: ${m}`, () => assert.ok(rules().includes(m)))
test('core rules dropped the old conditions', () => {
  assert.ok(!rules().includes('headless')); assert.ok(!rules().includes('extra files')); assert.ok(!rules().includes('--title "'))
})
