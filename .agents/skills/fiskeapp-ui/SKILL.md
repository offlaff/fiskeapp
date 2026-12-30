---
name: fiskeapp-ui
description: Design, implement or review Fiskeapp React screens and prototypes for mobile fishing, map interactions, catch registration, sharing controls and accessible Norwegian UI.
---

# Design for use at the water

Read Phase 0B and the relevant journey in [the plan](../../../IMPLEMENTATION_PLAN.md). Inspect nearby components, styles and the design system if present. Keep prototypes separate from shipped changes.

- Start with the primary action on a narrow phone. Keep controls reachable with one hand, legible outdoors and usable with a keyboard. Give icons accessible names, visible focus and adequate separation. Fit dialogs above the on-screen keyboard. Provide a list alternative to the map.
- Reuse React components under `frontend/src`. Preserve the selected audience and clearly label personal and group views. On desktop use synchronized map and list views where appropriate.
- For catch entry, prioritize species, photo, measurements, date and release status. Collapse optional details. Default to “Bare meg”. Preview precision for each audience. Distinguish “Lagre privat”, “Del med gruppe”, “Send fangstrapport” and “Rapporter innhold”.
- Explain location use before the prompt. Allow manual selection, adjustment and skipping. Show accuracy. Ignore a late fix after a pan or manual selection. Support catches without coordinates.
- Distinguish reporting a post from reporting one photo. Give a receipt without exposing identities. Use text alongside color for moderation status and errors.

Verify the flow at phone and desktop widths. Check loading, empty, denied, slow and failed states as relevant. Try a double tap and an upload retry, preserving input. Report what was visually inspected and what still needs a real device.
