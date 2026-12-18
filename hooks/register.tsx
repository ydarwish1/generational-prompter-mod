// generational-prompter-mod: one bar above the prompt with the context window,
// the 5-hour and 7-day limits, the prompt cache, a Generational Prompter button
// in the rainbow letters Claude Code paints the word ultrathink in, and a
// Compact button.
//
// Generational Prompter takes what you have typed in the prompt box and turns it
// into an expert prompt with two skills from pstack by Lauren Tan (poteto, MIT):
// reframe (the expert words for what you mean) and then sharpen (what a top
// professional would do). The skills ship inside this mod (pstack/), so it
// works on a Mac without pstack. Claude Opus 5.5 writes it, every time, at
// medium effort, from the draft alone (no chat history, no tools, so reframe's
// links are left out). Only the expert prompt goes in the box.
//
// After a rewrite a second row shows the 3 expert words the draft taught (hover
// one for its meaning) and an Original draft button that puts your draft back
// (press it again for the expert prompt). The row goes when you send.
//
// /ultra still runs your next message (or, while Claude works, the rest of this
// turn) at xhigh: only that turn's main requests change, your /effort setting
// stays, a level at or above xhigh stays, subagents keep theirs, and Opus 4.6 and
// Sonnet 4.6, which have no xhigh, get high. A boosted message also tells Claude
// the level it runs at, so it answers truly when asked.
//
// The terminal draws the meters as circle glyphs and the buttons as Buttons
// (0 presses Generational Prompter once the bar has the focus, 8 swaps the
// draft back, 9 compacts). The desktop draws each meter as a ring and each
// button as a key cap: a picture (capSvg) with a Client over it for the click
// (press-client.tsx).
//
// The bar itself makes no model calls; only a press of Generational Prompter does.

import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { GpLesson, UltrathinkMeters, UltrathinkState } from '../types'
import {
  BLUE, CAP_H, EXPERT_CAP, GP_CAP, LESSON_HINT, LESSON_LABEL, ORANGE, ORIGINAL_CAP, WORD, WORD_COLORS,
  boosted, cacheOf, capSvg, capW, contextPercent, gpAsk, lessonAlt, lessonSvg, letters, nameOf, noteFor, parseReply,
  pie, ringSvg, skillBody, target, usedColor, usedOf, windowsOf,
} from './bar'
import type { PressProps } from './press-client'

const IDLE: UltrathinkState = { armed: false, pending: false, boostTurn: null, currentTurn: null, effort: null, model: null }

const meters = atom({ plugin: 'generational-prompter-mod', key: 'meters' } as const, { context: null, windows: [] } as UltrathinkMeters)
const lastAt = atom({ plugin: 'generational-prompter-mod', key: 'lastAt' } as const, 0)
const ultra = atom({ plugin: 'generational-prompter-mod', key: 'ultra' } as const, IDLE)
const isCompacting = atom({ plugin: 'generational-prompter-mod', key: 'isCompacting' } as const, false)
const isRewriting = atom({ plugin: 'generational-prompter-mod', key: 'isRewriting' } as const, false)
const lesson = atom({ plugin: 'generational-prompter-mod', key: 'lesson' } as const, null as GpLesson | null)

/** From this full, the Compact button becomes the main action. */
const COMPACT_NUDGE = 70

/** How often the bar redraws, so the cache countdown stays current. */
const TICK_MS = 30_000
/** How fast the shimmer runs through the word while the expert prompt is written. */
const SHIMMER_MS = 120
/** Under this many columns the buttons get a row of their own. */
const WIDE = 110
/** Who writes every expert prompt, whatever model the session runs: Claude Opus 5.5 at medium effort. */
const GP_MODEL = 'claude-opus-5-5'
const GP_EFFORT = 'medium'
/** The most the reply may run to, in tokens, its thinking included. */
const GP_MAX_TOKENS = 16000
/** How long a rewrite may take before it gives up and leaves the draft. */
const GP_TIMEOUT_MS = 180_000

let shimmer: Timer | null = null
let frame = 0
// The terminal's shimmer redraws the bar; the desktop's runs inside its SVG.
let drawsTerminal = false

/** Runs the terminal's shimmer while the expert prompt is written, and stops it after. */
function syncShimmer($: EngineInterface, isOn: boolean): void {
  if (isOn && drawsTerminal && shimmer === null) {
    shimmer = $.clock.every(SHIMMER_MS, () => {
      frame += 1
      $.ui.invalidate('ui.render')
    })
  } else if (!isOn && shimmer !== null) {
    shimmer.cancel()
    shimmer = null
    frame = 0
  }
}

async function pull($: EngineInterface): Promise<void> {
  const u = await $.session.usage()
  await update($, meters, () => ({ context: contextPercent(u.context), windows: windowsOf(u.rateLimits) }))
}

// Compact runs Claude Code's own /compact, so its usual progress and result show.
// Work a press starts ends with the press and would cancel the compaction, so a
// timer runs it in a dispatch of its own that lasts until the compaction ends.
function compact($: EngineInterface): void {
  void update($, isCompacting, () => true)
  $.clock.after(1, () =>
    $.command
      .run({ command: 'compact' })
      .catch((error: unknown) => $.ui.toast(`Compacting failed: ${error instanceof Error ? error.message : String(error)}`))
      .finally(() => update($, isCompacting, () => false)),
  )
}

/** pstack's reframe and sharpen instructions, from the copies this mod ships. */
async function readPstack($: EngineInterface): Promise<{ reframe: string; sharpen: string } | null> {
  try {
    const reframe = skillBody(await $.fs.read(`${$.plugin.root}/pstack/reframe/SKILL.md`))
    const sharpen = skillBody(await $.fs.read(`${$.plugin.root}/pstack/sharpen/SKILL.md`))
    return reframe && sharpen ? { reframe, sharpen } : null
  } catch {
    return null
  }
}

/** The last press's steps, one line each, in the mod's folder (overwritten by the next press). */
const TRACE_FILE = '.generational-prompter.log'

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error))

// What a press of Generational Prompter does: rewrite the draft with reframe
// and sharpen, put the expert prompt in the box, and keep the draft and the
// expert words for the second row. The draft stays as it is when there is none,
// when the rewrite fails, or when you changed it while Claude wrote. Each step
// goes to TRACE_FILE, with the seconds the press took, so a press can be read back.
async function generate($: EngineInterface): Promise<void> {
  if (await read($, isRewriting)) {
    await $.ui.toast('Still writing your expert prompt.')
    return
  }
  // The cap lights up at once, before anything slow runs.
  await update($, isRewriting, () => true)
  syncShimmer($, true)
  const startedAt = await $.clock.now()
  const lines: string[] = []
  const note = async (line: string): Promise<void> => {
    lines.push(`${new Date(await $.clock.now()).toISOString()} ${line}`)
    await $.fs.write(`${$.plugin.root}/${TRACE_FILE}`, lines.join('\n') + '\n').catch(() => undefined)
  }
  const say = async (text: string): Promise<void> => {
    await note(`toast: ${text}`)
    await $.ui.toast(text)
  }
  try {
    await note('press')
    const { text: draft } = await $.prompt.read()
    await note(`draft: ${draft.length} chars`)
    if (!draft.trim()) {
      await say('Type what you want first, then press Generational Prompter.')
      return
    }
    const skills = await readPstack($)
    await note(skills ? 'skills: pstack reframe + sharpen' : 'skills: missing')
    if (!skills) {
      await say('Generational Prompter is missing its pstack skills (pstack/ in the mod folder).')
      return
    }
    await $.ui.toast('Writing your expert prompt…')
    await note(`ask: ${GP_MODEL} at ${GP_EFFORT}`)
    const reply = await $.model.complete({
      model: GP_MODEL,
      effort: GP_EFFORT,
      prompt: gpAsk(skills.reframe, skills.sharpen, draft),
      maxTokens: GP_MAX_TOKENS,
      timeoutMs: GP_TIMEOUT_MS,
    })
    await note(`answer: ${reply.isAnswered ? `${reply.text.length} chars` : reply.reason}`)
    if (!reply.isAnswered) {
      await say(`Generational Prompter failed (${reply.reason}). Your draft is unchanged.`)
      return
    }
    const { prompt, words } = parseReply(reply.text)
    await note(`words: ${words.map(w => w.term).join(', ') || 'none'}`)
    if (!prompt) {
      await say('The expert prompt came back empty. Your draft is unchanged.')
      return
    }
    if ((await $.prompt.read()).text !== draft) {
      await say('You changed the draft while Claude wrote, so it stays as you left it.')
      return
    }
    const filled = await $.prompt.fill({ text: prompt, mode: 'replace' })
    await note(`fill: ${filled.isFilled ? 'filled' : `not filled (${filled.refusal ?? 'no reason'})`}`)
    await note(`seconds: ${((await $.clock.now()) - startedAt) / 1000}`)
    if (!filled.isFilled) {
      await say('The expert prompt could not go in the box.')
      return
    }
    await update($, lesson, () => ({ draft, prompt, words, isShowingDraft: false }))
    await say(
      words.length > 0
        ? 'Your expert prompt is in the box. Hover the expert words to learn them.'
        : 'Your expert prompt is in the box. Read it, then send.',
    )
  } catch (error) {
    await say(`Generational Prompter failed: ${errorText(error)}`)
  } finally {
    await update($, isRewriting, () => false)
    syncShimmer($, false)
  }
}

// What a press of Original draft (or, after it, Expert prompt) does: swap the
// box between your draft and the expert prompt. What the box holds when you
// press is kept as the side you leave, so an edit you made is never lost.
async function swap($: EngineInterface): Promise<void> {
  const l = await read($, lesson)
  if (!l || (await read($, isRewriting))) return
  const { text: current } = await $.prompt.read()
  const next = l.isShowingDraft ? l.prompt : l.draft
  const filled = await $.prompt.fill({ text: next, mode: 'replace' })
  if (!filled.isFilled) {
    await $.ui.toast('The prompt box could not be changed.')
    return
  }
  await update($, lesson, s =>
    s === null
      ? s
      : s.isShowingDraft
        ? { ...s, draft: current, isShowingDraft: false }
        : { ...s, prompt: current, isShowingDraft: true },
  )
}

// Work a press starts ends with the press, and a rewrite takes a while, so a
// timer runs it in a dispatch of its own, as Compact does.
function startGenerate($: EngineInterface): void {
  $.clock.after(1, () => generate($).catch((error: unknown) => $.ui.toast(`Generational Prompter failed: ${errorText(error)}`)))
}

function startSwap($: EngineInterface): void {
  $.clock.after(1, () => swap($).catch((error: unknown) => $.ui.toast(`Swap failed: ${errorText(error)}`)))
}

// What /ultra does: while a turn runs, raise (or lower) the rest of it;
// otherwise arm (or disarm) the next message. Returns a line saying so.
async function press($: EngineInterface, working: boolean): Promise<string> {
  let said = ''
  await update($, ultra, u => {
    if (working && u.currentTurn !== null) {
      if (u.boostTurn === u.currentTurn) {
        said = 'Ultrathink off: the rest of this turn goes back to your level.'
        return { ...u, boostTurn: null }
      }
      said = 'Ultrathink on: the rest of this turn runs at xhigh.'
      return { ...u, boostTurn: u.currentTurn }
    }
    said = u.armed ? 'Ultrathink off for your next message.' : 'Ultrathink on: your next message runs at xhigh.'
    return { ...u, armed: !u.armed }
  })
  return said
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    try {
      await $.command.register({
        name: 'ultra',
        description: 'Ultrathink: run your next message (or, while Claude works, the rest of this turn) at xhigh effort',
        immediate: true,
      })
    } catch {
      // The name is taken; the button still works.
    }
    const result = await next(e)
    await pull($).catch(() => undefined)
    $.clock.every(TICK_MS, () => $.ui.invalidate('ui.render'))
    // A reload drops a rewrite under way, so the button starts at rest.
    await update($, isRewriting, () => false)
    return result
  })

  on('session.measure', async ($, e, next) => {
    const hasContext = e.changed.includes('context')
    const hasLimits = e.changed.includes('rateLimits')
    if (hasContext || hasLimits) {
      await update($, meters, m => ({
        context: hasContext ? (contextPercent(e.context) ?? m.context) : m.context,
        windows: hasLimits ? windowsOf(e.rateLimits) : m.windows,
      }))
    }
    return next(e)
  })

  // A message you send ends the lesson row. An armed message carries the boost
  // to its turn, and a note so Claude knows it.
  on('prompt.submit', async ($, e, next) => {
    if (e.command || e.isMeta || !e.text.trim()) {
      return next(e)
    }
    if ((await read($, lesson)) !== null) {
      await update($, lesson, () => null)
    }
    const s = await read($, ultra)
    if (!s.armed) {
      return next(e)
    }
    await update($, ultra, u =>
      e.turnId ? { ...u, armed: false, boostTurn: e.turnId } : { ...u, armed: false, pending: true },
    )
    const level = s.effort === null ? target(s.model) : boosted(s.model, s.effort)
    return next(level ? { ...e, context: [...(e.context ?? []), noteFor(level)] } : e)
  }).catch(($, e, next) => next(e)) // never hold up a prompt

  on('turn.start', async ($, e, next) => {
    if (!e.agentId) {
      await update($, ultra, u => ({
        ...u,
        currentTurn: e.turnId,
        pending: false,
        boostTurn: u.pending ? e.turnId : u.boostTurn,
      }))
    }
    return next(e)
  })

  on('turn.step', async function* ($, e, next) {
    if (e.agentId) {
      return yield* next(e)
    }
    const now = await $.clock.now()
    await update($, lastAt, () => now)
    const s = await update($, ultra, u => ({
      ...u,
      currentTurn: e.turnId,
      effort: typeof e.effort === 'string' ? e.effort : u.effort,
      model: e.model,
    }))
    if (s.boostTurn === e.turnId) {
      const effort = boosted(e.model, e.effort)
      if (effort) {
        return yield* next({ ...e, effort })
      }
    }
    return yield* next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (!e.agentId) {
      await update($, ultra, u => ({
        ...u,
        boostTurn: u.boostTurn === e.turnId ? null : u.boostTurn,
        currentTurn: u.currentTurn === e.turnId ? null : u.currentTurn,
      }))
      await pull($).catch(() => undefined)
    }
    return next(e)
  })

  on('command.run', { command: 'ultra' }, async $ => {
    const s = await read($, ultra)
    await $.ui.toast(await press($, s.currentTurn !== null))
    return {}
  })

  // A click on one of the desktop's caps (press-client.tsx), told apart by its key.
  on('ui.message', async ($, e, next) => {
    const data = e.data as { press?: unknown } | null
    if (!data || data.press !== true) {
      return next(e)
    }
    if (e.element === 'generational-prompter') {
      startGenerate($)
      return {}
    }
    if (e.element === 'gp-restore') {
      startSwap($)
      return {}
    }
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) {
      return next(e)
    }
    const ui = $.ui.resolve(e)
    const { Box, Button, Text } = ui
    const desktop = e.surface === 'desktop' && 'Svg' in ui && 'Client' in ui ? ui : null
    if (e.surface === 'terminal') drawsTerminal = true
    const m = await read($, meters)
    const cache = cacheOf(await read($, lastAt), await $.clock.now())
    const isWide = (e.props.bodyColumns || 80) >= WIDE

    // A meter: its ring (an Svg on the desktop, a circle glyph in the terminal), its figure, its name.
    const meter = (key: string, percent: number, color: string, value: string, name: string) => (
      <Box key={key} flexDirection="row" flexShrink={0} alignItems="center" marginRight={2}>
        {desktop ? (
          <desktop.Svg source={ringSvg(percent, color)} alt={`${name} ${value}`} width={18} height={18} />
        ) : (
          <Text color={color}>{pie(percent)}</Text>
        )}
        <Text bold>{` ${value}`}</Text>
        <Text dimColor>{` ${name}`}</Text>
      </Box>
    )
    const meterRow = [
      m.context !== null ? meter('context', m.context, usedColor(m.context), `${m.context}%`, 'context') : null,
      ...m.windows.map(w => meter(`w-${w.kind}`, usedOf(w), usedColor(usedOf(w)), `${usedOf(w)}%`, nameOf(w.kind))),
      cache ? meter('cache', cache.percentLeft, cache.isWarm ? ORANGE : BLUE, cache.text, 'cache') : null,
    ].filter(part => part !== null)

    // Compact hides while a turn runs (it would cut the turn's own context) and while one runs.
    const compactPart =
      !e.props.isWorking && !(await read($, isCompacting)) ? (
        (m.context ?? 0) >= COMPACT_NUDGE ? (
          <Button key="compact" label="Compact now" hotkey="9" plain variant="primary" onPress={() => compact($)} />
        ) : (
          <Button key="compact" label="Compact" hotkey="9" plain dimColor onPress={() => compact($)} />
        )
      ) : null

    // While the expert prompt is written, the word shimmers.
    const gpProps: PressProps = { isOn: await read($, isRewriting) }
    const word = letters(WORD, gpProps.isOn ? frame : null)
    // The desktop's key cap: its picture, and the Client that takes the click, laid over it.
    const gpPart = desktop ? (
      <Box key="generational-prompter-cap" position="relative" flexShrink={0}>
        <desktop.Svg source={capSvg(GP_CAP, gpProps.isOn ? 'on' : 'rest')} alt={WORD} width={capW(GP_CAP)} height={CAP_H} />
        <Box position="absolute" top={0} left={0} width="100%" height="100%">
          <desktop.Client key="generational-prompter" module="./press-client.tsx" props={gpProps} width="100%" height="100%" />
        </Box>
      </Box>
    ) : (
      <Box key="gp" flexDirection="row" flexShrink={0}>
        <Button key="generational-prompter" label={WORD} hotkey="0" plain onPress={() => startGenerate($)}>
          <Text color={ORANGE}>{'✦ '}</Text>
          {word.map((l, i) => (
            <Text key={`l${i}`} color={l.color} bold>
              {l.ch}
            </Text>
          ))}
        </Button>
      </Box>
    )

    const buttons = (
      <Box key="buttons" flexDirection="row" flexShrink={0} alignItems="center" columnGap={2}>
        {gpPart}
        {compactPart}
      </Box>
    )
    const meterBox = (
      <Box key="meters" flexDirection="row" flexWrap="wrap" flexShrink={1} alignItems="center">
        {meterRow}
      </Box>
    )
    // One row: the meters, then the buttons at the right. A narrow terminal stacks them.
    const mainRow =
      desktop || isWide ? (
        <Box key="main" flexDirection="row" paddingX={1} alignItems="center">
          {meterBox}
          <Box key="grow" flexGrow={1} />
          {buttons}
        </Box>
      ) : (
        <Box key="main" flexDirection="column" paddingX={1}>
          {meterRow.length > 0 ? meterBox : null}
          {buttons}
        </Box>
      )

    // After a rewrite: the expert words it taught, and the button that swaps the draft back.
    const l = await read($, lesson)
    const restoreLabel = l?.isShowingDraft ? EXPERT_CAP.word : ORIGINAL_CAP.word
    let lessonRow = null
    if (l && desktop) {
      const shown = lessonSvg(l.words)
      const restoreCap = l.isShowingDraft ? EXPERT_CAP : ORIGINAL_CAP
      lessonRow = (
        <Box key="lesson" flexDirection="row" paddingX={1} alignItems="center">
          {l.words.length > 0 ? (
            <desktop.Svg source={shown.source} alt={lessonAlt(l.words)} width={shown.width} height={shown.height} isInteractive />
          ) : null}
          <Box key="lesson-grow" flexGrow={1} />
          <Box key="gp-restore-cap" position="relative" flexShrink={0}>
            <desktop.Svg source={capSvg(restoreCap, 'rest')} alt={restoreLabel} width={capW(restoreCap)} height={CAP_H} />
            <Box position="absolute" top={0} left={0} width="100%" height="100%">
              <desktop.Client key="gp-restore" module="./press-client.tsx" props={{ isOn: false }} width="100%" height="100%" />
            </Box>
          </Box>
        </Box>
      )
    } else if (l) {
      // The terminal: the words in color; hovering one shows its meaning on the line
      // under them, over the hint, which the meaning is padded to cover.
      lessonRow = (
        <Box key="lesson" flexDirection="column" paddingX={1}>
          <Box key="lesson-words" flexDirection="row" alignItems="center">
            <Text dimColor>{`${LESSON_LABEL}: `}</Text>
            {l.words.map((w, i) => (
              <Box key={`gp-word-${i}`} flexShrink={0} marginRight={2} hover={{ scope: `gp-word-${i}` }}>
                <Text color={WORD_COLORS[i] ?? BLUE} bold hover={{ scope: `gp-word-${i}`, underline: true }}>
                  {w.term}
                </Text>
              </Box>
            ))}
            <Box key="lesson-grow" flexGrow={1} />
            <Button key="gp-restore" label={restoreLabel} hotkey="8" plain dimColor onPress={() => startSwap($)} />
          </Box>
          {l.words.length > 0 ? (
            <Box key="lesson-meanings" position="relative" height={1}>
              <Text dimColor>{LESSON_HINT}</Text>
              {l.words.map((w, i) => (
                <Box
                  key={`gp-meaning-${i}`}
                  position="absolute"
                  top={0}
                  left={0}
                  display="none"
                  hover={{ scope: `gp-word-${i}`, display: 'flex' }}
                >
                  <Text color={WORD_COLORS[i] ?? BLUE} bold>
                    {w.term}
                  </Text>
                  <Text>{`: ${w.meaning}`.padEnd(LESSON_HINT.length - w.term.length)}</Text>
                </Box>
              ))}
            </Box>
          ) : null}
        </Box>
      )
    }

    const mine = lessonRow ? (
      <Box flexDirection="column">
        {mainRow}
        {lessonRow}
      </Box>
    ) : (
      mainRow
    )
    const theirs = await next(e)
    return theirs ? (
      <Box flexDirection="column">
        {mine}
        {theirs}
      </Box>
    ) : (
      mine
    )
  })
}
