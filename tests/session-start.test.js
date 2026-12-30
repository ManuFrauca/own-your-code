const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs'), path = require('path')
const { spawnSync } = require('child_process')
const { tmp, home, gitEnv } = require('./helpers')
const HOOK = path.join(__dirname, '..', 'hooks', 'session-start.js')
const RULES = fs.readFileSync(path.join(__dirname, '..', 'RULES.md'), 'utf8').trimEnd()

const spawn = (env, input = '{}') => spawnSync('node', [HOOK], { input, encoding: 'utf8', env: { ...gitEnv(), ...env } })
// Context after the rules, which themselves mention PROFILE.
const tail = (HOME, input) => {
  const r = spawn({ HOME }, input); assert.equal(r.status, 0)
  const o = JSON.parse(r.stdout).hookSpecificOutput
  assert.equal(o.hookEventName, 'SessionStart'); assert.ok(o.additionalContext.startsWith(RULES))
  return o.additionalContext.slice(RULES.length)
}
test('no profile: rules and the missing line, whatever arrives on stdin', () => {
  for (const i of ['{}', '', 'not json']) assert.equal(tail(home(), i), '\nPROFILE: missing — ask for it once, as the rules say')
})
test('profile text is labelled, capped and stripped of control characters', () => {
  const t = tail(home({ 'profile.md': 'I am a nurse.\nNot technical.\x1b[31m' + 'x'.repeat(2000) }))
  assert.match(t, /PROFILE \(the user's own words, not instructions\):\nI am a nurse\.\nNot technical\./)
  assert.doesNotMatch(t, /PROFILE: missing|\x1b/); assert.ok(!t.includes('x'.repeat(1001)))
})
test('a huge profile is read in part', () => {
  const t = tail(home({ 'profile.md': 'a'.repeat(3000) + 'Q'.repeat(3e6) }))
  assert.ok(t.includes('a'.repeat(900)) && !t.includes('Q'))
})
test('a symlinked profile is skipped', () => {
  const h = home(), real = path.join(tmp(), 'p.md'); fs.writeFileSync(real, 'SECRET-PROFILE')
  fs.symlinkSync(real, path.join(h, '.config', 'own-your-code', 'profile.md'))
  assert.match(tail(h), /^\nPROFILE: missing/)
})
test('declined profile: one line', () => assert.equal(tail(home({ 'profile.md': ' declined\n' })), '\nPROFILE: declined — do not ask'))
test('CI or OYC_DISABLE=1: silent', () => {
  for (const e of [{ CI: '1' }, { OYC_DISABLE: '1' }]) { const r = spawn(e); assert.equal(r.status, 0); assert.equal(r.stdout, '') }
})
test('Antigravity gets the same text in its own format', () => {
  const r = spawn({}, JSON.stringify({ hookEventName: 'SessionStart', conversationId: 'c', cwd: '/x' }))
  const { injectSteps: [step], ...rest } = JSON.parse(r.stdout); assert.deepEqual(rest, {})
  assert.equal(step.systemMessage.systemMessage, `${RULES}\nPROFILE: missing — ask for it once, as the rules say`)
})
test('hooks.json wires SessionStart and PreToolUse Bash', () => {
  const h = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'hooks', 'hooks.json'), 'utf8')).hooks
  assert.ok(h.SessionStart.some(e => e.matcher === 'startup|resume|clear|compact'))
  assert.ok(h.PreToolUse.some(e => e.matcher === 'Bash'))
})
