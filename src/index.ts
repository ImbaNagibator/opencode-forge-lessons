import { Plugin } from "@opencode/plugin"
import {
  addLesson,
  draftFromPrompt,
  formatLessonList,
  formatLessonsForContext,
  looksLikeCorrection,
} from "./lessons.ts"
import { lessonsFile, readLessonsFile, writeLessonsFile } from "./state.ts"

interface LessonToolInput {
  action?: string
  title?: string
  body?: string
}

const TOOL_DESCRIPTION = [
  "Manage durable project lessons (Forge Lessons).",
  'Use action "add" immediately whenever the user corrects you, rejects your approach, or you discover a non-obvious project convention or pitfall.',
  "A lesson is saved as a draft for the user to approve; approved lessons are injected into future requests.",
  'Use action "list" to see approved lessons and pending drafts.',
].join(" ")

export default Plugin.define({
  id: "opencode-forge-lessons",
  async setup(ctx) {
    const file = lessonsFile(ctx.location.directory)

    const promptHook = await ctx.session.hook("prompt", async (event) => {
      const text = event.prompt.text ?? ""
      if (!looksLikeCorrection(text)) return
      try {
        const state = await readLessonsFile(file)
        const result = addLesson(state, draftFromPrompt(text, String(event.sessionID)))
        if (!result.duplicate) await writeLessonsFile(file, result.state)
      } catch (error) {
        console.error("[forge-lessons] failed to record correction draft:", error)
      }
    })

    const contextHook = await ctx.session.hook("context", async (event) => {
      try {
        const state = await readLessonsFile(file)
        const block = formatLessonsForContext(state.lessons)
        if (block) event.system.push({ type: "text", text: block })
      } catch (error) {
        console.error("[forge-lessons] failed to inject lessons:", error)
      }
    })

    const tools = await ctx.tool.transform((editor) => {
      editor.add({
        name: "forge_lesson",
        description: TOOL_DESCRIPTION,
        input: {
          type: "object",
          properties: {
            action: {
              type: "string",
              enum: ["add", "list"],
              description: '"add" records a draft lesson; "list" shows approved lessons and pending drafts.',
            },
            title: {
              type: "string",
              description: "Short lesson title (required for add). If omitted, derived from the body.",
            },
            body: {
              type: "string",
              description:
                'Actionable lesson text: what to do or avoid next time, and why (required for add). Example: "Always use pnpm, never npm: the lockfile is pnpm-lock.yaml."',
            },
          },
          required: ["action"],
          additionalProperties: false,
        },
        execute: async (raw, toolCtx) => {
          const input = (raw ?? {}) as LessonToolInput
          if (input.action === "list") {
            const state = await readLessonsFile(file)
            return { content: formatLessonList(state.lessons) }
          }
          if (input.action === "add") {
            if (!input.body?.trim()) return { content: "Cannot add lesson: body is required." }
            const state = await readLessonsFile(file)
            const result = addLesson(state, {
              title: input.title,
              body: input.body,
              source: "agent",
              status: "draft",
              sessionID: String(toolCtx.sessionID),
            })
            if (result.duplicate) {
              return {
                content: `Lesson already recorded as ${result.lesson.id} (${result.lesson.status}): ${result.lesson.title}`,
              }
            }
            await writeLessonsFile(file, result.state)
            return {
              content: `Draft lesson ${result.lesson.id} saved for user review: ${result.lesson.title}`,
            }
          }
          return { content: `Unknown action "${String(input.action)}". Use "add" or "list".` }
        },
      })
    })

    return async () => {
      await tools.dispose()
      await promptHook.dispose()
      await contextHook.dispose()
    }
  },
})
