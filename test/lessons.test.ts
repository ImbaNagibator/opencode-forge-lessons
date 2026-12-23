import assert from "node:assert/strict"
import { test } from "node:test"
import {
  addLesson,
  approveLesson,
  draftFromPrompt,
  emptyLessons,
  formatLessonList,
  formatLessonsForContext,
  looksLikeCorrection,
  normalizeText,
  removeLesson,
  sanitizeTitle,
} from "../src/lessons.ts"

test("addLesson creates a draft and deduplicates by normalized body", () => {
  const first = addLesson(emptyLessons(), {
    title: " Use pnpm ",
    body: "Always use pnpm,   never npm.",
    source: "agent",
    now: 100,
    id: "l-test01",
  })
  assert.equal(first.duplicate, false)
  assert.equal(first.lesson.status, "draft")
  assert.equal(first.lesson.title, "Use pnpm")
  assert.equal(first.lesson.id, "l-test01")

  const second = addLesson(first.state, { body: "Always use pnpm, never npm.", now: 200 })
  assert.equal(second.duplicate, true)
  assert.equal(second.lesson.id, "l-test01")
  assert.equal(second.state.lessons.length, 1)
})

test("addLesson rejects an empty body", () => {
  assert.throws(() => addLesson(emptyLessons(), { body: "   " }), /body is required/i)
})

test("title falls back to the body and is capped", () => {
  assert.equal(sanitizeTitle("", "  hello\n  world "), "hello world")
  assert.equal(sanitizeTitle("x".repeat(200)).length, 120)
})

test("approve and remove change only the target lesson", () => {
  const state = addLesson(emptyLessons(), { body: "Rule one", id: "a", now: 1 }).state
  const withTwo = addLesson(state, { body: "Rule two", id: "b", now: 2 }).state
  const approved = approveLesson(withTwo, "a")
  assert.equal(approved.lessons.find((lesson) => lesson.id === "a")?.status, "approved")
  assert.equal(approved.lessons.find((lesson) => lesson.id === "b")?.status, "draft")
  const removed = removeLesson(approved, "b")
  assert.deepEqual(removed.lessons.map((lesson) => lesson.id), ["a"])
})

test("context block includes only approved lessons", () => {
  let state = addLesson(emptyLessons(), { body: "Draft only", id: "d", now: 1 }).state
  assert.equal(formatLessonsForContext(state.lessons), "")

  state = approveLesson(state, "d")
  state = addLesson(state, { body: "Pending rule", id: "p", now: 2 }).state
  state = addLesson(state, { body: "Approved rule", id: "a", status: "approved", now: 3 }).state

  const block = formatLessonsForContext(state.lessons)
  assert.match(block, /Project lessons \(Forge\)/)
  assert.match(block, /Approved rule/)
  assert.doesNotMatch(block, /Pending rule/)
  assert.match(block, /Draft only/)
})

test("context block respects the lesson count limit and keeps the newest", () => {
  let state = emptyLessons()
  for (let index = 0; index < 40; index++) {
    state = addLesson(state, {
      body: `Rule number ${index} with enough words`,
      status: "approved",
      now: index,
      id: `l-${index}`,
    }).state
  }
  const block = formatLessonsForContext(state.lessons)
  const lines = block.split("\n").filter((line) => line.startsWith("- **"))
  assert.equal(lines.length, 25)
  assert.match(block, /Rule number 39/)
  assert.doesNotMatch(block, /Rule number 14 /)
})

test("list output separates approved and drafts", () => {
  let state = addLesson(emptyLessons(), { body: "One", status: "approved", id: "a" }).state
  state = addLesson(state, { body: "Two", id: "b" }).state
  const text = formatLessonList(state.lessons)
  assert.match(text, /Approved lessons: 1/)
  assert.match(text, /Draft lessons waiting for the user to review: 1/)
})

test("correction heuristic catches Russian and English corrections", () => {
  const positives = [
    "Нет, не так: используй pnpm",
    "Не надо трогать этот файл",
    "Я же говорил, что тесты запускаются через make test",
    "Стоп, верни как было",
    "Actually, use the existing helper instead",
    "No, that's wrong — the config lives in .opencode",
    "Don't edit generated files",
  ]
  for (const text of positives) assert.equal(looksLikeCorrection(text), true, text)
})

test("correction heuristic ignores commands, short chatter and reassurance", () => {
  const negatives = [
    "/lessons",
    "@skill-id",
    "нет проблем",
    "No problem, thanks",
    "ок",
    "Please add a button to the settings page",
    "a".repeat(2500),
  ]
  for (const text of negatives) assert.equal(looksLikeCorrection(text), false, text)
})

test("draftFromPrompt normalizes whitespace and keeps the session id", () => {
  const draft = draftFromPrompt("  Нет,   надо было\n использовать pnpm  ", "ses_1")
  assert.equal(draft.source, "auto")
  assert.equal(draft.status, "draft")
  assert.equal(draft.body, "Нет,   надо было\n использовать pnpm")
  assert.equal(draft.title, "Correction: Нет, надо было использовать pnpm")
  assert.equal(draft.sessionID, "ses_1")
})
