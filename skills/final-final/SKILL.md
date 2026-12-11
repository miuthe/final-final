---
name: final-final
description: Check a draft against the team's current facts before it ships. Use before publishing or sending anything that states a price, a date, a name or a slogan (ads, emails, pages, release notes), when asked whether something can ship, or before changing one of those facts.
---

# Final Final

The team keeps its facts in briefs. Jira tasks rely on them. Facts change, and old values linger in drafts. These tools are read-only.

## Before you hand over a text

1. Call `check-text` with the full draft.
2. If the result is `OUTDATED`, replace each `says` value with its `shouldSay` value, then call `check-text` again.
3. Tell the person what you changed.

`NO_OLD_VALUE_FOUND` means no known old value appears in the text. It does not prove the text is right, so do not say that it does. Compare it with `currentFacts` too.

## When someone asks "can we ship?"

Call `get-verdict`.

- `FINAL`: every linked task matches the brief.
- `NOT_FINAL`: list each task to review with its old and new value. Put tasks with `alreadyDoneInJira` first, since nobody is looking at those any more.
- `EMPTY`: no task is linked yet. This is not a yes.

## Before someone changes a fact

Call `get-impact` with the name of the fact, and list the tasks they would reopen.

## Never

Never sign a task off yourself. A person does that in Jira, with the "Mark checked" button.
