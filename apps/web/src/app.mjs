import {
  buildTimelineView,
  describeCoverage,
  formatUnixMs,
  detectPollChange,
} from './model.mjs'

const POLL_INTERVAL_MS = 2500

const state = {
  session: null,
  runs: [],
  selectedRunId: null,
  timeline: null,
  previousTimeline: null,
  pollChange: null,
  polling: true,
  lastPollAt: null,
  error: null,
}

let pollTimer = null

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag)
  for (const [key, val] of Object.entries(attrs)) {
    if (val === undefined || val === null) continue
    if (key === 'className') node.className = val
    else if (key === 'textContent') node.textContent = val
    else if (key.startsWith('on') && typeof val === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), val)
    } else {
      node.setAttribute(key, String(val))
    }
  }
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child === undefined || child === null) continue
    node.append(typeof child === 'string' ? document.createTextNode(child) : child)
  }
  return node
}

function badge(text, tone = 'neutral', extraClass = '') {
  return el('span', {
    className: `badge tone-${tone}${extraClass ? ' ' + extraClass : ''}`,
    textContent: text,
  })
}

async function apiJson(path, options = {}) {
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers ?? {}),
    },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`)
    err.status = res.status
    throw err
  }
  return data
}

async function signIn(personaId) {
  state.error = null
  state.timeline = null
  state.previousTimeline = null
  state.pollChange = null
  state.selectedRunId = null
  await apiJson('/api/auth/session', {
    method: 'POST',
    body: JSON.stringify({ personaId }),
  })
  await refreshAll()
}

async function signOut() {
  await apiJson('/api/auth/session', { method: 'DELETE' })
  state.session = await apiJson('/api/auth/session')
  state.runs = []
  state.selectedRunId = null
  state.timeline = null
  state.previousTimeline = null
  state.pollChange = null
  state.error = null
  render()
}

async function loadTimeline(runId, preserveChange = false) {
  if (!runId) return
  state.selectedRunId = runId
  try {
    const next = await apiJson(`/api/runs/${encodeURIComponent(runId)}/timeline`)
    const change = detectPollChange(state.timeline, next)
    state.previousTimeline = state.timeline
    state.timeline = next
    if (change.changed) {
      state.pollChange = change
    } else if (!preserveChange) {
      state.pollChange = null
    }
    state.lastPollAt = Date.now()
    state.error = null
  } catch (err) {
    if (err.status === 401) {
      state.session = await apiJson('/api/auth/session')
      state.timeline = null
      state.runs = []
    } else {
      state.timeline = null
      state.error = err.message
    }
    state.lastPollAt = Date.now()
  }
  render()
}

async function refreshAll(preserveChange = false) {
  state.session = await apiJson('/api/auth/session')
  if (!state.session.authenticated) {
    render()
    return
  }
  try {
    const data = await apiJson('/api/runs')
    state.runs = data.runs
    if (!state.selectedRunId && state.runs.length) {
      state.selectedRunId = state.runs[0].run
    }
    if (state.selectedRunId) {
      await loadTimeline(state.selectedRunId, preserveChange)
      return
    }
  } catch (err) {
    state.error = err.message
  }
  render()
}

function renderSessionBar() {
  const bar = document.getElementById('session-bar')
  bar.replaceChildren()
  if (!state.session) return

  if (!state.session.authenticated || !state.session.persona) {
    bar.append(badge('Signed out', 'muted'))
    return
  }

  const select = el(
    'select',
    {
      className: 'select',
      'aria-label': 'Switch synthetic owner session',
      onchange: (e) => {
        void signIn(e.target.value)
      },
    },
    state.session.personas.map((p) =>
      el('option', {
        value: p.id,
        textContent: p.label,
      }),
    ),
  )
  select.value = state.session.persona.id

  bar.append(
    badge(`Session: ${state.session.persona.label}`, 'candidate'),
    select,
    el('button', {
      type: 'button',
      className: 'btn',
      textContent: 'Sign out',
      onclick: () => void signOut(),
    }),
  )
}

function renderAuthGate() {
  const personas = state.session?.personas ?? []
  return el('section', { className: 'panel' }, [
    el('h2', { textContent: 'Select a synthetic host session' }),
    el('p', {
      className: 'coverage-note',
      textContent:
        'Each session binds world and agent on the server. No external account or model is required, and unauthenticated requests are rejected with 401.',
    }),
    el(
      'div',
      { className: 'persona-grid' },
      personas.map((p) =>
        el(
          'button',
          {
            type: 'button',
            className: 'persona-card',
            onclick: () => void signIn(p.id),
          },
          [el('h3', { textContent: p.label }), el('p', { textContent: p.summary })],
        ),
      ),
    ),
  ])
}

function renderSidebar() {
  const lookupInput = el('input', {
    className: 'input',
    type: 'text',
    placeholder: 'Paste run ID to test owner check',
    'aria-label': 'Run ID lookup',
  })

  const lookupForm = el(
    'form',
    {
      className: 'lookup-form',
      onsubmit: (e) => {
        e.preventDefault()
        const id = lookupInput.value.trim()
        if (id) void loadTimeline(id)
      },
    },
    [
      lookupInput,
      el('button', { type: 'submit', className: 'btn', textContent: 'Inspect' }),
    ],
  )

  const list = state.runs.length
    ? el(
        'div',
        { className: 'run-list' },
        state.runs.map((r) => {
          const cov = describeCoverage(r.coverage)
          return el(
            'button',
            {
              type: 'button',
              className: `run-item${r.run === state.selectedRunId ? ' selected' : ''}`,
              onclick: () => void loadTimeline(r.run),
            },
            [
              el('div', { className: 'run-item-title', textContent: r.title }),
              el('div', { className: 'run-item-meta' }, [
                badge(r.status, r.status === 'done' ? 'ok' : r.status === 'abstained' ? 'warn' : 'open'),
                badge(cov.label, cov.tone),
                el('span', { className: 'mono', textContent: `rev ${r.revision}` }),
                r.pendingCount > 0 ? badge(`${r.pendingCount} open`, 'open') : null,
                r.attentionCount > 0 ? badge(`${r.attentionCount} attention`, 'danger') : null,
              ]),
            ],
          )
        }),
      )
    : el('p', { className: 'empty-note', textContent: 'No runs owned by this session.' })

  return el('aside', { className: 'panel sidebar' }, [
    el('div', { className: 'section-header' }, [
      el('h2', { textContent: 'Owned runs' }),
      badge(`${state.runs.length} runs`, 'neutral'),
    ]),
    list,
    el('div', {}, [
      el('p', { className: 'col-label', textContent: 'Direct run lookup (host enforced)' }),
      lookupForm,
    ]),
  ])
}

function renderTurn(turn) {
  const ts = formatUnixMs(turn.at)
  const revLabel =
    turn.revTotal > 1 ? `rev ${turn.revision} (${turn.revSlot}/${turn.revTotal})` : `rev ${turn.revision}`

  const commitCol = el('div', { className: 'turn-col' }, [
    el('h3', { className: 'col-label', textContent: 'Original commit decision' }),
    el('div', { className: 'decision-box' }, [
      el('div', { className: 'turn-header-left' }, [
        badge(turn.disposition.label, turn.disposition.tone),
        el('span', { className: 'mono', textContent: turn.reason }),
      ]),
      el('div', { className: 'decision-meta', textContent: turn.disposition.detail }),
      el('div', {
        className: 'decision-meta mono',
        textContent: `Committed at ${ts.local} (${ts.unixMs})`,
        title: ts.iso,
      }),
    ]),
  ])

  const checksNode = turn.checks.length
    ? el(
        'div',
        { className: 'check-list' },
        turn.checks.map((c) => {
          const exp = formatUnixMs(c.expires)
          return el('div', { className: 'check-row' }, [
            el('div', { className: 'check-row-top' }, [
              el('span', { className: 'check-title' }, [
                c.checker.title,
                c.checker.title !== c.checker.literal
                  ? el('span', { className: 'mono', textContent: ` (${c.checker.literal})` })
                  : null,
              ]),
              badge(c.state.label, c.state.tone),
            ]),
            el('div', { className: 'check-question', textContent: c.checker.question }),
            el('div', {
              className: 'check-meta mono',
              textContent: `state: ${c.state.detail} · attempts: ${c.attempts} · expires: ${exp.local} (${exp.unixMs})`,
              title: exp.iso,
            }),
          ])
        }),
      )
    : el('p', { className: 'empty-note', textContent: 'No checks registered for this commit.' })

  const verdictsNode = turn.verdicts.length
    ? el(
        'div',
        { className: 'verdict-list' },
        turn.verdicts.map((v) => {
          const vTs = formatUnixMs(v.at)
          return el('div', { className: 'verdict-row' }, [
            el('div', { className: 'verdict-row-top' }, [
              el('span', { className: 'check-title', textContent: `${v.meta.kind} verdict` }),
              badge(v.meta.verdict, v.meta.tone),
            ]),
            el('div', {
              className: 'verdict-meta mono',
              textContent: `Observed at ${vTs.local} (${vTs.unixMs})`,
              title: vTs.iso,
            }),
            v.meta.flags.length
              ? el(
                  'div',
                  { className: 'verdict-flags' },
                  v.meta.flags.map((flag) => badge(flag, 'danger')),
                )
              : null,
          ])
        }),
      )
    : el('p', {
        className: 'empty-note',
        textContent: turn.checks.length
          ? 'No independent verdict recorded yet.'
          : 'No independent verdicts.',
      })

  const rightCol = el('div', { className: 'turn-col' }, [
    el('h3', { className: 'col-label', textContent: 'Checks & later independent verdicts' }),
    checksNode,
    el('h4', { className: 'sub-heading', textContent: 'Independent verdicts' }),
    verdictsNode,
  ])

  return el('article', { className: 'turn-card' }, [
    el('div', { className: 'turn-header' }, [
      el('div', { className: 'turn-header-left' }, [
        badge(revLabel, 'neutral', 'mono'),
        badge(`phase: ${turn.phase}`, 'neutral', 'mono'),
        badge(`op: ${turn.operation}`, 'candidate', 'mono'),
      ]),
      el('div', { className: 'turn-header-right' }, [
        el('span', { className: 'mono decision-meta', textContent: `#${turn.index + 1} · ${ts.unixMs}` }),
      ]),
    ]),
    el('div', { className: 'turn-body' }, [commitCol, rightCol]),
  ])
}

function renderTimelineMain() {
  const main = el('section', { className: 'timeline-main' })

  if (state.error) {
    main.append(
      el('div', { className: 'callout tone-danger' }, [
        el('strong', { textContent: 'Access or read error' }),
        el('span', { textContent: state.error }),
      ]),
    )
    return main
  }

  if (!state.timeline) {
    main.append(
      el('div', { className: 'panel' }, [
        el('p', { className: 'empty-note', textContent: 'Select a run from the left rail to inspect its timeline.' }),
      ]),
    )
    return main
  }

  const view = buildTimelineView(state.timeline)
  const lastPollText = state.lastPollAt
    ? `Last polled ${formatUnixMs(state.lastPollAt).local} (${state.lastPollAt} ms)`
    : 'Not yet polled'

  const headerCard = el('div', { className: 'panel' }, [
    el('div', { className: 'run-header-grid' }, [
      el('div', {}, [
        el('div', { className: 'run-id-line' }, [
          el('h2', { className: 'mono', textContent: view.run }),
          badge(`status: ${view.status}`, view.status === 'done' ? 'ok' : 'warn'),
          badge(`rev ${view.revision}`, 'neutral', 'mono'),
          badge(`coverage: ${view.coverage.label}`, view.coverage.tone),
        ]),
        el('p', { className: 'coverage-note', textContent: view.coverage.detail }),
      ]),
    ]),
    el('div', { className: 'poll-bar' }, [
      el('button', {
        type: 'button',
        className: 'btn btn-primary',
        textContent: 'Refresh now',
        onclick: () => void refreshAll(true),
      }),
      el('button', {
        type: 'button',
        className: 'btn',
        textContent: state.polling ? 'Pause polling' : 'Resume polling',
        onclick: () => {
          state.polling = !state.polling
          syncPollTimer()
          render()
        },
      }),
      el('span', {
        textContent: state.polling
          ? `Polling every ${POLL_INTERVAL_MS / 1000}s (active even on completed runs)`
          : 'Polling paused',
      }),
      el('span', { className: 'mono', textContent: lastPollText }),
    ]),
  ])
  main.append(headerCard)

  if (state.pollChange?.changed) {
    main.append(
      el('div', { className: 'callout tone-candidate' }, [
        el('strong', {
          textContent: state.pollChange.delayedVerdictWithoutRevisionChange
            ? `Delayed update arrived without changing revision (rev ${view.revision})`
            : 'Timeline updated since previous poll',
        }),
        el('span', {
          textContent: `+${state.pollChange.newVerdicts} verdict(s), ${state.pollChange.changedChecks} check update(s).`,
        }),
      ]),
    )
  }

  if (view.flags.hasWrongQuestionPattern) {
    main.append(
      el('div', { className: 'callout tone-warn' }, [
        el('strong', { textContent: 'A method can produce the right value for the wrong question.' }),
        el('span', {
          textContent: view.flags.hasSelectionConflict
            ? 'Execution was confirmed, but the independent selection verdict recorded a conflict.'
            : 'Execution was confirmed while check-selection/1 remains open.',
        }),
      ]),
    )
  }

  if (view.flags.hasFinishedWithOpenChecks) {
    main.append(
      el('div', { className: 'callout tone-open' }, [
        el('strong', {
          textContent: `Run is ${view.status}, yet ${view.flags.openChecks} independent check(s) remain open.`,
        }),
        el('span', {
          textContent: 'Keep polling or invalidate the full view even after completion.',
        }),
      ]),
    )
  }

  if (view.flags.hasSuspendedMethod) {
    main.append(
      el('div', { className: 'callout tone-danger' }, [
        el('strong', { textContent: 'Method suspended at grading time' }),
        el('span', { textContent: 'A grading conflict left no passing replacement version active.' }),
      ]),
    )
  }

  if (view.flags.hasStaleVerdict) {
    main.append(
      el('div', { className: 'callout tone-muted' }, [
        el('strong', { textContent: 'Stale verdict present' }),
        el('span', { textContent: 'At least one verdict refers to an older version superseded before grading.' }),
      ]),
    )
  }

  if (!view.turns.length) {
    main.append(
      el('div', { className: 'panel' }, [
        el('p', {
          className: 'empty-note',
          textContent:
            view.coverage.label === 'untracked'
              ? 'No tracked learning turns exist for this legacy run.'
              : 'No events belong to this session owner in this run.',
        }),
      ]),
    )
    return main
  }

  main.append(el('div', { className: 'turn-list' }, view.turns.map(renderTurn)))
  return main
}

function render() {
  renderSessionBar()
  const root = document.getElementById('app-root')
  root.replaceChildren()
  if (!state.session?.authenticated) {
    root.className = 'workspace auth-only'
    root.append(renderAuthGate())
    return
  }
  root.className = 'workspace'
  root.append(renderSidebar(), renderTimelineMain())
}

function syncPollTimer() {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
  if (state.polling) {
    pollTimer = setInterval(() => {
      if (state.session?.authenticated && state.selectedRunId) {
        void refreshAll(true)
      }
    }, POLL_INTERVAL_MS)
  }
}

await refreshAll()
syncPollTimer()
