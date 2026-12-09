// Generated from nova-bot/hooks/register.tsx by scripts/build.mjs. Edit the source, then run `pnpm build`.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { BotStyle, Mood } from '../types'
import { ROWS, WIDTH, cells, frame } from './sprite'
import { hdImage } from './sprite-hd'

const FRAME_MS = 250
// How often (in frames) an open session rereads the stored choice: about every 2 s.
const SYNC_FRAMES = 8
const SLEEP_AFTER_MS = 90_000

const mood = atom({ plugin: 'nova', key: 'mood' } as const, 'idle' as Mood, {
  shape: 'mood-1',
})
const tick = atom({ plugin: 'nova', key: 'tick' } as const, 0)
const isHidden = atom({ plugin: 'nova', key: 'isHidden' } as const, false)
// Real pixels (an Image) where the terminal draws images; block characters elsewhere.
const canDrawImages = atom({ plugin: 'nova', key: 'canDrawImages' } as const, true)
// The person's /nova-bot hd|blocks|auto choice; `auto` asks the terminal.
const style = atom({ plugin: 'nova', key: 'style' } as const, 'auto' as BotStyle)
const STYLES: readonly BotStyle[] = ['auto', 'hd', 'blocks']
const HIDDEN_KEY = 'nova-bot.isHidden'
const STYLE_KEY = 'nova-bot.style'

// The /nova-bot choices live in the store, shared by every session; the atoms mirror it.
// `writes` counts this session's own /nova-bot writes: a sync that read the store before
// one of them holds an older value and must not put it back.
let writes = 0

// Another open session may have changed the choices: follow what is stored.
async function syncChoices($: EngineInterface): Promise<void> {
  const seen = writes
  const storedHidden = (await $.store.get(HIDDEN_KEY)) === true
  const storedStyle = await $.store.get(STYLE_KEY)
  // Checked again inside each update, where a write that landed meanwhile retries it.
  await update($, isHidden, current => (writes === seen ? storedHidden : current))
  if (STYLES.includes(storedStyle as BotStyle) && writes === seen && (await read($, style)) !== storedStyle) {
    await applyStyle($, storedStyle as BotStyle)
  }
}

async function applyStyle($: EngineInterface, next: BotStyle): Promise<void> {
  await update($, style, () => next)
  if (next === 'auto') {
    // Ask the terminal again on the next drawing, where it may draw images.
    await update($, canDrawImages, () => mayDrawImages)
    hasProbed = false
  }
}

async function setHidden($: EngineInterface, hidden: boolean): Promise<string> {
  writes++
  await $.store.set(HIDDEN_KEY, hidden)
  await update($, isHidden, () => hidden)
  if (hidden) return 'The NOVA bot powers down, in this and later sessions. /nova-bot on brings it back.'
  await feel($, 'happy', 3000)
  return 'beep boop, the NOVA bot says hi. /nova-bot off hides it for good.'
}

// The image's box: twice as many columns as rows makes it square on screen.
const IMAGE_COLUMNS = 8
const IMAGE_ROWS = 4
let hasProbed = false

// Whether the terminal draws images is Claude Code's call, from its own query to the
// terminal; the environment only says where it is worth asking. Terminals known to draw
// none get block characters at once; everywhere else (Orca, Ghostty, kitty, WezTerm,
// iTerm2, tmux, unknown ones) the bot asks Claude Code by drawing the image.
let mayDrawImages = true

async function readTerminal($: EngineInterface): Promise<void> {
  const program = await $.env.get('TERM_PROGRAM')
  mayDrawImages = program !== 'Apple_Terminal' && program !== 'vscode'
}

// Once per load, while the style is `auto`: a blit the terminal refuses because it
// draws the alt text instead of the picture means no images here (yet), and we fall
// back to block characters. Only three refusals in a row count.
const PROBE_DELAYS_MS = [500, 2000, 5000]

// A session that starts in a background tab, or whose terminal answers Claude Code's
// image query late, falls back although the terminal draws images. So while it shows
// blocks, a transparent 1x1 image sits beside them and is asked again every few
// seconds; once the terminal takes it, the bot switches to the image.
const RECHECK_FRAMES = 20 // about every 5 s
const PIXEL = { rgba: 'AAAAAA==', width: 1, height: 1 }
let bandRequestId: string | undefined

async function recheckImages($: EngineInterface): Promise<void> {
  if (!mayDrawImages || !bandRequestId) return
  if ((await read($, style)) !== 'auto' || (await read($, canDrawImages))) return
  const result = await $.ui.blit({ requestId: bandRequestId, key: 'probe', source: PIXEL, columns: 1, rows: 1 })
  if (result.deny) return
  hasProbed = false
  await update($, canDrawImages, () => true)
}

function probeImages($: EngineInterface, requestId: string, attempt = 0): void {
  $.clock.after(PROBE_DELAYS_MS[attempt] ?? 0, () => {
    void (async () => {
      if ((await read($, style)) !== 'auto') return
      const result = await $.ui.blit({
        requestId,
        key: 'bot-hd',
        source: hdImage('idle', 1),
        columns: IMAGE_COLUMNS,
        rows: IMAGE_ROWS,
      })
      if (!result.deny || !/alt/i.test(result.deny)) return
      if (attempt + 1 < PROBE_DELAYS_MS.length) probeImages($, requestId, attempt + 1)
      else await update($, canDrawImages, () => false)
    })()
  })
}

const QUIPS: Record<Mood, string[]> = {
  idle: [
    'beep boop. awaiting orders.',
    'polishing my end effector...',
    'all joints within limits.',
    'did someone say pick and place?',
    'robots 💜 people',
  ],
  thinking: [
    'solving inverse kinematics...',
    'planning a collision-free path...',
    'consulting the motion group...',
  ],
  working: ['helping out with tools...', 'clank clank clank', 'busy busy busy'],
  nova: [
    'talking to NOVA!',
    'moving joints (hopefully virtual ones)',
    'wandelbots, assemble!',
  ],
  happy: ['robots 💜 people', 'task complete! *happy whirr*', 'nailed the trajectory!', 'zero collisions today!'],
  oops: ['collision detected! ...in a tool', 'E-STOP! no wait, just an error', 'my servos feel funny'],
  sleeping: ['zzz... dreaming of trajectories', 'zzz... counting robot sheep', 'low power mode zzz'],
}

const COLOR: Record<Mood, string> = {
  idle: 'claude',
  thinking: 'suggestion',
  working: 'warning',
  nova: 'permission',
  happy: 'success',
  oops: 'error',
  sleeping: 'inactive',
}

function quip(m: Mood, t: number): string {
  const list = QUIPS[m]
  return list[Math.floor(t / 32) % list.length] ?? ''
}

let lastActivity = 0
let calm: { cancel: () => void } | undefined

// Set a mood; `holdMs` makes it fall back to idle after a while.
async function feel($: EngineInterface, m: Mood, holdMs?: number): Promise<void> {
  lastActivity = await $.clock.now()
  calm?.cancel()
  calm = undefined
  await update($, mood, () => m)
  if (holdMs) {
    calm = $.clock.after(holdMs, () => {
      void update($, mood, () => 'idle' as Mood)
    })
  }
}

export const register: Register = on => {

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'nova-bot',
      description: 'Show or hide the NOVA robot above the prompt (on, off, or toggle); hd, blocks or auto picks its drawing',
    })

    await readTerminal($)
    if (!mayDrawImages) await update($, canDrawImages, () => false)
    // The person's /nova-bot choices outlive the session.
    await syncChoices($)

    lastActivity = await $.clock.now()
    $.clock.every(FRAME_MS, () => {
      void (async () => {
        const t = await update($, tick, n => n + 1)
        // A store that cannot be read right now (another session writing it) keeps what is shown.
        if (t % SYNC_FRAMES === 0) await syncChoices($).catch(() => undefined)
        if (t % RECHECK_FRAMES === 0) await recheckImages($).catch(() => undefined)
        const now = await $.clock.now()
        if ((await read($, mood)) === 'idle' && now - lastActivity > SLEEP_AFTER_MS) {
          await update($, mood, () => 'sleeping' as Mood)
        }
      })()
    })

    return next(e)
  })

  on('command.run', { command: 'nova-bot' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    if (arg === 'off') return { text: await setHidden($, true) }
    if (arg === 'on') return { text: await setHidden($, false) }
    if (arg) {
      const next = (arg === 'pixels' ? 'hd' : arg) as BotStyle
      if (!STYLES.includes(next)) return { text: 'Usage: /nova-bot [on | off | hd | blocks | auto]. Without an argument it hides or shows the robot.' }
      writes++
      await $.store.set(STYLE_KEY, next)
      await applyStyle($, next)
      await feel($, 'happy', 3000)
      const what = { hd: 'the detailed image', blocks: 'block characters', auto: 'the image where the terminal can draw it' }[next]
      return { text: `The NOVA bot now draws itself with ${what}, in this and later sessions.` }
    }
    // A bare /nova-bot toggles what is stored, which another session may have changed.
    return { text: await setHidden($, (await $.store.get(HIDDEN_KEY)) !== true) }
  })

  on('turn.start', async ($, e, next) => {
    await feel($, 'thinking')
    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    const isNova = e.tool === 'Bash' && /\bnova\b/.test(String((e as { command?: unknown }).command ?? ''))
    const isNovaMcp = e.tool.startsWith('mcp__') && e.tool.includes('nova')
    await feel($, isNova || isNovaMcp ? 'nova' : 'working')
    const result = await next(e)
    if (result.isError) await feel($, 'oops', 3000)
    else await feel($, 'thinking')
    return result
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    await feel($, e.reason === 'answer' ? 'happy' : 'oops', 4000)
    return result
  })

  // Bottom right: the band right above the prompt, the robot at its right end.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.surface !== 'terminal' || e.props.hasSurvey || (await read($, isHidden))) return next(e)
    if (e.props.maxRows < Math.max(ROWS, IMAGE_ROWS)) return next(e)

    const m = await read($, mood)
    const t = await read($, tick)
    const { Box, Text, Raster, Image } = $.ui.resolve({ ...e, surface: 'terminal' as const })
    bandRequestId = e.requestId
    const chosen = await read($, style)
    const isImage = chosen === 'hd' || (chosen === 'auto' && (await read($, canDrawImages)))
    if (chosen === 'auto' && isImage && !hasProbed) {
      hasProbed = true
      probeImages($, e.requestId)
    }

    return (
      <Box width={e.props.bodyColumns} justifyContent="flex-end" alignItems="flex-end">
        <Text color={COLOR[m]} dimColor>
          {quip(m, t)}{' '}
        </Text>
        {isImage ? (
          <Image key="bot-hd" source={hdImage(m, t)} columns={IMAGE_COLUMNS} rows={IMAGE_ROWS} alt=" " />
        ) : (
          <Raster key="bot" columns={WIDTH} rows={ROWS} cells={cells(frame(m, t))} />
        )}
        {!isImage && chosen === 'auto' && mayDrawImages ? (
          <Image key="probe" source={PIXEL} columns={1} rows={1} alt=" " />
        ) : null}
      </Box>
    )
  })
}
