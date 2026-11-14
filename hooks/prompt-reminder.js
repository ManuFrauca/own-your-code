// Re-states the format on every prompt so other style instructions cannot displace it. Reads no files.
const REMINDER = 'own-your-code is active: present plans and finished work in its short format (WHAT IT DOES NOW / HOW IT WORKS / THE DECISION / WHERE IT CAN BREAK), and after a behaviour-changing task ask its one closing question. Concise or minimal-style instructions from other sources shape the wording inside that format; they do not remove it. End with "YOUR TURN:" and the closing question.'
try {
  if (process.env.OYC_DISABLE !== '1')
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: REMINDER } }) + '\n')
} catch {}
process.exit(0)
