const fs = require('fs'), os = require('os'), path = require('path')
exports.tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'oyc-')))
exports.project = () => {
  const root = exports.tmp()
  fs.mkdirSync(path.join(root, '.own-your-code'))
  return root
}
exports.itemsPath = root => path.join(root, '.own-your-code', 'items.jsonl')
exports.line = (o = {}) => JSON.stringify({ id: 'aaaaaaaa', date: '2026-11-13', author: 'ana', title: 't', question: 'q', status: 'open', weak: false, recalled: false, ...o })
exports.write = (root, lines) => fs.writeFileSync(exports.itemsPath(root), lines.join('\n') + '\n')
