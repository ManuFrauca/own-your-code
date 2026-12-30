const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs'), path = require('path')
const { spawnSync } = require('child_process')
const HOOK = path.join(__dirname, '..', 'hooks', 'prompt-reminder.js')
const REMINDER = fs.readFileSync(HOOK, 'utf8').match(/^const REMINDER = '(.*)'$/m)[1]
const run = (env, input = '{}') => {
  const e = { ...process.env, ...env }
  for (const k of ['OYC_DISABLE', 'CI']) if (!(k in env)) delete e[k]
  return spawnSync('node', [HOOK], { input, encoding: 'utf8', env: e })
}

test('emits the reminder as UserPromptSubmit context', () => {
  const r = run({}); assert.equal(r.status, 0)
  assert.deepEqual(JSON.parse(r.stdout), { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: REMINDER } })
})
test('Antigravity: once per message, in its own format', () => {
  const r = n => run({}, JSON.stringify({ hookEventName: 'PreInvocation', invocationNum: n })).stdout
  assert.deepEqual(JSON.parse(r(0)), { injectSteps: [{ systemMessage: { systemMessage: REMINDER } }] }); assert.equal(r(1), '')
})
test('OYC_DISABLE=1: silent', () => {
  const r = run({ OYC_DISABLE: '1' }); assert.equal(r.status, 0); assert.equal(r.stdout, '')
})
test('CI set: silent', () => {
  const r = run({ CI: '1' }); assert.equal(r.status, 0); assert.equal(r.stdout, '')
})
test('hooks.json wires UserPromptSubmit with a 5 second timeout', () => {
  const h = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'hooks', 'hooks.json'), 'utf8')).hooks.UserPromptSubmit[0].hooks[0]
  assert.match(h.command, /hooks\/prompt-reminder\.js/); assert.equal(h.timeout, 5)
})
