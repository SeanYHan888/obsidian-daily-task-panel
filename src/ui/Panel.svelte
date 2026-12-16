<script lang="ts">
  import {Keymap} from 'obsidian'

  import Section from './Section.svelte'
  import TaskRow from './TaskRow.svelte'
  import TodayList from './TodayList.svelte'
  import {stillInside} from './dnd'
  import {icon} from './icon'
  import {dropIntent} from '../core/drop'
  import {EMPTY_LAYOUT} from '../core/layout'
  import {canPlace, movableProjects as movableBand, placementEdge} from '../core/order'
  import {countTaskTree, locationKey} from '../core/hierarchy'
  import {rowMenuRequest} from '../core/menus'
  import {chipLabel} from '../core/schedule'
  import {
    projectFolded,
    projectLists,
    pruneSelection,
    sectionAffordances,
    sectionCounts,
    selectionTasks,
    wipBadge,
  } from '../core/sections'

  import type {DropTarget} from '../core/drop'
  import type {ProjectGroup, SectionKey, Task} from '../core/types'
  import type {PanelCallbacks, PanelData, RowContext} from './panel-types'

  let {callbacks}: {callbacks: PanelCallbacks} = $props()

  // Replaced wholesale on every refresh and never mutated in place, so a
  // deep reactive proxy over every task would be pure overhead.
  let data: PanelData = $state.raw({
    sections: null,
    setup: [],
    today: '',
    dailyPath: '',
    wipLimit: 3,
    collapsed: {},
    collapsedProjects: {},
    draggable: false,
    layout: EMPTY_LAYOUT,
    pacingMode: 'hybrid',
  })

  // This disclosure belongs to the current panel session, never a note.
  let othersOpen = $state(false)
  export const showOtherProjects = (open: boolean) => { othersOpen = open }
  const lists = $derived(projectLists(data.sections?.projects ?? []))
  let selecting = $state(false)
  let selectedKeys: ReadonlySet<string> = $state(new Set())
  /** Sidebar width, for the select bar's narrow-panel overflow. */
  let panelWidth = $state(0)
  let dragTask: Task | null = $state(null)
  /** A project header being dragged (#21) — a different payload from a row. */
  let dragProject: string | null = $state(null)
  let dragOverProject: string | null = $state(null)

  const dropOn = (target: DropTarget) => (ev: DragEvent) => {
    if (!dragTask) return
    callbacks.drop({kind: 'task', task: dragTask}, target, ev)
    dragTask = null
  }

  // Story 16: only targets whose drop would actually do something light up.
  const dropValid = (target: DropTarget): boolean =>
    dragTask != null &&
    dropIntent(dragTask, target, {...data.layout, today: data.today}).kind !== 'none'

  // Drag-to-reorder (#21): the movable band is core's one definition (#22) —
  // the Backlogs as displayed minus arrived deadlines and unstarted projects.
  const movableProjects = $derived(movableBand(data.sections?.projects ?? [], dragProject ?? undefined))
  const reorderValid = (targetPath: string): boolean =>
    dragProject != null && canPlace(movableProjects, dragProject, targetPath)
  /** Where the dragged header would land relative to the target: core's rule (placementEdge), the one placeWrites obeys. */
  const reorderEdge = (targetPath: string): 'before' | 'after' | null =>
    dragProject != null && dragOverProject === targetPath
      ? placementEdge(movableProjects, dragProject, targetPath)
      : null
  /** Either payload may land on a project group; the drop handler tells them apart. */
  const projectTargetValid = (path: string): boolean =>
    dropValid({kind: 'project', path}) || reorderValid(path)
  const headerDraggable = (group: {project: {path: string}}): boolean =>
    data.draggable && !selecting && movableProjects.some(p => p.path === group.project.path)

  export const update = (next: PanelData) => {
    data = next
    selectedKeys = pruneSelection(next.sections, selectedKeys)
  }

  const selectedTasks = $derived(selectionTasks(data.sections, selectedKeys))

  /** One select mode for the whole panel — any selectable header drives it. */
  const toggleSelecting = () => {
    selecting = !selecting
    if (!selecting) selectedKeys = new Set()
  }

  /** The view's seam for the section menu's toggle-select act (#15). */
  export const toggleSelectMode = () => toggleSelecting()

  /** The row menu's Select (#19): enter select mode with this row in hand. */
  export const selectTask = (task: {filePath: string; line: number}) => {
    selecting = true
    selectedKeys = new Set([...selectedKeys, locationKey(task.filePath, task.line)])
  }

  /** Escape leaves select mode, the convention every multi-select app keeps. */
  const onPanelKeydown = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape' && selecting) {
      selecting = false
      selectedKeys = new Set()
    }
  }

  const toggleSelect = (task: {filePath: string; line: number}) => {
    const key = locationKey(task.filePath, task.line)
    const next = new Set(selectedKeys)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    selectedKeys = next
  }

  const counts = $derived(sectionCounts(data.sections))

  // Which sections select and which catch a drop is core's table
  // (sectionAffordances): the Panel wires a handler only where it says so.
  const selectToggle = (key: SectionKey) =>
    sectionAffordances(key).selectable ? toggleSelect : null
  const dropHandler = (key: SectionKey) =>
    sectionAffordances(key).droppable ? dropOn({kind: 'section', key}) : null

  const foldSection = (key: SectionKey, collapsed: boolean) =>
    callbacks.fold({kind: 'section', key}, collapsed)

  const ctx: RowContext = $derived({
    today: data.today,
    machineNotePath: data.layout.machineNotePath,
    draggable: data.draggable,
    onDragStart: (task: Task) => (dragTask = task),
    onDragEnd: () => {
      dragTask = null
      dragOverProject = null
    },
    // A row's right-click goes through core's rule: a selected row opens
    // the whole selection's menu, so its acts take every selected task.
    callbacks: {
      ...callbacks,
      menu: (request, ev) =>
        callbacks.menu(
          request.kind === 'row' ? rowMenuRequest(request.task, request.state, selectedTasks) : request,
          ev,
        ),
    },
  })

  const wip = $derived(wipBadge(data.sections, data.wipLimit, data.pacingMode))

  // Empty states teach (#6): each says what would appear and how to get it
  // there, in the glossary's vocabulary — never four identical silences.
  const inboxEmpty = $derived(
    data.setup.includes('daily-notes-unconfigured')
      ? 'Configure Daily Notes to capture tasks here.'
      : `No captures. Add an undated task under “${data.layout.inboxHeading}” in a daily note.`,
  )
  const projectsEmpty = $derived(
    data.setup.includes('projects-folder-missing')
      ? `Projects are notes in "${data.layout.projectsFolder}" with a status field (now, next, or later). Create the folder when you're ready — everything above works without it.`
      : 'No open project tasks',
  )
</script>

<svelte:window onkeydown={onPanelKeydown} />

<div class="dtp-panel" bind:clientWidth={panelWidth}>
  {#if data.setup.includes('tasks-plugin-missing')}
    <div class="dtp-missing">
      Daily task panel needs the Tasks plugin (emoji format) to read your vault's
      tasks. Install and enable "Tasks" from the community plugins, and the
      panel will pick it up.
    </div>
  {:else if data.sections}
    <Section
      title="Today"
      key="today"
      count={counts.today}
      collapsed={data.collapsed.today ?? false}
      emptyText="Nothing planned for today. Schedule a task from Inbox or Projects."
      onMenu={ev => callbacks.menu({kind: 'section', key: 'today', selecting}, ev)}
      onCollapse={foldSection}
      dragActive={dropValid({kind: 'section', key: 'today'})}
      onDropTask={dropHandler('today')}
    >
      <TodayList
        tasks={data.sections.today}
        dailyPath={data.dailyPath}
        {ctx}
        {selecting}
        {selectedKeys}
        onToggleSelect={selectToggle('today')}
      />
    </Section>

    <Section
      title="Inbox"
      key="inbox"
      count={counts.inbox}
      collapsed={data.collapsed.inbox ?? true}
      emptyText={inboxEmpty}
      onMenu={ev => callbacks.menu({kind: 'section', key: 'inbox', selecting}, ev)}
      onCollapse={foldSection}
    >
      {#each data.sections.inbox as task (locationKey(task.filePath, task.line))}
        <TaskRow
          {task}
          {ctx}
          selectMode={selecting}
          {selectedKeys}
          onToggleSelect={selectToggle('inbox')}
        />
      {/each}
    </Section>

    <Section
      title="Overdue & slipped"
      key="slipped"
      count={counts.slipped}
      collapsed={data.collapsed.slipped ?? false}
      danger
      emptyText="All caught up — nothing slipped"
      onMenu={ev => callbacks.menu({kind: 'section', key: 'slipped', selecting}, ev)}
      onCollapse={foldSection}
    >
      {#each data.sections.slipped as task (locationKey(task.filePath, task.line))}
        <TaskRow {task} {ctx} slippedActions onToggleSelect={selectToggle('slipped')} />
      {/each}
    </Section>

    <Section
      title="Upcoming"
      key="upcoming"
      count={counts.upcoming}
      collapsed={data.collapsed.upcoming ?? true}
      emptyText="Nothing scheduled ahead — tasks dated later wait here instead of disappearing"
      onCollapse={foldSection}
      dragActive={dropValid({kind: 'section', key: 'upcoming'})}
      onDropTask={dropHandler('upcoming')}
    >
      {#each data.sections.upcoming as task (locationKey(task.filePath, task.line))}
        <TaskRow {task} {ctx} onToggleSelect={selectToggle('upcoming')} />
      {/each}
    </Section>

    <Section
      title="Projects"
      key="projects"
      count={counts.projects}
      showCount={false}
      collapsed={data.collapsed.projects ?? false}
      emptyText={projectsEmpty}
      badge={wip?.label ?? (counts.projects ? `now ${lists.now.length}` : null)}
      badgeDanger={wip?.danger ?? false}
      onMenu={ev => callbacks.menu({kind: 'section', key: 'projects', selecting}, ev)}
      menuWhenEmpty
      onCollapse={foldSection}
    >
      {#snippet projectRow(group: ProjectGroup)}
        {@const folded = projectFolded(data.collapsedProjects, group)}
        <div
          class="dtp-project"
          class:dtp-drop-ready={dropValid({kind: 'project', path: group.project.path})}
          class:dtp-drop-over={dragTask != null && dragOverProject === group.project.path}
          class:dtp-drop-before={reorderEdge(group.project.path) === 'before'}
          class:dtp-drop-after={reorderEdge(group.project.path) === 'after'}
          class:dtp-dragging={dragProject === group.project.path}
          role="presentation"
          ondragenter={ev => {
            if (projectTargetValid(group.project.path)) ev.preventDefault()
          }}
          ondragover={ev => {
            if (!projectTargetValid(group.project.path)) return
            ev.preventDefault()
            dragOverProject = group.project.path
          }}
          ondragleave={ev => {
            if (stillInside(ev)) return
            if (dragOverProject === group.project.path) dragOverProject = null
          }}
          ondrop={ev => {
            if (!projectTargetValid(group.project.path)) return
            ev.preventDefault()
            dragOverProject = null
            if (dragProject != null) {
              // A header landing on a header is a reorder, never a task move.
              callbacks.drop({kind: 'project', path: dragProject}, {kind: 'project', path: group.project.path}, ev)
              dragProject = null
              return
            }
            dropOn({kind: 'project', path: group.project.path})(ev)
          }}
        >
          <!-- The header lifts as a unit (#21, desktop, not in select mode,
               only inside the movable band); its buttons stay clicks. The
               drop target is the whole group so rows can still land on it. -->
          <div
            class="dtp-project-header"
            role="group"
            aria-label={group.project.name}
            draggable={headerDraggable(group)}
            ondragstart={ev => {
              if (!headerDraggable(group)) return
              ev.dataTransfer?.setData('text/plain', group.project.name)
              if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'move'
              dragProject = group.project.path
            }}
            ondragend={() => {
              dragProject = null
              dragOverProject = null
            }}
            oncontextmenu={ev => {
              ev.preventDefault()
              callbacks.menu({kind: 'project', project: group.project}, ev)
            }}
          >
            <!-- Group headers fold, like section headers and every tree since
                 Finder — jumping to the note is the smaller, deliberate act:
                 mod+click, middle-click, or the menu's Open note. -->
            <button
              class="dtp-project-toggle"
              aria-expanded={!folded}
              onclick={ev =>
                Keymap.isModEvent(ev)
                  ? callbacks.act({kind: 'project', project: group.project}, {type: 'open-note'}, ev)
                  : callbacks.fold({kind: 'project', path: group.project.path}, !folded)}
              onauxclick={ev => {
                if (ev.button === 1) callbacks.act({kind: 'project', project: group.project}, {type: 'open-note'}, ev)
              }}
            >
              <span
                class="dtp-collapse-icon"
                class:dtp-collapsed={folded}
                aria-hidden="true"
                use:icon={'chevron-right'}
              ></span>
              <span class="dtp-project-name">{group.project.name}</span>
              <!-- Signals sit with the title (panel grammar): the same count
                   pill section headers wear, so both header levels read alike
                   and the right edge stays dates-only. -->
              <span class="dtp-count">{countTaskTree(group.tasks)}</span>
              {#if group.project.status && group.project.status !== 'now'}
                <span class="dtp-status dtp-status-{group.project.status}">
                  {group.project.status}
                </span>
              {/if}
            </button>
            {#if group.pressing}
              <!-- The pressing loop: calendar says soon, commitments say not
                   yet — one tap answers. Ignoring it is also an answer. -->
              <button
                class="dtp-quick-action"
                aria-label="Move to now"
                onclick={() => callbacks.act({kind: 'project', project: group.project}, {type: 'promote'})}
              >
                → now
              </button>
            {/if}
            <button
              class="dtp-project-menu"
              aria-label="Project actions"
              onclick={ev => callbacks.menu({kind: 'project', project: group.project}, ev)}
              use:icon={'more-horizontal'}
            ></button>
            <!-- Last, past the hover-revealed buttons, so at rest the chip
                 sits flush right — one date column down the whole panel:
                 the next date that matters. While unstarted that is the
                 start (#24), neutral — a future start is not a debt — in
                 the glossary's own word (never "from"), and the deadline
                 chip returns once the project is started. A chip opens
                 what edits it (panel grammar): its picker. -->
            {#if group.unstarted && group.project.start != null}
              <button
                class="dtp-chip dtp-chip-button dtp-chip-start"
                aria-label="Project start"
                onclick={() => callbacks.act({kind: 'project', project: group.project}, {type: 'pick-start'})}
              >
                starts {group.project.start.slice(5)}
              </button>
            {:else if group.project.deadline != null && data.pacingMode !== 'wip'}
              <button
                class="dtp-chip dtp-chip-button dtp-chip-due"
                class:dtp-chip-past={group.urgency === 'arrived'}
                aria-label="Project deadline"
                onclick={() => callbacks.act({kind: 'project', project: group.project}, {type: 'pick-deadline'})}
              >
                {chipLabel(group.project.deadline, data.today)}
              </button>
            {/if}
          </div>
          {#if !folded}
            {#each group.tasks as task (locationKey(task.filePath, task.line))}
              <TaskRow
                {task}
                {ctx}
                showSource={false}
                selectMode={selecting}
                {selectedKeys}
                onToggleSelect={selectToggle('projects')}
              />
            {/each}
          {/if}
        </div>
      {/snippet}
      {#each lists.now as group (group.project.path)}
        {@render projectRow(group)}
      {:else}
        <div class="dtp-empty">No projects marked now</div>
      {/each}
      {#if lists.others.length}
        <button
          class="dtp-other-projects"
          aria-expanded={othersOpen}
          onclick={() => showOtherProjects(!othersOpen)}
        >
          <span class="dtp-collapse-icon" class:dtp-collapsed={!othersOpen}
            aria-hidden="true" use:icon={'chevron-right'}></span>
          Other projects
          <span class="dtp-count">{lists.others.length}</span>
          {#if lists.due}
            <span class="dtp-other-due">{lists.due} due</span>
          {/if}
        </button>
        {#if othersOpen}
          {#each lists.others as group (group.project.path)}
            {@render projectRow(group)}
          {/each}
        {/if}
      {/if}
    </Section>

    <!-- One bar for the one selection, wherever its rows live — it follows
         the panel bottom so a backlog-only selection still has its actions.
         Present from the moment select mode starts: the bar is the mode's
         one surface, so it announces the mode, carries its acts (disabled
         until something is picked), and offers the exit. -->
    {#if selecting}
      <div class="dtp-select-bar">
        <span class="dtp-select-count">
          {selectedTasks.length > 0 ? `${selectedTasks.length} selected` : 'Select tasks'}
        </span>
        {#if panelWidth >= 380}
          <button
            class="dtp-action"
            disabled={selectedTasks.length === 0}
            onclick={() => callbacks.act({kind: 'tasks', tasks: selectedTasks}, {type: 'move-to-project'})}
          >
            <span aria-hidden="true" use:icon={'folder-input'}></span>
            move to project
          </button>
          <button
            class="dtp-action"
            disabled={selectedTasks.length === 0}
            onclick={ev => callbacks.menu({kind: 'start', tasks: selectedTasks}, ev)}
          >
            <span aria-hidden="true" use:icon={'clock'}></span>
            set start
          </button>
        {:else}
          <!-- Narrow: both acts fold into one "…" — the ✕ stays the one
               always-enabled control either way. -->
          <button
            class="dtp-action"
            aria-label="Selection actions"
            disabled={selectedTasks.length === 0}
            onclick={ev => callbacks.menu({kind: 'selection', tasks: selectedTasks}, ev)}
            use:icon={'more-horizontal'}
          ></button>
        {/if}
        <button
          class="dtp-action"
          aria-label="Done selecting"
          onclick={toggleSelecting}
          use:icon={'x'}
        ></button>
      </div>
    {/if}

    {#if data.setup.includes('template-missing')}
      <div class="dtp-setup-hint">
        Project template not found at "{data.layout.projectTemplatePath}" — "New project"
        will use the built-in scaffold.
      </div>
    {/if}
  {:else}
    <div class="dtp-empty">Reading tasks…</div>
  {/if}
</div>
