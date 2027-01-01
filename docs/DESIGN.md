# Design

The app under `/app` has a look called Dusk: dark green, with white text and coral for what matters. The colours are variables at the top of `frontend/src/features/app.css`. Use them instead of new ones.

| Variable | Used for |
|---|---|
| `--ground` | The page, and the fade over the map |
| `--card`, `--hover`, `--selected` | Panels and fields, what the pointer is on, what is chosen |
| `--accent`, `--on-accent` | The main action, the size of the fish, the catch that is showing |
| `--quiet` | Less important text |
| `--attention`, `--danger` | What needs attention, and errors or what cannot be undone |
| `--pin` | Pins and area frames on the map |

Text is in Schibsted Grotesk. Headings, names and buttons have weight 500, and nothing is bolder. Buttons and fields are rounded, and at least 44 pixels high.

## The map page

The map of a group or a vald fills the screen, and the page does not scroll. One catch at a time is shown over the map, starting with the newest. The others are reached with the arrows, the slider, a pin or the list.

- On a computer the catch is to the left. On a phone it is at the bottom, above the main menu. A phone lying down gets the same layout as a computer.
- A pin shows the weight, or the length when there is no weight. Salmon are dark and the rest are white. The one that is showing is coral and larger.
- Catches at the same spot share a pin. Each tap shows the next of them.
- The list can be sorted by date or weight. The arrows and the slider follow the same order.
- `useInsets` in `CatchListPages.tsx` measures what lies over the map. The map uses it to keep pins clear of the text.
- `lastView.ts` remembers the catch, the filters and the place on the map while the app is open, so going back from a catch does not start over.

The other pages scroll as usual. The mouse wheel does not zoom the small maps on them, and on a phone a finger on the map of a single catch scrolls the page.
