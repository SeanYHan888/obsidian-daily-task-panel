import type {Task} from './types'

/** One device's display preference. Never used to identify a task for an edit. */
export type TodayOrder = {day: string; order: string[]}

export const readTodayOrder = (value: unknown): TodayOrder | null => {
  if (value == null || typeof value !== 'object' || !('day' in value) || !('order' in value)) return null
  const {day, order} = value
  if (typeof day !== 'string' || !Array.isArray(order) || !order.every(k => typeof k === 'string')) return null
  return {day, order}
}

// A presentation-only fingerprint lets inserting lines above a task leave its
// rank alone. No paths, titles or Markdown are saved. Equal siblings in a note
// use their source line as a tie-breaker, independent of the displayed order.
const fingerprint = (task: Task): string => {
  const text = JSON.stringify([task.filePath, task.description])
  let a = 2166136261
  let b = 5381
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 16777619)
    b = Math.imul(b, 33) ^ text.charCodeAt(i)
  }
  return (a >>> 0).toString(36) + '-' + (b >>> 0).toString(36)
}

const keys = (tasks: readonly Task[]): string[] => {
  const seen = new Set<string>()
  const duplicate = new Set<string>()
  const hashes = tasks.map(t => {
    const hash = fingerprint(t)
    if (seen.has(hash)) duplicate.add(hash)
    seen.add(hash)
    return hash
  })
  return hashes.map((h, i) => duplicate.has(h) ? h + ':' + tasks[i].line : h)
}

/** Sort just the current root rows. Unranked arrivals stay in source order. */
export const orderToday = (tasks: Task[], day: string, saved: TodayOrder | null): Task[] => {
  if (!saved || day !== saved.day || tasks.length < 2) return tasks
  const rank = new Map(saved.order.map((key, i) => [key, i]))
  return keys(tasks)
    .map((key, i) => ({task: tasks[i], rank: rank.get(key) ?? saved.order.length}))
    .sort((a, b) => a.rank - b.rank)
    .map(row => row.task)
}

/** A slot is a gap in the pre-drag list, from 0 (top) through length (end). */
export const moveToday = (
  tasks: readonly Task[], day: string, from: number, slot: number,
): TodayOrder | null => {
  if (!Number.isInteger(from) || !Number.isInteger(slot) || !tasks[from] || slot < 0 || slot > tasks.length) return null
  const to = slot > from ? slot - 1 : slot
  if (to === from) return null
  const order = keys(tasks)
  const [moved] = order.splice(from, 1)
  order.splice(to, 0, moved)
  return {day, order}
}
