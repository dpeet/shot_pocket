# shot_pocket

Offline wedding pose book plus shot checklist for Devon's and Devon's wife's iPhones, starting with the J&amp;N wedding (the wedding date).

- PRD: `docs/todo/wedding-shot-companion.md`
- Build plan (the build spec agents implement): `docs/todo/wedding-shot-companion-plan.md`
- Research docs: `docs/research/`
- Reference checklist: `docs/reference/the couple Wedding Schedule and Shots.md`
- Design canvas v13 (approved screen spec): [https://claude.ai/artifact/canvas-id](https://claude.ai/artifact/canvas-id)
- Media pipeline: `source_images/` gitignored; `pack/` gitignored (rsync to the Mac before build).
- Stack: Expo SDK 57 (React Native 0.86, TypeScript) + Bun relay, see plan.
- TS gates need `pack/` (manifest.json, images.ts, tags.json): `uv run scripts/pack_build.py && uv run scripts/pack_tag.py --init`.
- Routes live in `app/` (not the template's `src/app/`); `src/` holds domain and UI code.
- Expo SDK 57 docs: fetch https://docs.expo.dev/versions/v57.0.0/ instead of trusting memory.
