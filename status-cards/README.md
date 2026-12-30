# Status Cards — Tableau Viz Extension

A grid of KPI cards in one zone. Each card has a title, a **status pill** (*Normal*, *Critical*…), a big number, its change
against a target or the previous date, a trend line, a comparison text (*vs. Target = 21,500*) and, if you like, a **link row**
(*Performance details →*).

<p>
  <img src="examples/example-1.png" alt="Status Cards example 1" width="100%">
</p>
<p>
  <img src="examples/example-2.png" alt="Status Cards example 2" width="100%">
</p>

```
extension.json      name, version, tiles: status-cards.trex is written from it
index.html          the cards' page
chart.css/js        data reading, drawing the cards, tooltip, clicks
model.js            cards from the data, value against target, status, arrangement (tested)
configure.*         Format dialog (every option below)
config.js           shared defaults, per-card settings, number formatting
icons.js, icons/    icon set for parameter controls (same files as the other extensions)
../shared/          API library, Lato fonts and helpers shared by every extension in the repo
dev/                browser preview with sample data (no Tableau needed)
```

## Marks card tiles

| Tile | What to drop | Drives |
| --- | --- | --- |
| **Values** | 1–12 measures (required) | one card per measure, in the order of the pills |
| **Card** | one dimension (optional) | one card per member instead, for the first measure on Values |
| **Compare with** | up to 12 measures (optional) | the target: the 1st goes with the 1st value, the 2nd with the 2nd… or choose per card in *Format → Each card*. Cards without one are compared with the previous date |
| **Status** | up to 12 fields (optional) | the text of the pill, paired the same way. Without one the status follows the change |
| **Date** | any date level, up to 4 combined (optional) | the trend line; the big number is the latest date |

**Two ways to set it up.** If every KPI is a measure of its own, drop them all on Values and leave Card empty. If the data has
one row per KPI (*KPI name, date, actual, target, status*), drop the name on Card and one measure on Values.

## The numbers

- **Big number:** the latest date *that has a value* (targets already filled in for later months don't matter), or the total or average of all dates.
- **Change:** `(value − comparison) / |comparison|`, or the difference. Hidden when the comparison is 0 or missing. Green for better, red for worse; **Lower is better** swaps them, for all cards or one.
- Several worksheet rows for one date (a field on Detail) are added up; choose *Average* in *Format → Numbers* for ratios.

## The status

- **From a field:** a calculation such as `IF SUM([Actual]) < 0.8 * SUM([Target]) THEN "Critical" ELSE "Normal" END` on the Status tile. The color comes from the status with that name, or with that word under *Also for these field values*; other texts are shown in grey.
- **From the change** (no field): *Normal* from −15%, *Warning* from −30%, *Critical* below. Change the limits, names and colors, or add statuses, in *Format → Status*.
- The trend line has the color of the status; it can follow the change or have its own color, also per card.

## The link row

Off by default: switch it on per card in *Format → Each card → Link row*, or for all cards in *Format → Link row*. On click it can

- **run Tableau's dashboard actions:** the click selects the card, so a *Go to Sheet*, *Go to URL* or filter action on this sheet (run on *Select*) fires. With a dimension on Card the member is selected, so every card can lead somewhere else. Without one the latest date is selected, because Tableau can't select a measure: the action is then the same for every card.
- **open a web address:** one per card, `https://` only. `{Field}` and `<Parameter>` are filled in and encoded.

## Texts

Titles, comparison texts and link texts can contain `{Field}` (the card's own rows), `<Parameter>` and the card's own `{Value}`,
`{Change}`, `{Comparison}`, `{Comparison name}`, `{Date}` and `{Card}`. Example: put *Target Name* on Detail and write `vs. {Target Name} = {Comparison}`.

## Formatting

**Format Extension** on the Marks card, or right-click a card (*Format Extension…*) or double-click it to open its own settings.
The Format window opens on top of Tableau, and the cards behind it update live. **Cancel** undoes everything since it opened; **Reset tab** restores that tab's defaults.

| Tab | Options |
| --- | --- |
| **Each card** | for one card: title, order, hide, what to compare with, comparison text, big number, better is higher / lower, status, trend color, link row, number format |
| **Title & text** | fonts, lines of the title, space above the number, the comparison text |
| **Numbers** | latest / total / average, number format, unit |
| **Change** | % or difference, decimals, colors, what cards without a target are compared with |
| **Status** | field or change, statuses with name, color and limit, look of the pill |
| **Trend line** | color, thickness, size, latest N dates, fill, dot |
| **Link row** | text, arrow, what a click does |
| **Layout** | cards per row, smallest width, gap, height; background, border, corners, shadow of a card |
| **Zone** | background behind the cards, click and tooltip, save as picture, maximum rows |
| **Parameters** | Tableau parameters as controls above or below the cards |
| **Presets** | export, import, My presets, brand themes |

Sample presets to import: `presets/Default.json`, `Dark.json` and `Compact.json`.

## Good to know

- A low zone first gives up empty space, then the cards scroll. At most 60 cards are drawn.
- The extension reads at most 1,000 rows by default (*Format → Zone → Maximum rows*, 0 = all).
- Nothing is kept in the browser: the cards are always drawn from live worksheet data.
- What changed in each version: [CHANGELOG.md](CHANGELOG.md).
