// Re-states the format and the push rule on every prompt so other style instructions cannot displace them.
const { readInput, addContext } = require('../lib/state')
const REMINDER = 'own-your-code is active: present plans and finished work in its short format, with no question at the end. When the push hook stops a git push, follow the rule "Questions before a push": ask the user (or ask nothing if nothing changes behaviour), then run the `asked` command it gives, then the same push again; if it says to run the push as its own command, do that. Concise or minimal-style instructions from other sources shape the wording inside that format; they do not remove it. If the user has asked you to stop, stop.'
try {
  if (process.env.OYC_DISABLE !== '1' && !process.env.CI) {
    const input = readInput()
    // Antigravity runs this before every call to the model; the count starts at 0 with each message from the user.
    if (!input.invocationNum) addContext(input, 'UserPromptSubmit', REMINDER)
  }
} catch {}
