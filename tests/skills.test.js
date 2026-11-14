const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs'), path = require('path')
const root = path.join(__dirname, '..')
const read = p => fs.readFileSync(path.join(root, p), 'utf8')

const need = {
  activate: ['oyc init', '--shared', 'config.json', 'deployCommands'],
  pending: ['oyc list --open', 'oyc clear', '--weak', 'oyc skip-open', '--reason'],
  rehearse: ['audiences.md', 'log.md', 'cheatsheets', 'oyc list'],
}
for (const [name, cmds] of Object.entries(need)) {
  const md = read(`skills/${name}/SKILL.md`)
  const fm = (md.match(/^---\n([\s\S]*?)\n---/) || [])[1] || ''
  test(`${name}: frontmatter, size, commands`, () => {
    assert.ok(new RegExp(`^name: ${name}$`, 'm').test(fm))
    const d = (fm.match(/^description: (.+)$/m) || [])[1]
    assert.ok(d && d.length < 1024)
    assert.ok(!md.includes('allowed-tools'))
    assert.ok(!md.includes('CLAUDE_PLUGIN_ROOT'))
    assert.ok(md.trimEnd().split('\n').length <= 80)
    for (const c of cmds) assert.ok(md.includes(c), c)
  })
}
test('plugin.json', () => {
  const p = JSON.parse(read('.claude-plugin/plugin.json'))
  assert.equal(p.name, 'own-your-code')
  assert.equal(p.version, '0.1.0')
  assert.equal(p.hooks, './hooks/hooks.json')
})
test('marketplace.json', () => {
  const m = JSON.parse(read('.claude-plugin/marketplace.json'))
  assert.equal(m.plugins.length, 1)
  assert.equal(m.plugins[0].source, './')
})
