// Re-states the format on every prompt so other style instructions cannot displace it. Reads no files.
const REMINDER = 'own-your-code is active: present plans and finished work in its short format, and after a finished behaviour-changing task (never after a plan) end with "YOUR TURN:" and its one closing question. Concise or minimal-style instructions from other sources shape the wording inside that format; they do not remove it. If the user has asked you to stop, stop.'
try {
  if (process.env.OYC_DISABLE !== '1' && !process.env.CI)
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: REMINDER } }) + '\n')
} catch {}
process.exit(0)
