# nova-agent-kit

Skills and plugins for building on [Wandelbots NOVA](https://www.wandelbots.com) with AI
coding agents. One shared skill teaches an agent the `nova` CLI - app development, the
catalog, Nucleus files, Isaac Sim streaming sessions, troubleshooting - together with the safety rules for working next to
robots. Adapters for each agent are generated from that skill.

| Agent | Adapter | Status |
| --- | --- | --- |
| Claude Code | `plugin/` (plugin + marketplace) | supported |
| Any agent that reads `.agents/skills/` | `.agents/skills/nova/` | supported |
| OpenCode, pi | `.agents/skills/nova/` (read directly) | documented, see [HARNESSES.md](HARNESSES.md) |
| Cursor, Codex | - | planned, see [HARNESSES.md](HARNESSES.md) |

## Prerequisites

- The `nova` CLI, installed from
  [its releases](https://github.com/wandelbotsgmbh/nova-cli/releases). The kit documents the
  CLI; it does not install it.
- An instance to work against: `nova instance select <name>` for a hosted instance, or
  `nova config set host <url>` for any other reachable one.

## Install

### Claude Code

Pick a channel when you add the marketplace, then install the plugin:

```text
/plugin marketplace add wandelbotsgmbh/nova-agent-kit#release
/plugin install nova@nova-agent-kit
```

`#release` is the stable channel. Leave it out to follow `main`, which gets every merged
change first (the `-rc` releases). Both channels use the marketplace name `nova-agent-kit`,
so add only one of them. To switch channels, remove the marketplace and add the other one:

```text
/plugin marketplace remove nova-agent-kit
/plugin marketplace add wandelbotsgmbh/nova-agent-kit
/plugin install nova@nova-agent-kit
```

Claude Code does not auto-update plugins from third-party marketplaces by default. Turn it on
in `/plugin` > Marketplaces, or run `claude plugin update nova@nova-agent-kit` yourself.

The repository is private for now, so your `gh` or git credentials need access to it. From a
local checkout, use `/plugin marketplace add /path/to/nova-agent-kit` instead; that follows
whatever is checked out there, not a channel.

To offer the plugin to everyone working in a project, declare the marketplace and its channel
in the project's `.claude/settings.json`. Claude Code then asks each user to install it when
they trust the project folder:

```json
{
  "extraKnownMarketplaces": {
    "nova-agent-kit": {
      "source": { "source": "github", "repo": "wandelbotsgmbh/nova-agent-kit", "ref": "release" }
    }
  },
  "enabledPlugins": { "nova@nova-agent-kit": true }
}
```

The plugin adds:

- the `nova` skill (`/nova:nova`), loaded automatically when a task mentions NOVA;
- a session-start hook that tells the agent when `nova` is missing from `PATH`;
- the MCP server `nova`, started as `nova mcp --toolsets default,planning,motion`: reads
  instance state, and plans and runs motion on virtual controllers only (physical ones answer
  `APPROVAL_REQUIRED`);
- the NOVA bot: a small pixel-art robot above the prompt that reacts to what the agent is
  doing. It thinks, puts on a hard hat while `nova` commands run, cheers when a turn is done
  and falls asleep when nothing happens. It is just for fun and changes nothing about how the
  agent works. `/nova-bot off` hides it and `/nova-bot on` brings it back (a bare
  `/nova-bot` toggles); the choice is remembered across sessions and applies to every open
  session within a few seconds. It is built on Claude Code's hooks-module API, which is in
  early access and may change between Claude Code releases.

#### Where the NOVA bot shows

The robot is an image, drawn with the kitty graphics protocol. It shows only in terminal
sessions where Claude Code draws images; everywhere else there is no robot (there is no
text-only version), and `/nova-bot on` says so.

Claude Code decides this once, when a session starts:

| Terminal | Robot |
| --- | --- |
| kitty 0.28 or later, Ghostty | shown |
| iTerm2 3.5 or later | shown under Claude Code's fullscreen rendering |
| inside tmux | shown when tmux has `allow-passthrough` and `focus-events` on |
| other terminals that implement kitty graphics (for example ones built on xterm.js, such as Orca) | not shown unless you set `CLAUDE_CODE_FORCE_TERMINAL_IMAGES=1` |
| terminals without kitty graphics (for example macOS Terminal) | not shown |

Claude Code asks the terminal whether it draws kitty graphics, and then only trusts
terminals it knows by name. A terminal that answers yes under another name gets no images.
To turn them on there, set the variable where Claude Code starts, for example in your
shell profile:

```sh
export CLAUDE_CODE_FORCE_TERMINAL_IMAGES=1
```

Set it only for a terminal that really draws kitty graphics, including Unicode
placeholders; elsewhere stray characters can appear where the robot would be. Some
terminals set it themselves for the sessions they start (Orca does for its agent
sessions), which is why the robot can show in one tab and not in a session you started by
hand in the next. The variable is not part of Claude Code's documented settings (seen in
Claude Code 2.1.332) and may change.

To see what Claude Code decided for a session, start it with `claude --debug` and look for
the `Terminal capabilities:` line in `~/.claude/debug/latest`: it reads `kittyGraphics=yes`
or `kittyGraphics=no`, with the reason.

### Agents that read `.agents/skills/`

Copy `.agents/skills/nova/` into your project's `.agents/skills/` directory (or wherever your
agent looks for skills). Without hooks and MCP the skill runs in degraded mode: it tells the
agent to check `nova version` itself before doing anything else.

OpenCode and pi discover `.agents/skills/` on their own, in the project and in the home
directory (`~/.agents/skills/`). To add the MCP server as well:

```jsonc
// OpenCode: opencode.json
{ "mcp": { "nova": { "type": "local", "command": ["nova", "mcp", "--toolsets", "default,planning,motion"] } } }
```

```sh
# pi
pi mcp add nova -- nova mcp --toolsets default,planning,motion
```

### Offline and air-gapped use

The skill is static Markdown and needs no network access. Copy this repository to the target
machine and install from the local path as described above. The `nova` CLI has to be present
as well; `nova app install --copy-image` (documented in the skill) installs apps on instances
that cannot pull from a registry. `nova mcp` runs locally and only talks to the configured
instance.

## Repository layout

```text
skill/                    the skill: SKILL.md + reference/*.md - the only hand-edited content
nova-bot/                 the NOVA bot: hooks module, state types and icon - hand-edited
scripts/build.mjs         generates the adapters below from skill/ and nova-bot/
plugin/                   generated Claude Code plugin, including the NOVA bot
.claude-plugin/           generated marketplace manifest pointing at ./plugin
.agents/skills/nova/      generated plain skill tree
test/                     node:test suite
evals/                    eval cases for `claude plugin eval` (not run in CI)
```

See [CONTRIBUTING.md](CONTRIBUTING.md) to get started, [AGENTS.md](AGENTS.md) for how to
change the skill and run the checks, and [HARNESSES.md](HARNESSES.md) for what each agent
supports. Report vulnerabilities as described in [SECURITY.md](SECURITY.md).

## Versioning

Releases work as in the nova-cli repository: every merge to `main` with a `feat` or `fix`
commit gets an `x.y.z-rc.N` prerelease, and promoting a verified rc to the `release` branch
cuts the stable `x.y.z`. The version lives in git tags only; the manifests carry no
`version`, so Claude Code versions the plugin by commit SHA and every commit on a channel is
an update. [RELEASING.md](RELEASING.md) explains the steps and the reasons.

## License

[Apache-2.0](LICENSE)
