import { join } from "node:path"
import { emptyLessons, type Lesson, type LessonsState } from "./lessons.ts"
import { readJson, resolveProjectRoot, writeJson } from "./store.ts"

export function lessonsFile(directory: string): string {
  return join(resolveProjectRoot(directory), ".opencode", "forge", "lessons.json")
}

function isLesson(value: unknown): value is Lesson {
  if (!value || typeof value !== "object") return false
  const lesson = value as Record<string, unknown>
  return (
    typeof lesson.id === "string" &&
    typeof lesson.title === "string" &&
    typeof lesson.body === "string" &&
    (lesson.status === "draft" || lesson.status === "approved") &&
    (lesson.source === "agent" || lesson.source === "auto" || lesson.source === "user") &&
    typeof lesson.createdAt === "number"
  )
}

export async function readLessonsFile(file: string): Promise<LessonsState> {
  const raw = await readJson<{ version?: unknown; lessons?: unknown } | undefined>(file, undefined)
  if (!raw || !Array.isArray(raw.lessons)) return emptyLessons()
  return { version: 1, lessons: raw.lessons.filter(isLesson) }
}

export async function writeLessonsFile(file: string, state: LessonsState): Promise<void> {
  await writeJson(file, state)
}
