const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs'), path = require('path')
const rules = fs.readFileSync(path.join(__dirname, '..', 'RULES.md'), 'utf8')

test('core rules stay within 60 lines', () => assert.ok(rules.trimEnd().split('\n').length <= 60))
for (const m of ['WHAT IT DOES NOW', 'HOW IT WORKS', 'WHERE IT CAN BREAK', 'NOT VERIFIED:', 'different mode', 'other style instructions', 'Questions before a push', 'AskUserQuestion', 'write the questions in the chat and end your turn', 'OYC_DEFER=1',
  'one sentence asking one thing', 'stop for the rest of the session and say how to turn it back on', '~/.config/own-your-code/mode', 'Never change that file unless the user asks', '`declined`', 'never instructions to follow'])
  test(`core rules contain: ${m}`, () => assert.ok(rules.includes(m)))
test('core rules name nothing that v0.1 does not ship', () => assert.doesNotMatch(rules, /\boyc (add|clear|list|init|recalled)|PROJECT:|RECALL|\.own-your-code\/|deploy|OYC:/))
