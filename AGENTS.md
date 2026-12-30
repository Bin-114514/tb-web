# AGENTS.md

## Project

- Pure static web project deployed to `https://tbfun.club` via GitHub `main` -> Cloudflare auto-deploy (no build step).
- Main game lives in `games/ragdoll-archers/` (vanilla JS, Canvas 2D, Web Audio API).
- All third-party libraries (Matter.js, PeerJS) are localized for direct access without a proxy.

## Hard Guardrails

- **No external CDNs or assets**: Never add external JS/CSS/font/image/audio URLs. Keep visuals in Canvas 2D and SFX in Web Audio API.
- **Do not touch networking**: Never modify PeerJS connection, room-code, or ICE/STUN config in `network.js` unless explicitly asked.
- **Strict mode isolation**: Keep 2P BO5 PvP fair (symmetric 3 platforms, 9 equipments only, 6 arrow slots unlocked). Single-player features (Baby/Standard mode, staggered terrain, permanent upgrades, bandages, extra lives, 3->6 slot unlocks) must never leak into PvP.
- **Preserve core feel & mobile**: Keep fixed timestep (`FIXED_DT = 1/60`), 5-layer anti-spam draw mechanics, mobile landscape touch controls, and body/arrow cleanup limits.
- **Minimal diff**: Read relevant files before editing. Only change what the task requires; do not refactor unrelated modules.

## Verification

- Run `node --check <modified_js_files>` after edits to catch syntax errors.
- Remove temporary debug logs (`console.log`) or test UI buttons before committing.

## Git & Deploy Workflow

Apply automatically **only when code files were modified and verified** (skip for read-only/review/Q&A tasks):

1. Check `git status` and stage **only intended source files** (`git add <files>`). Never stage `REVIEW.md`, temporary scripts, or secrets.
2. Commit with a concise Conventional Commit message (`feat:`, `fix:`, `chore:`), e.g. `git commit -m "fix: ..."`.
3. Push to `origin main` (`git push origin main`). Never use `--force`.
4. If `git push` fails (sandbox/network/proxy restrictions), stop cleanly after `git commit` and tell the user to push manually.
