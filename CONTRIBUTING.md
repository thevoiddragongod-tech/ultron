# Contributing to ULTRON

No strings attached - fork it, break it, improve it.

## Layout

| Path | Language | Purpose |
|------|----------|---------|
| `ultron/` | Kotlin | Android app + on-device inference |
| `ultron-bridge/` | Node.js (22+) | Local MCP bridge exposing phone tools |
| `mini-app/` | HTML/CSS/JS | HUD UI (Core, Matrix, Systems, Cortex) |

## Run the checks locally

```sh
# bridge
for f in ultron-bridge/*.mjs; do node --check "$f"; done
node --test ultron-bridge/test/

# mini app
node --check mini-app/js/app.js

# android (SDK 36 + JDK 17)
cd ultron && gradle :app:assembleRelease
```

CI runs all of the above on every push and pull request.

## Pull requests

1. Fork, then branch: `git checkout -b feat/my-thing`
2. Keep commits focused; one feature or fix per PR.
3. Run the checks above before pushing.
4. Describe **what** changed and **why** in the PR.

## High-value ideas

- Vision support (multimodal `.litertlm` model)
- Wake-word detection ("Hey Ultron")
- More MCP tools: calendar, contacts, files
- Conversation sync / export
- Tablet layout for the Mini App
- Tests for the bridge routes

## Security

Never commit `keystore.properties`, `*.jks`, `data/token.txt` or `data/internal.secret`.
Report vulnerabilities privately instead of opening a public issue.
