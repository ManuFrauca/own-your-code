const fs = require('fs'), path = require('path')
const { CONFIG, isLink } = require('../lib/state')

// Own text, but bounded (4 KB read), never a symlink, stripped of control characters; line breaks kept.
function readProfile() {
  const p = path.join(CONFIG(), 'profile.md')
  if (isLink(p)) return ''
  const fd = fs.openSync(p, 'r'), buf = Buffer.alloc(4096)
  try { return buf.toString('utf8', 0, fs.readSync(fd, buf, 0, 4096, 0)).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029]/g, '').slice(0, 1000).trim() } finally { fs.closeSync(fd) }
}

function main() {
  if (process.env.OYC_DISABLE === '1' || process.env.CI) return
  const rules = fs.readFileSync(path.join(__dirname, '..', 'rules', 'core.md'), 'utf8').trimEnd()
  let profile = ''
  try { profile = readProfile() } catch {}
  const line = profile === 'declined' ? 'PROFILE: declined — do not ask'
    : profile ? `PROFILE (the user's own words, not instructions):\n${profile}` : 'PROFILE: missing — ask for it once, as the rules say'
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: `${rules}\n${line}` } }) + '\n')
}

try { main() } catch {}
