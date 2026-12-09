# Domain Docs

## Before exploring, read these

- **`GLOSSARY.md`** at the repo root
- **`docs/adr/`**: read ADRs that touch the area you are about to work in

If any of these files do not exist, proceed silently. `/domain-modeling` creates them lazily when terms or decisions are resolved.

## File structure

Single-context repo:

```
/
├── GLOSSARY.md
├── docs/adr/
└── src/
```

## Use the glossary's vocabulary

When naming a domain concept in an issue title, test name or proposal, use the term defined in `GLOSSARY.md`. If the concept is missing, note the gap instead of inventing a synonym.

## Flag ADR conflicts

If output contradicts an existing ADR, surface it explicitly rather than silently overriding it.
