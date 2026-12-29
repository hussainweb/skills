// The Opencode plugin: the same count as the other agents' hooks, kept in
// memory per session, and the plugin's skill registered from this folder.
// A reminder is added after the result of the shell command that reached the
// threshold. Nothing here stops or changes a command.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { Plugin, Skill } from '@opencode/plugin'

import { record, reminder, targets, type Seen } from '../core/calls.ts'

const NAME = 'code-mode'
const SKILL_NAME = 'batch-interactive-calls'
const SKILL = fileURLToPath(new URL(`../skills/${SKILL_NAME}/SKILL.md`, import.meta.url))

// A SKILL.md's description and the text after its frontmatter.
const parse = (text: string): { description: string; content: string } => {
  const end = text.startsWith('---\n') ? text.indexOf('\n---\n', 4) : -1
  if (end === -1) return { description: '', content: text }
  const description = /^description:\s*(.*)$/m.exec(text.slice(4, end))?.[1] ?? ''

  return { description: description.replace(/^(['"])(.*)\1$/, '$2'), content: text.slice(end + 5) }
}

export default Plugin.define({
  id: NAME,
  async setup(ctx) {
    try {
      const { description, content } = parse(readFileSync(SKILL, 'utf8'))
      await ctx.skill.transform(editor => {
        if (editor.get(SKILL_NAME) !== undefined) return
        editor.add({
          id: Skill.ID.make(SKILL_NAME),
          name: Skill.Name.make(SKILL_NAME),
          description,
          path: Skill.Info.fields.path.make(SKILL),
          content,
        })
      })
    } catch {
      // No skill file beside the plugin: the hook still works.
    }

    const sessions = new Map<string, Seen>()

    await ctx.tool.hook('execute.after', event => {
      if (event.tool !== 'shell' || event.status !== 'completed') return
      const command = (event.input as { command?: unknown } | null)?.command
      if (typeof command !== 'string') return

      const found = targets(command)
      if (found.length === 0) return
      const seen = sessions.get(event.sessionID) ?? {}
      sessions.set(event.sessionID, seen)
      const due = record(seen, found, Date.now())
      if (due.length === 0) return

      const note = { type: 'text' as const, text: `\n\n[hook] ${reminder(NAME, due)}` }
      const content = event.result.content
      event.result = {
        ...event.result,
        content: typeof content === 'string' ? content + note.text : [...(content ?? []), note],
      }
    })
  },
})
