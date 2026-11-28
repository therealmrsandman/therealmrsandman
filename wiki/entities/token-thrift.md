# token-thrift (skill)

Bundled in `plugins/token-meter/skills/token-thrift/SKILL.md`. Rule: spend tokens only on what the user asked.

## Sections
1. **Context check:** read fill from meter. 70%+ same task → first line "run /compact". 50%+ unrelated topic → line 1 "run /clear first", then the full answer from line 2 (the work is done anyway; the user decides).
2. **Search recipe:** filtered grep first, then line range. No dir listings unless asked about structure.
3. **Noisy commands:** pipe tests/builds/CI logs to `grep … | head -30` or `tail -25`.
4. **Edit recipe** (added a473d42, 9e0abf1, 47c2b11): read target lines first, change with Edit not Write, no full-file read-back after a successful Edit (a read of only the edited lines is allowed when the result's location or correctness matters), Large file (300+) offset/limit at grep hit, don't re-read unchanged files.
5. **Reply shape:** answer + file:line + one assumption line. Nothing else.
6. **Quick reference table.**

## Status
Prose only; no tests. Open review items: frontmatter trigger doesn't cover editing work; minor wording on line 37; no fallback for non-unique Edit match.
