/** One usage window: `five_hour`, `seven_day`, a gateway's `spend_limit`. */
export type UltrathinkWindow = { kind: string; percentUsed: number; resetsAt?: string }

/** What the bar's meters show: how full the context is, and each usage window. */
export type UltrathinkMeters = { context: number | null; windows: UltrathinkWindow[] }

/** The Ultrathink boost's state (/ultra), and the level the last main request asked for. */
export type UltrathinkState = {
  /** Pressed before sending: the next message you send gets the boost. */
  armed: boolean
  /** That message was sent; the turn it starts gets the boost. */
  pending: boolean
  /** The main-loop turn running boosted, by its turnId. */
  boostTurn: string | null
  /** The main-loop turn in progress, by its turnId. */
  currentTurn: string | null
  /** The effort the last main request was asked at, before any boost. */
  effort: string | null
  /** The model of the last main request. */
  model: string | null
}

/** One expert word the draft taught, and what it means in a dozen plain words. */
export type GpWord = { term: string; meaning: string }

/** The last rewrite: both texts, so one click swaps them, and the words it taught. */
export type GpLesson = {
  /** What you had typed before the press. */
  draft: string
  /** The expert prompt Claude wrote from it. */
  prompt: string
  /** The three expert words, best first. */
  words: GpWord[]
  /** The box holds the draft again (Original draft was pressed). */
  isShowingDraft: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'generational-prompter-mod': {
      meters: UltrathinkMeters
      lastAt: number
      ultra: UltrathinkState
      isCompacting: boolean
      /** The Generational Prompter button is rewriting the draft. */
      isRewriting: boolean
      /** The last rewrite, until the next message is sent. */
      lesson: GpLesson | null
    }
  }
}
