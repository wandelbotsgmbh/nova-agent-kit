// Generated from nova-bot/types/index.d.ts by scripts/build.mjs. Edit the source, then run `pnpm build`.
export type Mood = 'idle' | 'thinking' | 'working' | 'nova' | 'happy' | 'oops' | 'sleeping'

// Whether Claude Code draws images in this terminal session: not asked yet, yes or no.
export type ImageSupport = 'unknown' | 'yes' | 'no'

declare module 'claude-code' {
  interface PluginState {
    nova: { mood: Shaped<Mood>; tick: number; isHidden: boolean; images: ImageSupport }
  }
}
