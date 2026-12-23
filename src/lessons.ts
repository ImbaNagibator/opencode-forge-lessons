import { randomUUID } from "node:crypto"

export type LessonSource = "agent" | "auto" | "user"
export type LessonStatus = "draft" | "approved"

export interface Lesson {
  id: string
  title: string
  body: string
  status: LessonStatus
  source: LessonSource
  createdAt: number
  sessionID?: string
}

export interface LessonsState {
  version: 1
  lessons: Lesson[]
}

export const LESSON_LIMITS = {
  title: 120,
  body: 2000,
  injectLessons: 25,
  injectChars: 6000,
} as const

export function emptyLessons(): LessonsState {
  return { version: 1, lessons: [] }
}

export function normalizeText(value: string): string {
  return value.replace(/\s+/g, " ").trim()
}

function cap(value: string, max: number): string {
  if (value.length <= max) return value
  return `${value.slice(0, Math.max(0, max - 1)).trimEnd()}…`
}

export function sanitizeTitle(value: string, body = ""): string {
  const title = normalizeText(value)
  if (title) return cap(title, LESSON_LIMITS.title)
  const fallback = normalizeText(body)
  return cap(fallback || "Lesson", LESSON_LIMITS.title)
}

export function sanitizeBody(value: string): string {
  return cap(value.trim(), LESSON_LIMITS.body)
}

export function newLessonId(existing: Iterable<string> = []): string {
  const taken = new Set(existing)
  for (let attempt = 0; attempt < 10; attempt++) {
    const id = `l-${randomUUID().replaceAll("-", "").slice(0, 6)}`
    if (!taken.has(id)) return id
  }
  return `l-${randomUUID()}`
}

export interface AddLessonInput {
  title?: string
  body: string
  source?: LessonSource
  status?: LessonStatus
  sessionID?: string
  now?: number
  id?: string
}

export interface AddLessonResult {
  state: LessonsState
  lesson: Lesson
  duplicate: boolean
}

/** Add a lesson unless an identical body is already recorded (draft or approved). */
export function addLesson(state: LessonsState, input: AddLessonInput): AddLessonResult {
  const body = sanitizeBody(input.body ?? "")
  if (!body) throw new Error("Lesson body is required")

  const dedupe = normalizeText(body).toLowerCase()
  const existing = state.lessons.find((lesson) => normalizeText(lesson.body).toLowerCase() === dedupe)
  if (existing) return { state, lesson: existing, duplicate: true }

  const lesson: Lesson = {
    id: input.id ?? newLessonId(state.lessons.map((item) => item.id)),
    title: sanitizeTitle(input.title ?? "", body),
    body,
    status: input.status ?? "draft",
    source: input.source ?? "agent",
    createdAt: input.now ?? Date.now(),
    ...(input.sessionID ? { sessionID: input.sessionID } : {}),
  }

  return {
    state: { ...state, lessons: [...state.lessons, lesson] },
    lesson,
    duplicate: false,
  }
}

export function approveLesson(state: LessonsState, id: string): LessonsState {
  return {
    ...state,
    lessons: state.lessons.map((lesson) =>
      lesson.id === id && lesson.status !== "approved" ? { ...lesson, status: "approved" } : lesson,
    ),
  }
}

export function removeLesson(state: LessonsState, id: string): LessonsState {
  return { ...state, lessons: state.lessons.filter((lesson) => lesson.id !== id) }
}

export function getLesson(state: LessonsState, id: string): Lesson | undefined {
  return state.lessons.find((lesson) => lesson.id === id)
}

/**
 * Build the system-prompt block injected by the context hook. Only approved lessons are
 * included; the most recent ones win when the count or character budget is exhausted.
 */
export function formatLessonsForContext(lessons: readonly Lesson[]): string {
  const approved = lessons
    .filter((lesson) => lesson.status === "approved")
    .sort((left, right) => left.createdAt - right.createdAt)
  if (approved.length === 0) return ""

  const header = [
    "## Project lessons (Forge)",
    "Approved lessons for this project. Follow them. When the user corrects you or you discover a reusable project pitfall, record a new lesson with the `forge_lesson` tool (action \"add\"); the user reviews drafts.",
    "",
  ].join("\n")

  const lines: string[] = []
  let used = header.length
  for (const lesson of [...approved].reverse()) {
    if (lines.length >= LESSON_LIMITS.injectLessons) break
    const line = `- **${sanitizeTitle(lesson.title, lesson.body)}**: ${normalizeText(lesson.body)}`
    if (used + line.length + 1 > LESSON_LIMITS.injectChars) break
    lines.push(line)
    used += line.length + 1
  }
  if (lines.length === 0) return ""

  lines.reverse()
  return `${header}${lines.join("\n")}`
}

export function formatLessonList(lessons: readonly Lesson[]): string {
  const approved = lessons
    .filter((lesson) => lesson.status === "approved")
    .sort((left, right) => left.createdAt - right.createdAt)
  const drafts = lessons
    .filter((lesson) => lesson.status === "draft")
    .sort((left, right) => left.createdAt - right.createdAt)

  const lines: string[] = [`Approved lessons: ${approved.length}`]
  for (const lesson of approved) lines.push(`- [${lesson.id}] ${lesson.title}: ${normalizeText(lesson.body)}`)
  lines.push("", `Draft lessons waiting for the user to review: ${drafts.length}`)
  for (const lesson of drafts) lines.push(`- [${lesson.id}] ${lesson.title}: ${normalizeText(lesson.body)}`)
  return lines.join("\n")
}

const NOT_CORRECTION =
  /^(?:нет|no)[,.!\s]+(?:проблем|problem|worries|thanks|stress|rush)/i

// JS \b treats Cyrillic letters as non-word characters, so word ends use an explicit
// "not followed by a letter/digit" lookahead instead.
const CORRECTION_PATTERNS: readonly RegExp[] = [
  /^(?:нет|неа|не|неправда|неправильно|неверно|стоп|погоди|подожди|отмена|хватит|перестань)(?![а-яёa-z0-9])/iu,
  /(?:^|[\s,.;:!?])(?:не\s+так|не\s+то|не\s+надо|не\s+нужно|не\s+делай|так\s+не\s+делай|я\s+же\s+говорил|я\s+же\s+просил|надо\s+было|нужно\s+было|верни\s+как\s+было|верни\s+обратно|сделай\s+иначе|переделай)(?![а-яёa-z0-9])/iu,
  /^(?:no|nope|wrong|incorrect|stop|wait|hold on|don'?t|do not|not like that|that'?s not|thats not|actually)(?![a-z0-9])/i,
  /(?:^|[\s,.;:!?])(?:that'?s wrong|you misunderstood|i said|i told you|instead of|revert that|undo that|don'?t do that|no,?\s+i meant)(?![a-z0-9])/i,
]

/**
 * Cheap bilingual heuristic for user messages that look like a correction. It only creates
 * a draft for review, so a false positive costs one click, not a wrong instruction.
 */
export function looksLikeCorrection(text: string): boolean {
  const trimmed = text.trim()
  if (trimmed.length < 8 || trimmed.length > 2000) return false
  if (trimmed.startsWith("/") || trimmed.startsWith("@")) return false
  if (NOT_CORRECTION.test(trimmed)) return false
  return CORRECTION_PATTERNS.some((pattern) => pattern.test(trimmed))
}

export function draftFromPrompt(text: string, sessionID?: string): AddLessonInput {
  const body = sanitizeBody(text)
  return {
    title: sanitizeTitle("", `Correction: ${normalizeText(body)}`),
    body,
    source: "auto",
    status: "draft",
    ...(sessionID ? { sessionID } : {}),
  }
}
