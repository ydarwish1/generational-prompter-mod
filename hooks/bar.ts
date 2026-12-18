// generational-prompter-mod: the bar's rules, as plain functions with no mods API
// calls, so the tests can check them directly.

import type { GpWord, UltrathinkWindow } from '../types'

/** The button's word: Generational Prompter, which took the Master prompt button's place. */
export const WORD = 'Generational Prompter'

// The colors Claude Code paints the word ultrathink in, one per letter (its
// theme's rainbow_* keys), and the lighter ones its shimmer runs through.
export const RED = '#EB5F57'
export const ORANGE = '#F58B57'
export const YELLOW = '#FAC35F'
export const BLUE = '#82AADC'
export const VIOLET = '#C882B4'
export const RAINBOW = [RED, ORANGE, YELLOW, '#91C882', BLUE, '#9B82C8', VIOLET]
export const SHIMMER = ['#FA9B93', '#FFB989', '#FFE19B', '#B9E6B4', '#B4CDF0', '#C3B4E6', '#E6B4D2']
/** The three expert words' colors: red, yellow, blue from the rainbow. */
export const WORD_COLORS = [RED, YELLOW, BLUE]

/** How long the prompt cache stays warm after the last request. */
export const TTL_MS = 60 * 60 * 1000

export type Level = 'low' | 'medium' | 'high' | 'xhigh' | 'max'
export const LEVELS: readonly Level[] = ['low', 'medium', 'high', 'xhigh', 'max']

const NAMES: Record<string, string> = { five_hour: '5h', seven_day: '7d', spend_limit: 'spend' }
const ORDER: Record<string, number> = { five_hour: 0, seven_day: 1 }

export type Letter = { ch: string; color: string }

/**
 * The word in rainbow letters. Given a frame, a band of lighter letters stands
 * at that point of its run through the word, as the terminal's shimmer does.
 */
export function letters(word: string, frame: number | null): Letter[] {
  const at = frame === null ? null : (frame % (word.length + 4)) - 2
  const pick = (list: readonly string[], i: number): string => list[i % list.length] ?? RED
  return [...word].map((ch, i) => ({
    ch,
    color: at !== null && Math.abs(i - at) <= 1 ? pick(SHIMMER, i) : pick(RAINBOW, i),
  }))
}

/** The level Ultrathink asks for: xhigh, or high on Opus 4.6 and Sonnet 4.6, which have no xhigh. */
export function target(model: string | null): Level {
  return /4[-._]6/.test(model ?? '') ? 'high' : 'xhigh'
}

/**
 * The effort a boosted request runs at, or null where the boost changes
 * nothing: a model with no effort, a numeric budget, or a level already at
 * or above the target. Never lower than what you run.
 */
export function boosted(model: string | null, effort: string | number | null | undefined): Level | null {
  if (effort === undefined || effort === null || typeof effort === 'number') return null
  const want = target(model)
  return LEVELS.indexOf(effort as Level) >= LEVELS.indexOf(want) ? null : want
}

/** What Claude reads beside a boosted message, so it knows the level it runs at. */
export function noteFor(level: string): string {
  return `The person pressed Ultrathink for this message, so Claude Code sends this turn's requests at ${level} effort, and the effort value you see this turn is that level's. Their /effort setting is unchanged.`
}

/** The context window's fill, in whole percent, or null before it is known. */
export function contextPercent(c: { tokens?: number; window: number; percent?: number }): number | null {
  if (typeof c.percent === 'number') return Math.round(c.percent)
  if (c.tokens && c.window > 0) return Math.round((c.tokens / c.window) * 100)
  return null
}

/** The usage windows, 5H first, kept to what the bar draws. */
export function windowsOf(list: readonly UltrathinkWindow[]): UltrathinkWindow[] {
  return list
    .map(w => ({ kind: w.kind, percentUsed: w.percentUsed, resetsAt: w.resetsAt }))
    .sort((a, b) => (ORDER[a.kind] ?? 9) - (ORDER[b.kind] ?? 9))
}

export function nameOf(kind: string): string {
  return NAMES[kind] ?? kind
}

/** How full a meter is (context, a usage window), in its ring's color: blue, yellow from 80%, red from 95%. */
export function usedColor(percent: number): string {
  return percent >= 95 ? RED : percent >= 80 ? YELLOW : BLUE
}

/** What is used of a window, in whole percent. */
export function usedOf(w: UltrathinkWindow): number {
  return Math.max(0, Math.min(100, Math.round(w.percentUsed)))
}

/** The terminal's ring: a circle filled by quarters. */
export function pie(percent: number): string {
  return percent < 13 ? '○' : percent < 38 ? '◔' : percent < 63 ? '◑' : percent < 88 ? '◕' : '●'
}

const RING_R = 7
const RING_LEN = 2 * Math.PI * RING_R

/** The desktop's ring: a track and an arc filled to the percent, drawn once, with no animation. */
export function ringSvg(percent: number, color: string): string {
  const filled = ((RING_LEN * Math.max(0, Math.min(100, percent))) / 100).toFixed(2)
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 18 18">' +
    `<circle cx="9" cy="9" r="${RING_R}" fill="none" stroke="#8a8880" stroke-opacity=".35" stroke-width="2.5"/>` +
    `<circle cx="9" cy="9" r="${RING_R}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round" ` +
    `stroke-dasharray="${filled} ${RING_LEN.toFixed(2)}" transform="rotate(-90 9 9)"/></svg>`
  )
}

/** Text that goes into SVG markup, with its five special characters escaped. */
export function esc(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

// How wide the desktop's system font sets a character, in ems, by kind: a
// rough table, checked against Chrome's own measure, so a chip or a line is
// sized before it is drawn.
const NARROW = new Set([...'ijl.,:;!|\'’'])
const SLIM = new Set([...'ftrI -()/'])
const BROAD = new Set([...'mwMW'])

/** About how many pixels a line of text takes at a font size, semibold when `isBold`. */
export function textWidth(text: string, size: number, isBold = false): number {
  let ems = 0
  for (const ch of text) {
    if (NARROW.has(ch)) ems += 0.25
    else if (SLIM.has(ch)) ems += 0.33
    else if (BROAD.has(ch)) ems += 0.86
    else if (/[A-Z]/.test(ch)) ems += 0.66
    else if (/[0-9]/.test(ch)) ems += 0.6
    else ems += 0.53
  }
  return ems * size * (isBold ? 1.04 : 1)
}

// The desktop look follows the Versed design system (the versed skill,
// reference/studio.md, sections 3 and 5): the one main action of a view is
// filled with the text colour, a box is one thin line, a colour has a job,
// and the spectrum is motion only: it passes while something works and never
// stays on a settled frame. The app draws an Svg with no font file in it, so
// the words use the desktop's system font.
const SYS = '-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",system-ui,sans-serif'
const INK = '#131312'
const PAPER = '#edece7'
const TEXT2 = '#b0aea6'
const TEXT3 = '#8e8c84'
/** The Versed kit's five-colour sweep, shown only while the button works. */
export const SPECTRUM = ['#00aaff', '#e1e1fe', '#ffcb5c', '#ff4400', '#f384ff']
/** One hue per expert word (steps 12, 5 and 23 of the kit's vivid ramp), shown only on the hovered word. */
export const WORD_HUES = ['#2be5a9', '#f9901e', '#f823f0']

/** System-font width at 13px medium: the rough table above runs about 8% narrow there (measured in Chrome, 2026-12-18). */
const mediumWidth = (text: string, size: number): number => textWidth(text, size) * 1.08

/** The desktop's key caps at rest, and while their button works. */
export type CapLook = 'rest' | 'on'

/** The line icons a cap or the lesson row carries: Lucide's, on the 24 grid, as the Versed kit draws them. */
export type CapIcon = 'wand' | 'undo' | 'redo'
const ICONS: Record<CapIcon | 'book', string> = {
  wand:
    '<path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72"/>' +
    '<path d="m14 7 3 3"/><path d="M5 6v4"/><path d="M19 14v4"/><path d="M10 2v2"/><path d="M7 8H3"/><path d="M21 16h-4"/><path d="M11 3H9"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5A5.5 5.5 0 0 0 9.5 20H13"/>',
  book:
    '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20"/>' +
    '<path d="m8 13 4-7 4 7"/><path d="M9.1 11h5.7"/>',
}
const icon = (name: CapIcon | 'book', x: number, y: number, size: number, stroke: string): string =>
  `<g transform="translate(${x} ${y}) scale(${size / 24})" fill="none" stroke="${stroke}" stroke-width="1.9" ` +
  `stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</g>`

/** A cap: its word, its icon, its word's measured width, and plain (a thin outline) or the main action (filled). */
export type CapSpec = { word: string; icon: CapIcon; wordW: number; isPlain?: boolean }

// The words' widths as the desktop's system font sets them at 13px medium,
// measured in Chrome on 2026-12-18 (140.3, 81.7 and 88.9; Chrome measured
// Master prompt as the desktop app did on 2026-11-23), pinned with textLength
// so a cap always fits its word.
export const GP_CAP: CapSpec = { word: WORD, icon: 'wand', wordW: 141 }
export const ORIGINAL_CAP: CapSpec = { word: 'Original draft', icon: 'undo', wordW: 82, isPlain: true }
export const EXPERT_CAP: CapSpec = { word: 'Expert prompt', icon: 'redo', wordW: 89, isPlain: true }

export const CAP_H = 28
/** A cap's width: 9px in, a 16px icon, a 7px gap, the word, 12px after. */
export const capW = (spec: CapSpec): number => 9 + 16 + 7 + spec.wordW + 12

/** How wide the spectrum band is that passes over the cap while it works. */
const BAND = 96

/**
 * A desktop cap as one SVG. The main action is filled with the text colour,
 * with ink letters and a wand; while on, the spectrum passes across it and
 * leaves it ink. A plain cap is one thin line with grey letters. The
 * animation is the SVG's own CSS, so nothing redraws.
 */
export function capSvg(spec: CapSpec, look: CapLook): string {
  const w = capW(spec)
  const open = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${CAP_H}" viewBox="0 0 ${w} ${CAP_H}">`
  const word = (fill: string): string =>
    `<text x="32" y="18.5" textLength="${spec.wordW}" lengthAdjust="spacing" fill="${fill}">${esc(spec.word)}</text>`
  const text = `text{font-family:${SYS};font-size:13px;font-weight:500}`
  if (spec.isPlain) {
    return (
      `${open}<style>${text}</style>` +
      `<rect x=".5" y=".5" width="${w - 1}" height="${CAP_H - 1}" rx="6" fill="none" stroke="#ffffff" stroke-opacity=".16"/>` +
      icon(spec.icon, 9, 6, 16, TEXT2) +
      word(TEXT2) +
      '</svg>'
    )
  }
  const isOn = look === 'on'
  const pass = isOn
    ? `@keyframes pass{from{transform:translateX(-${BAND}px)}to{transform:translateX(${w}px)}}` +
      '.band{animation:pass 1.4s linear infinite}' +
      '@media (prefers-reduced-motion:reduce){.band{animation:none;opacity:0}.cap{fill:#c9c8c2}}'
    : ''
  const stops =
    `<stop offset="0" stop-color="${PAPER}" stop-opacity="0"/>` +
    SPECTRUM.map((c, i) => `<stop offset="${(0.18 + i * 0.16).toFixed(2)}" stop-color="${c}"/>`).join('') +
    `<stop offset="1" stop-color="${PAPER}" stop-opacity="0"/>`
  return (
    `${open}<style>${text}${pass}</style>` +
    (isOn
      ? `<defs><clipPath id="k"><rect width="${w}" height="${CAP_H}" rx="6"/></clipPath>` +
        `<linearGradient id="sp" x1="0" y1="0" x2="1" y2="0">${stops}</linearGradient></defs>`
      : '') +
    `<rect class="cap" width="${w}" height="${CAP_H}" rx="6" fill="${PAPER}"/>` +
    (isOn
      ? `<g clip-path="url(#k)"><rect class="band" width="${BAND}" height="${CAP_H}" fill="url(#sp)" opacity=".9"/></g>`
      : '') +
    icon(spec.icon, 9, 6, 16, INK) +
    word(INK) +
    '</svg>'
  )
}

/** The most characters a word or a meaning keeps in the bar; longer ones end in an ellipsis. */
const TERM_MAX = 32
const MEANING_MAX = 96

const clip = (text: string, max: number): string => {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat
}

/** The label before the chips. */
export const LESSON_LABEL = 'Expert words'
/** The line under the chips until a word is hovered. */
export const LESSON_HINT = 'Hover a word to see what it means.'

/** The label's and the hint's widths in the system font (12px medium, 12px regular), measured in Chrome on 2026-12-18. */
const LABEL_W = 77
const HINT_W = 199

/**
 * The desktop's row of expert words as one SVG, drawn in a sandboxed frame so
 * CSS hover works: a book icon and the label, a thin-line chip per word and,
 * under them, one line that shows the hovered word's meaning (a hint until
 * then). The hovered word takes its own hue on a tint, as the open tab does in
 * the Versed menu. No script: the hover is CSS.
 */
export function lessonSvg(words: readonly GpWord[]): { source: string; width: number; height: number } {
  const height = 52
  let x = 19 + LABEL_W + 14
  const chips: string[] = []
  const lines: string[] = []
  const hovers: string[] = []
  let widest = HINT_W
  words.slice(0, 3).forEach((wd, i) => {
    const term = clip(wd.term, TERM_MAX)
    const meaning = clip(wd.meaning, MEANING_MAX)
    const hue = WORD_HUES[i] ?? WORD_HUES[0]
    const tw = Math.ceil(mediumWidth(term, 13))
    const cw = tw + 20
    chips.push(
      `<g class="c c${i}"><rect x="${x + 0.5}" y="2.5" width="${cw - 1}" height="23" rx="6"/>` +
        `<text class="t" x="${x + 10}" y="18.5" textLength="${tw}" lengthAdjust="spacing">${esc(term)}</text></g>`,
    )
    x += cw + 6
    lines.push(
      `<text class="m m${i}" x="0" y="46"><tspan font-weight="600" fill="${hue}">${esc(term)}</tspan>` +
        `<tspan dx="3" fill="${TEXT2}"> ${esc(meaning)}</tspan></text>`,
    )
    hovers.push(
      `.c${i}:hover rect{fill:${hue};fill-opacity:.12;stroke:${hue};stroke-opacity:.45}` +
        `.c${i}:hover .t{fill:${hue}}.c${i}:hover~.m${i}{visibility:visible}`,
    )
    widest = Math.max(widest, textWidth(`${term} `, 12, true) * 1.08 + 3 + mediumWidth(meaning, 12))
  })
  const width = Math.ceil(Math.max(x - 6, widest + 8))
  const source =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<style>text{font-family:${SYS}}` +
    `.lb{font-size:12px;font-weight:500;fill:${TEXT3}}.t{font-size:13px;font-weight:500;fill:${PAPER}}` +
    '.c rect{fill:transparent;stroke:#ffffff;stroke-opacity:.14}.c{cursor:default}' +
    `.m,.h{font-size:12px}.h{fill:${TEXT3}}.m{visibility:hidden}.c:hover~.h{visibility:hidden}` +
    `${hovers.join('')}</style>` +
    icon('book', 0, 7, 14, TEXT3) +
    `<text class="lb" x="19" y="18.5" textLength="${LABEL_W}" lengthAdjust="spacing">${esc(LESSON_LABEL)}</text>` +
    chips.join('') +
    `<text class="h" x="0" y="46">${esc(LESSON_HINT)}</text>` +
    lines.join('') +
    '</svg>'
  return { source, width, height }
}

/** What the lesson row says to a reader that cannot see it: each word and its meaning. */
export function lessonAlt(words: readonly GpWord[]): string {
  return `${LESSON_LABEL}: ${words.map(w => `${w.term}, ${w.meaning}`).join('; ')}`
}

/** A SKILL.md's instructions: the file with its frontmatter block taken off. */
export function skillBody(md: string): string {
  return md.replace(/^﻿?---\r?\n[\s\S]*?\r?\n---\r?\n/, '').trim()
}

/**
 * What the Generational Prompter button asks Claude: run pstack's reframe,
 * then its sharpen, on the draft, and answer with three expert words and the
 * expert prompt alone. The model has no tools, so reframe's links are left out.
 */
export function gpAsk(reframe: string, sharpen: string, draft: string): string {
  return [
    'The person pressed the Generational Prompter button on the draft in their prompt box. They know what they want but',
    'not the words for it. Turn the draft into an expert prompt with two skills from pstack by Lauren Tan (poteto), in this',
    'order: reframe, then sharpen. Do both skills in your head; write out neither.',
    '',
    '1. Reframe: find the expert words for what they are building, and the words neighboring fields use for the same',
    '   problem. You have no tools and cannot open a link, so skip its links and citations entirely: name no paper,',
    '   project or URL.',
    '2. Sharpen: make the reframed task deeper, not bigger: what a top professional would do that the draft does not ask',
    '   for, the rawest material they would start from, the methods and tools they would use, and what other than the',
    '   agent would show the result is right.',
    "3. Write the expert prompt: their task in the expert words, with sharpen's depth, the way they would type it to a",
    '   coding agent. Keep their goal. You see the draft alone, not their chat or files: never invent a fact about their',
    '   project, a file, a tool or a result. Leave choices only they can make to them. Stop at the prompt; do none of the',
    '   work. Keep it tight: under 180 words, plain sentences, no headings, no lists longer than four items.',
    '',
    'Then pick the 3 expert words from reframe that teach this person the most: the words they were reaching for. Give',
    'each a meaning of at most 12 plain words.',
    '',
    'Reply in exactly this form and nothing else:',
    '<words>',
    'word | meaning',
    'word | meaning',
    'word | meaning',
    '</words>',
    '<prompt>',
    'the expert prompt',
    '</prompt>',
    '',
    '<skill name="reframe" from="pstack by Lauren Tan, MIT">',
    reframe,
    '</skill>',
    '',
    '<skill name="sharpen" from="pstack by Lauren Tan, MIT">',
    sharpen,
    '</skill>',
    '',
    '<draft>',
    draft,
    '</draft>',
  ].join('\n')
}

/** The prompt out of Claude's reply: the last fenced block when it wrote one, else the whole reply, trimmed. */
export function cleanReply(text: string): string {
  const blocks = [...text.matchAll(/```[^\n]*\n([\s\S]*?)\n?```/g)]
  const last = blocks.length > 0 ? blocks[blocks.length - 1]?.[1] : undefined
  return (last ?? text).trim()
}

/**
 * The expert prompt and its three words out of Claude's reply. The prompt is
 * what <prompt> holds, else the reply with any <words> block taken out; the
 * words are the `word | meaning` lines <words> holds, at most three.
 */
export function parseReply(text: string): { prompt: string; words: GpWord[] } {
  const wordsBlock = /<words>([\s\S]*?)<\/words>/i.exec(text)?.[1] ?? ''
  const words = wordsBlock
    .split('\n')
    .map(line => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, ''))
    .map(line => {
      const cut = line.indexOf('|')
      return cut < 0 ? null : { term: line.slice(0, cut).trim(), meaning: line.slice(cut + 1).trim() }
    })
    .filter((w): w is GpWord => w !== null && w.term.length > 0 && w.meaning.length > 0)
    .slice(0, 3)
  const tagged = /<prompt>([\s\S]*?)(?:<\/prompt>|$)/i.exec(text)?.[1]
  const rest = tagged ?? text.replace(/<words>[\s\S]*?<\/words>/gi, '')
  return { prompt: cleanReply(rest), words }
}

/** A span of time, short: 45m, 3h 10m, 2d 4h. */
export function span(ms: number): string {
  const mins = Math.max(0, Math.round(ms / 60000))
  if (mins < 60) return `${mins}m`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ${mins % 60}m`
  return `${Math.floor(hours / 24)}d ${hours % 24}h`
}

/**
 * The prompt cache: warm with the minutes left, or cold with how long it has
 * been idle, and the share of the hour left; null before the first request.
 */
export function cacheOf(lastAt: number, now: number): { isWarm: boolean; text: string; percentLeft: number } | null {
  if (lastAt <= 0) return null
  const idle = Math.max(0, now - lastAt)
  return idle < TTL_MS
    ? {
        isWarm: true,
        text: `warm ${Math.max(1, Math.ceil((TTL_MS - idle) / 60000))}m`,
        percentLeft: Math.round(((TTL_MS - idle) / TTL_MS) * 100),
      }
    : { isWarm: false, text: `cold ${span(idle)}`, percentLeft: 0 }
}
