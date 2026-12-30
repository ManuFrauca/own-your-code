const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs'), path = require('path')
const root = path.join(__dirname, '..'), json = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'))

test('every manifest has the same name and version', () => {
  for (const f of ['.claude-plugin/plugin.json', '.antigravity-plugin/plugin.json']) assert.deepEqual([json(f).name, json(f).version], ['own-your-code', json('package.json').version], f)
})
test('both hook files run the same three scripts, and they exist', () => {
  const scripts = f => [...new Set(fs.readFileSync(path.join(root, f), 'utf8').match(/hooks\/[\w-]+\.js/g))].sort()
  assert.deepEqual(scripts('hooks.json'), scripts('hooks/hooks.json')); assert.equal(scripts('hooks.json').length, 3)
  for (const s of scripts('hooks.json')) assert.ok(fs.existsSync(path.join(root, s)), s)
})
test('skills have a name and a description that strict YAML parsers accept', () => {
  for (const d of fs.readdirSync(path.join(root, 'skills'))) {
    const [, name, description] = fs.readFileSync(path.join(root, 'skills', d, 'SKILL.md'), 'utf8').match(/^---\nname: (.*)\ndescription: (.*)\n---\n/)
    assert.equal(name, d); assert.doesNotMatch(description, /: | #/); assert.ok(description.length <= 1024)
  }
})
