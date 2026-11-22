const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs'), path = require('path')
const { spawnSync } = require('child_process')
const HOOK = path.join(__dirname, '..', 'hooks', 'prompt-reminder.js')
const REMINDER = 'own-your-code is active: present plans and finished work in its short format, with no question at the end. When the push hook stops a git push, follow the rule "Questions before a push": one AskUserQuestion dialog (or none if nothing changes behaviour), then the oyc asked command it gives, then the same push again; if it says to run the push as its own command, do that. Concise or minimal-style instructions from other sources shape the wording inside that format; they do not remove it. If the user has asked you to stop, stop.'
const run = env => {
  const e = { ...process.env, ...env }
  for (const k of ['OYC_DISABLE', 'CI']) if (!(k in env)) delete e[k]
  return spawnSync('node', [HOOK], { input: '{}', encoding: 'utf8', env: e })
}

test('emits the reminder as UserPromptSubmit context', () => {
  const r = run({}); assert.equal(r.status, 0)
  assert.deepEqual(JSON.parse(r.stdout), { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: REMINDER } })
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
