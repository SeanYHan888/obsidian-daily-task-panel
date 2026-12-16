import {expect, test} from 'vitest'

import {moveToday, orderToday, readTodayOrder} from '../src/core/today-order'

import type {Task} from '../src/core/types'

const day = '2026-12-15'
const row = (description: string, line: number, filePath = 'Daily/Tuesday.md'): Task => ({
  description, line, filePath, heading: 'Today', open: true, children: [],
  sourceLine: '- [ ] ' + description, scheduled: day, due: null,
})
const a = row('Interview', 1)
const b = {...row('Workflow', 3), children: [row('Child', 4)]}
const c = row('Training', 5, 'Projects/Lab.md')
const roots = [a, b, c]

test('moves to the first, middle and final gaps keep whole trees and leave sources untouched', () => {
  const before = JSON.stringify(roots)
  const top = orderToday(roots, day, moveToday(roots, day, 1, 0))
  expect(top).toEqual([b, a, c])
  expect(top[0].children).toBe(b.children)
  expect(orderToday(roots, day, moveToday(top, day, 0, 3))).toEqual([a, c, b])
  expect(orderToday(roots, day, moveToday(roots, day, 2, 1))).toEqual([a, c, b])
  expect(JSON.stringify(roots)).toBe(before)
})

test('every gap in either direction gives the intended order and only one of each row', () => {
  for (let from = 0; from < roots.length; from++) {
    for (let slot = 0; slot <= roots.length; slot++) {
      const order = moveToday(roots, day, from, slot)
      const moved = orderToday(roots, day, order)
      expect(moved.indexOf(roots[from])).toBe(slot > from ? slot - 1 : slot)
      expect(moved.filter(t => t !== roots[from])).toEqual(roots.filter(t => t !== roots[from]))
      expect(order === null).toBe(slot === from || slot === from + 1)
    }
  }
})

test('a refresh preserves order, completed tasks disappear, new tasks follow and tomorrow resets', () => {
  const saved = moveToday(roots, day, 2, 0)
  const newer = row('New', 9)
  const shifted = {...b, line: 12}
  expect(orderToday([newer, shifted, c], day, saved)).toEqual([c, shifted, newer])
  expect(orderToday([newer, a, b], day, saved)).toEqual([a, b, newer])
  expect(orderToday(roots, '2026-12-16', saved)).toEqual(roots)
  expect(orderToday([], day, saved)).toEqual([])
})

test('identical titles in the same or different notes can swap without an edit', () => {
  const x = row('Same', 2), y = row('Same', 5), z = row('Same', 2, 'Other.md')
  const moved = orderToday([x, y, z], day, moveToday([x, y, z], day, 1, 0))
  expect(moved).toEqual([y, x, z])
  expect(orderToday([x, y, z], day, moveToday(moved, day, 2, 0))).toEqual([z, y, x])
})

test('preferences carry no source text or paths and invalid input is inert', () => {
  const saved = moveToday(roots, day, 0, 3)
  const raw = JSON.stringify(saved)
  expect(raw).not.toMatch(/Interview|Workflow|Training|Daily|Projects|\.md/)
  expect(readTodayOrder(JSON.parse(raw))).toEqual(saved)
  for (const bad of [null, {}, {day, order: [false]}, 'x']) expect(readTodayOrder(bad)).toBeNull()
  for (const [from, to] of [[4, 0], [0, -1], [1, 5], [1, 1.5]]) expect(moveToday(roots, day, from, to)).toBeNull()
})
