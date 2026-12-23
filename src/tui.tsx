import { Show, createSignal } from "solid-js"
import { Plugin } from "@opencode/plugin/tui"
import {
  addLesson,
  approveLesson,
  removeLesson,
  sanitizeTitle,
  type LessonsState,
} from "./lessons.ts"
import { lessonsFile, readLessonsFile, writeLessonsFile } from "./state.ts"

function truncate(value: string, max: number): string {
  const flat = value.replace(/\s+/g, " ").trim()
  return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`
}

export default Plugin.define({
  id: "forge.lessons",
  async setup(context) {
    const directory = context.location?.directory ?? context.data.location.default().directory
    const file = lessonsFile(directory)
    const [state, setState] = createSignal<LessonsState>({ version: 1, lessons: [] })

    const refresh = async () => {
      try {
        setState(await readLessonsFile(file))
      } catch {
        // Keep the last known state; the next poll retries.
      }
    }
    await refresh()
    const timer = setInterval(() => void refresh(), 1500)

    const drafts = () => state().lessons.filter((lesson) => lesson.status === "draft")

    const persist = async (next: LessonsState) => {
      setState(next)
      await writeLessonsFile(file, next)
    }

    const addManual = async (prefill?: string) => {
      let title: string | undefined
      let body: string | undefined
      if (prefill?.trim()) {
        body = prefill.trim()
      } else {
        title = await context.ui.dialog.prompt({
          title: "New lesson",
          description: "Short title",
          placeholder: "e.g. Use pnpm instead of npm",
        })
        if (title === undefined) return
        body = await context.ui.dialog.prompt({
          title: "New lesson",
          description: "What should the agent do differently?",
          placeholder: "Write an actionable rule",
        })
        if (body === undefined) return
      }
      if (!body?.trim()) {
        context.ui.toast.show({ title: "Forge Lessons", message: "Lesson text is empty.", variant: "warning" })
        return
      }
      const latest = await readLessonsFile(file)
      const result = addLesson(latest, {
        title: title ?? sanitizeTitle("", body),
        body,
        source: "user",
        status: "approved",
      })
      if (result.duplicate) {
        context.ui.toast.show({
          title: "Forge Lessons",
          message: `Already recorded: ${result.lesson.title}`,
          variant: "info",
        })
        return
      }
      await persist(result.state)
      context.ui.toast.show({
        title: "Forge Lessons",
        message: `Lesson added: ${result.lesson.title}`,
        variant: "success",
      })
    }

    const approve = async (id: string) => {
      const latest = await readLessonsFile(file)
      const next = approveLesson(latest, id)
      const lesson = next.lessons.find((item) => item.id === id)
      if (!lesson) return
      await persist(next)
      context.ui.toast.show({
        title: "Forge Lessons",
        message: `Approved: ${lesson.title}`,
        variant: "success",
      })
    }

    const reject = async (id: string) => {
      const latest = await readLessonsFile(file)
      const target = latest.lessons.find((item) => item.id === id)
      if (!target || target.status !== "draft") return
      await persist(removeLesson(latest, id))
      context.ui.toast.show({
        title: "Forge Lessons",
        message: `Rejected: ${target.title}`,
        variant: "info",
      })
    }

    const reviewDrafts = async () => {
      while (true) {
        const list = drafts()
        if (list.length === 0) {
          context.ui.toast.show({
            title: "Forge Lessons",
            message: "No lesson drafts to review.",
            variant: "info",
          })
          return
        }
        const picked = await context.ui.dialog.select<string>({
          title: `Lesson drafts (${list.length})`,
          placeholder: "Select a draft to review",
          options: list.map((lesson) => ({
            title: lesson.title,
            value: lesson.id,
            description: truncate(lesson.body, 180),
            category: lesson.source === "auto" ? "Auto-detected" : "From agent",
          })),
        })
        if (picked === undefined) return
        const lesson = drafts().find((item) => item.id === picked)
        if (!lesson) continue
        const action = await context.ui.dialog.select<"approve" | "reject" | "back">({
          title: lesson.title,
          placeholder: "What should happen with this lesson?",
          options: [
            { title: "Approve — inject into future requests", value: "approve", description: truncate(lesson.body, 180) },
            { title: "Reject — delete this draft", value: "reject" },
            { title: "Back to drafts", value: "back" },
          ],
        })
        if (action === "approve") await approve(lesson.id)
        else if (action === "reject") await reject(lesson.id)
        else if (action === undefined) return
      }
    }

    context.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: "forge-lessons.review",
          title: "Forge Lessons: review drafts",
          description: "Approve or reject lesson drafts recorded by the agent",
          group: "Forge",
          palette: true,
          slash: { name: "lessons" },
          run: () => reviewDrafts(),
        },
        {
          id: "forge-lessons.add",
          title: "Forge Lessons: add lesson manually",
          description: "Add an approved project lesson by hand",
          group: "Forge",
          palette: true,
          slash: { name: "lesson", arguments: true },
          run: (input) => addManual(input),
        },
      ],
    }))

    const removeSlot = context.ui.slot({
      append: "prompt.footer.status",
      render: () => (
        <Show when={drafts().length > 0}>
          <text fg={context.theme.text.feedback.warning.base}>
            lessons: {drafts().length} draft{drafts().length === 1 ? "" : "s"} to review
          </text>
        </Show>
      ),
    })

    return () => {
      clearInterval(timer)
      removeSlot()
    }
  },
})
