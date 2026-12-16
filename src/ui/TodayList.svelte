<script lang="ts">
  import {tick} from 'svelte'
  import TaskRow from './TaskRow.svelte'
  import {icon} from './icon'
  import {stillInside} from './dnd'
  import {locationKey} from '../core/hierarchy'

  import type {Task} from '../core/types'
  import type {RowContext} from './panel-types'

  let {tasks, dailyPath, ctx, selecting, selectedKeys, onToggleSelect}: {
    dailyPath: string
    tasks: Task[]
    ctx: RowContext
    selecting: boolean
    selectedKeys: ReadonlySet<string>
    onToggleSelect: ((task: Task) => void) | null
  } = $props()

  let list: HTMLDivElement
  let source = $state(-1)
  let slot = $state(-1)
  let pointer: {id: number; y: number} | null = null
  let snapshot: Task[] | null = null
  const enabled = $derived(!selecting && tasks.length > 1)
  const mark = $derived(slot !== source && slot !== source + 1 ? slot : -1)

  const clear = () => {
    source = -1
    slot = -1
    pointer = null
    snapshot = null
  }

  // Capture positions in the live list. A refresh mid-gesture invalidates
  // the operation rather than moving whichever row inherited an old index.
  const begin = (i: number) => {
    snapshot = tasks
    source = i
    slot = -1
  }
  const locate = (y: number) => {
    if (!enabled || snapshot !== tasks) return clear()
    let i = 0
    for (const child of Array.from(list.children)) {
      const rect = child.getBoundingClientRect()
      if (y < rect.top + rect.height / 2) break
      i++
    }
    slot = i
  }
  const finish = () => {
    if (enabled && snapshot === tasks && mark >= 0) ctx.callbacks.orderToday(tasks, source, mark)
    clear()
  }

  // The grip uses pointer capture for touch and pen as well as desktop.
  // Existing desktop drags from the task itself still reach other sections.
  const grab = (e: PointerEvent, i: number) => {
    if (!e.isPrimary || e.button !== 0 || !enabled) return
    const grip = e.currentTarget as HTMLElement
    grip.setPointerCapture(e.pointerId)
    pointer = {id: e.pointerId, y: e.clientY}
    begin(i)
  }
  const move = (e: PointerEvent) => {
    if (pointer?.id !== e.pointerId) return
    if (slot === -1 && Math.abs(e.clientY - pointer.y) < 4) return
    const box = list.getBoundingClientRect()
    if (e.clientX < box.left - 24 || e.clientX > box.right + 24 ||
        e.clientY < box.top - 45 || e.clientY > box.bottom + 45) {
      slot = -1
      return
    }
    locate(e.clientY)
  }
  const keyMove = (e: KeyboardEvent, i: number) => {
    if (!enabled) return
    const to = e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 2 :
      e.key === 'Home' ? 0 : e.key === 'End' ? tasks.length : null
    if (to == null) return
    e.preventDefault()
    e.stopPropagation()
    const grip = e.currentTarget as HTMLElement
    ctx.callbacks.orderToday(tasks, i, to)
    void tick().then(() => {
      if (grip.isConnected) grip.focus()
    })
  }
  const rowStart = (e: DragEvent, i: number) => {
    if (!enabled || e.defaultPrevented || !(e.target instanceof HTMLElement)) return
    if (e.target.matches('.dtp-row') && !e.target.closest('.dtp-item-nested')) begin(i)
  }
</script>

<svelte:window onkeydown={e => { if (e.key === 'Escape') clear() }} onblur={clear} />

<div
  class="dtp-today-list"
  role="list"
  bind:this={list}
  ondragover={e => {
    if (source < 0 || pointer) return
    e.preventDefault()
    e.stopPropagation()
    locate(e.clientY)
  }}
  ondragleave={e => { if (!stillInside(e) && !pointer) slot = -1 }}
  ondrop={e => {
    if (source < 0 || pointer) return
    e.preventDefault()
    e.stopPropagation()
    locate(e.clientY)
    finish()
  }}
  ondragend={clear}
>
  {#each tasks as task, i (locationKey(task.filePath, task.line))}
    <div
      class="dtp-today-entry"
      class:dtp-focus={i === 0}
      class:dtp-orderable={enabled}
      class:dtp-lifted={source === i}
      class:dtp-insert-before={mark === i}
      class:dtp-insert-after={mark === tasks.length && i === tasks.length - 1}
      role="presentation"
      ondragstart={e => rowStart(e, i)}
    >
      {#if enabled}
        <span
          class="dtp-grip"
          role="slider"
          aria-label="Drag to reorder"
          data-tooltip-position="left"
          aria-orientation="vertical"
          aria-valuemin={1}
          aria-valuemax={tasks.length}
          aria-valuenow={i + 1}
          aria-valuetext={task.description + (i === 0 ? ', focus, first of ' : ', ' + (i + 1) + ' of ') + tasks.length}
          aria-keyshortcuts="ArrowUp ArrowDown Home End"
          tabindex="0"
          onpointerdown={e => grab(e, i)}
          onpointermove={move}
          onpointerup={e => { if (pointer?.id === e.pointerId) finish() }}
          onpointercancel={clear}
          onlostpointercapture={e => { if (pointer?.id === e.pointerId) clear() }}
          onkeydown={e => keyMove(e, i)}
          use:icon={'grip-vertical'}
        ></span>
      {/if}
      <TaskRow
        {task}
        {ctx}
        showSource={task.filePath !== dailyPath}
        focus={i === 0}
        selectMode={selecting}
        {selectedKeys}
        {onToggleSelect}
      />
    </div>
  {/each}
</div>
