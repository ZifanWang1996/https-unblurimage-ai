# Site memory

<!-- site-memory/1 -->

What this site's agents (the engineer, its repairs, the designer and the maker) decided and learned, so a mistake fixed once stays fixed.
Every build, repair and design run reads it first. It is your file: edit, add or delete any line, and add sections of your own.
One line per entry: `- date · what — why: reason (from where)`.
An owner decision that relays your words reads `- date · intent — owner's words: "…" — examples, not rules: … — why: …`: your words kept verbatim, the intent in one sentence, and what you named only as an example.

## Owner decisions
_(none yet)_

## Never do
_(none yet)_

## Product decisions
- 2026-12-04 · Maker chose build: Land and hand off the D15 patch as an independently shippable change: in the real home-page correct-batch panel add a visible Try a sample set control marked da — why: D15 and PRD T15 require a real, credited, runnable example. I checked the preview's version marker: it still serves ver_b29d3769-945, and the only example is in correct-photo. That is a real site defect, not just a missing key or a stale se (from run_9bd2ddf0-e46)

## Open issues
- 2026-12-04 · QA keeps finding: route-1:jtbd-e2e-failed:correct-photo,correct-batch:correct-batch:sample:authorized-zip:acceptance_failed:correct-batch:authorized-zip: "[data-tool-output]" data-state="empty" — why: it blocked 5 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 5×] (from run_9bd2ddf0-e46)
- 2026-12-04 · QA keeps finding [tool.correct-batch.example]: /: Batch photos has no licensed example for the batch tool: opening it reveals only a multiple-file picker and the disabled run action. The single-photo example cannot exerc — why: it blocked 5 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 5×] (from run_9bd2ddf0-e46)

## Lessons
- 2026-12-04 · Verify the credited batch demo independently on an identified served candidate; never use a guest demo to pass the subscriber ZIP test. — why: The paid test describes an active subscriber but supplies only one photo for two previews; it needs two valid files and a real test entitlement. Missing sign-in and payment settings do not prevent fixing the public demo. (from run_9bd2ddf0-e46)
