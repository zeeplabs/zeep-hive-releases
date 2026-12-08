# Marketplace catalog

This folder is what the Hive app reads at `https://hive.zeeplabs.com.br/market/`: a signed index (`catalog.json` and
`catalog.json.sig`) and one folder per item version (`<id>/<version>/`). Everything here is public and goes through a
pull request. `item.json` and this README are **not** published (CI leaves them out of the site).

Today the catalog accepts **skills** (text added to what an agent receives, activated in the Hive Chat) and **plugins
for Claude Code** (installed by the user's own `claude` in a terminal tab, see "Adding a plugin" below). MCP servers are
not accepted yet.

## What the app checks

- `catalog.json.sig` is a detached Ed25519 signature (base64) over the exact bytes of `catalog.json`, made with a key
  whose public half is built into the app. The catalog never carries a key.
- `sequence` only grows: the app refuses an older catalog, even a correctly signed one. Every new `catalog.json`, even
  one that only extends the validity, raises it.
- `expiresAt` is a hard limit: after it, catalog items stop being used until a new catalog arrives. Packages included in
  the app keep working.
- Every file is listed in the item's `manifest.json` with its size and SHA-256, and the index pins the manifest.

## Adding a skill

You need the Hive app repository (for the `hive-market` tool), this repository, and the catalog signing key in your
Keychain. Commands below run from the app repository; `market/` is the folder of this repository.

### 1. Create the item folder

```
swift run --package-path HiveCore hive-market init <path-to>/zeep-hive-releases/market <id> <version>
```

`<id>` is lower case letters, digits and hyphens (`my-skill`); `<version>` is `x.y.z`. It creates
`market/<id>/<version>/` with a `SKILL.md` template and an `item.json` whose fields to fill in say `TODO`. `build`
refuses to run while a `TODO` or the template text is left.

### 2. Write the skill

- `SKILL.md` is the main file. Keep it short and imperative; it is **added to the agent's prompt**, so it costs tokens in
  every turn that uses it and must never contain secrets or personal data.
- Extra files are allowed (`md`, `txt`, `json`, `yml`, `yaml`): up to 64 files, 256 KB each, 1 MB per item. No scripts,
  binaries, archives or symbolic links, and no hidden files or `..` in a path.
- Files listed in `essential` go into the prompt. The others stay available for the agent to read on demand.

### 3. Fill in `item.json`

| Field | What to put |
| --- | --- |
| `id`, `version` | Must match the folder. Version is `x.y.z`. |
| `title` | `{ "en": "...", "pt-BR": "..." }`. `en` is required. |
| `description` | Card text, up to 280 characters per language (`en` required). |
| `highlights` | "What changes in your chats": up to 6 short sentences per language (`en` required). |
| `author` | Who wrote the original. Required for the license credit. |
| `source` | `repo`, `commit` (a pinned commit or exact version, never a branch) and `license`. |
| `reviewedBy`, `reviewedAt` | Who reviewed it and when (`YYYY-MM-DD`). |
| `specialists` | Which Hive Chat specialists use it: `bee`, `builder`, `guard`, `taster`, `bloom`, `scout`. Empty means all. |
| `agents` | Per agent (`claude`, `codex`, `opencode`): `supported`, `partial` or `unsupported`. |
| `capabilities` | What it may ask for. A text-only skill: `["read"]` (the app says "Text only"). Others: `write`, `exec`, `browser`, `network:<host>`. A new capability on an update asks the user to confirm again. |
| `turnModes` | `read`, `write`, `autonomous`. Empty means all. |
| `essential` | Files that go into the prompt (usually `["SKILL.md"]`). |
| `contextTokens` | Honest estimate of the prompt cost. The page shows Low (up to 400), Medium (up to 900) or High. The prompt budget for all skills in a turn is 4000 tokens, and the newest turned-on skill is cut first. |

Do not write `files` or `contentHash`: the tool computes them.

### 4. Review before it goes in

This is the control that protects users, so do it on every item (there are no required reviewers yet; at least read the
whole diff yourself before merging):

- Read **all** the text. It reaches an agent that can write in the user's project. Look for instructions that ask the
  agent to leak data, run commands, ignore the user or change its own rules.
- The license must allow redistribution inside Hive, and `author`, `source.repo`, `source.commit` and `source.license`
  must be true. The app shows the license and the author on the item page.
- `capabilities` is the smallest set that works.
- No secrets, personal data, internal names or URLs.
- Try it in a Hive Debug build against a local catalog (see below) before publishing.

### 5. Build, sign and open the pull request

```
swift run --package-path HiveCore hive-market build <path-to>/zeep-hive-releases/market
```

It writes the manifests with hashes, lists every version folder, raises `sequence`, sets the validity (30 days; add
`--days N` to change it), signs with the Keychain key and verifies. Then:

1. Commit the item folder, its `manifest.json`, `catalog.json` and `catalog.json.sig` on a branch and open a pull request.
2. CI runs `site/scripts/verify-market.mjs` and refuses a bad signature, a file that differs from its manifest, a
   `sequence` that does not grow or a catalog about to expire.
3. Merge. The site deploy publishes it, and the app picks it up when it opens or when the Marketplace opens, at most once
   an hour (the Update catalog button asks right away, at most once a minute).

If CI says the `sequence` did not grow, someone published in between: pull `main`, run `build` again and push.

### Test it locally first

```
cd <path-to>/zeep-hive-releases/market && python3 -m http.server 8765 --bind 127.0.0.1
```

Run a Hive Debug build with `HIVE_MARKET_URL=http://127.0.0.1:8765/` (and `HIVE_MARKET_TEST_KEY=<public key>` if you
signed with a throwaway key). The override exists only in Debug builds and only accepts `http` for localhost.

## Adding a plugin (Install in Claude Code)

A plugin item has no files: only `item.json`, which becomes `manifest.json` with an empty `files` list. The Hive does not
download anything for it; the user's `claude` installs it from the pinned origin, after a reinforced confirmation.

```
swift run --package-path HiveCore hive-market init <path-to>/zeep-hive-releases/market <id> <version> --plugin
```

Fill in `item.json` as for a skill, plus `reviewScope` (`read`: `full` or `partial`, and a `note` per language saying what
was read and what was not), `capabilities` with `agent-code`, and `local.claude`: `argv`, `origin` (`url` and a 40-hex
`commit`), `scope` (`user`), `writes`, `leaves` (per language) and `undo`. The app and `build` accept **only** this
command form, and refuse anything else:

```
claude plugin install <id> --marketplace https://<host>/<path>.git#<40-hex commit> --scope user
```

`undo` is exactly `claude plugin uninstall <id>@<marketplace>` and `claude plugin marketplace remove <marketplace>`.
Branches, tags, `latest`, `owner/repo` (clones over SSH), SSH, `http`, user info, ports, queries, other scopes and extra
flags are refused.

Review: Claude's own inventory (`claude plugin details`) shows 0 hooks, skills and MCP for a mod even when it carries
code, so **do not trust it**. Read the code, and say in `reviewScope` what you read. The app shows that text to the user
and only says "read in full" when `read` is `full`. An update is a new version folder with the new commit; users on the
old one see "new version", and the app removes the old install before installing the new one (Claude refuses to install
another commit while the marketplace entry is still added).

## Updating, removing and revoking

- **New version of an item:** run `init` for the same id with the new version (or copy the folder), edit, `build`. The app
  offers the newest version by number that is not revoked. The previous version can stay listed while people still use it
  (they see "update"); remove its folder from `market/` when you want to force the move (it then becomes unavailable until
  they update).
- **Revoke a skill that turned out to be a problem:** `hive-market revoke <market/> <id> <version|*> "<reason>"`, then
  `build` and a pull request. The user sees the reason, and the skill leaves their next chat turn once the app gets the
  new catalog (within the hour, or right away with the Update catalog button).
- **A published catalog cannot be rolled back by reverting:** the app refuses a lower `sequence`. Publish a new catalog
  (higher `sequence`) with the old content.

## Keeping the catalog valid

The first catalog is valid for 90 days. In production the validity is 30 days and the catalog is re-signed every 14 days
even without changes: run `hive-market build <market/>` and publish with a pull request. A weekly check
(`market-expiry.yml`) opens an issue when fewer than 10 days are left. After `expiresAt` the app stops using catalog
items.

## What is not accepted yet

- **MCP servers.** The format reserves the type, but the app ignores it. It needs an isolation design first (an MCP
  server runs with the user's permissions and is not confined by the chat's read-only mode).
- **Plugins in the Hive Chat.** Plugins are only installed in the user's own Claude Code; the chat never loads them (a
  plugin hook runs even with the chat isolation on).
- **Codex and opencode plugins.** Only Claude has an approved install form.
- **Items that need credentials, executables or network at install time.**
- Anything that is not text.
