// Generated from nova-bot/hooks/register.tsx by scripts/build.mjs. Edit the source, then run `pnpm build`.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { ImageSupport, Mood } from '../types'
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
// Whether this session draws images. The robot is an image or nothing: `unknown` until
// Claude Code has taken or refused a test image, and nothing is shown unless it is `yes`.
const images = atom({ plugin: 'nova', key: 'images' } as const, 'unknown' as ImageSupport)
const HIDDEN_KEY = 'nova-bot.isHidden'

// The /nova-bot choice lives in the store, shared by every session; the atom mirrors it.
// `writes` counts this session's own /nova-bot writes: a sync that read the store before
// one of them holds an older value and must not put it back.
let writes = 0

// Another open session may have changed the choice: follow what is stored.
async function syncHidden($: EngineInterface): Promise<void> {
  const seen = writes
  const stored = (await $.store.get(HIDDEN_KEY)) === true
  // Checked again inside the update, where a write that landed meanwhile retries it.
  await update($, isHidden, current => (writes === seen ? stored : current))
}

const NO_IMAGES =
  'Claude Code draws no images in this terminal session, so it stays out of sight here (see the README of nova-agent-kit).'

async function setHidden($: EngineInterface, hidden: boolean): Promise<string> {
  writes++
  await $.store.set(HIDDEN_KEY, hidden)
  await update($, isHidden, () => hidden)
  if (hidden) return 'The NOVA bot powers down, in this and later sessions. /nova-bot on brings it back.'
  if ((await read($, images)) === 'no') return `The NOVA bot is on, in this and later sessions. ${NO_IMAGES}`
  await feel($, 'happy', 3000)
  return 'beep boop, the NOVA bot says hi. /nova-bot off hides it for good.'
}

// The image's box: twice as many columns as rows makes it square on screen.
const IMAGE_COLUMNS = 8
const IMAGE_ROWS = 4

// Whether a terminal session draws images is Claude Code's call (its own query to the
// terminal, the terminal's name, CLAUDE_CODE_FORCE_TERMINAL_IMAGES), and a module cannot
// read that. It can ask: the band first holds a transparent 1x1 image, and a blit to it
// that Claude Code takes means images are drawn. A blit refused because the image draws
// its alt text (or with a `fix`, as tmux holding images back) means none are; Claude Code
// may not have heard from the terminal yet when
// the first try runs, so only three such refusals in a row settle it.
const PROBE_DELAYS_MS = [500, 2000, 5000]
const PIXEL = { rgba: 'AAAAAA==', width: 1, height: 1 }
let isProbing = false

function probeImages($: EngineInterface, requestId: string, attempt = 0): void {
  isProbing = true
  $.clock.after(PROBE_DELAYS_MS[attempt] ?? 0, () => {
    void (async () => {
      const result = await $.ui.blit({ requestId, key: 'probe', source: PIXEL, columns: 1, rows: 1 })
      if (!result.deny) {
        isProbing = false
        await update($, images, () => 'yes' as ImageSupport)
      } else if (!result.fix && !/alt/i.test(result.deny)) {
        // Not on screen right now (hidden, a survey in the band): the next drawing asks again.
        isProbing = false
      } else if (attempt + 1 < PROBE_DELAYS_MS.length) {
        probeImages($, requestId, attempt + 1)
      } else {
        isProbing = false
        await update($, images, () => 'no' as ImageSupport)
      }
    })().catch(() => {
      isProbing = false
    })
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
      description: 'Show or hide the NOVA robot above the prompt (on, off, or toggle)',
    })

    // The person's /nova-bot choice outlives the session.
    await syncHidden($)
    // Whether images are drawn does not: a session resumed in another terminal asks again.
    await update($, images, () => 'unknown' as ImageSupport)

    lastActivity = await $.clock.now()
    $.clock.every(FRAME_MS, () => {
      void (async () => {
        const t = await update($, tick, n => n + 1)
        // A store that cannot be read right now (another session writing it) keeps what is shown.
        if (t % SYNC_FRAMES === 0) await syncHidden($).catch(() => undefined)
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
    if (arg) return { text: 'Usage: /nova-bot [on | off]. Without an argument it hides or shows the robot.' }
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
    if (e.props.maxRows < IMAGE_ROWS) return next(e)

    const { Box, Text, Image } = $.ui.resolve({ ...e, surface: 'terminal' as const })
    const drawn = await read($, images)
    if (drawn === 'no') return next(e)
    if (drawn === 'unknown') {
      if (!isProbing) probeImages($, e.requestId)
      return (
        <Box width={e.props.bodyColumns} justifyContent="flex-end">
          <Image key="probe" source={PIXEL} columns={1} rows={1} alt=" " />
        </Box>
      )
    }

    const m = await read($, mood)
    const t = await read($, tick)
    return (
      <Box width={e.props.bodyColumns} justifyContent="flex-end" alignItems="flex-end">
        <Text color={COLOR[m]} dimColor>
          {quip(m, t)}{' '}
        </Text>
        <Image key="bot-hd" source={hdImage(m, t)} columns={IMAGE_COLUMNS} rows={IMAGE_ROWS} alt=" " />
      </Box>
    )
  })
}
