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
<p>
  <img src="examples/example-3.png" alt="The details window" width="420">
</p>

```
extension.json      name, version, tiles: status-cards.trex is written from it
index.html          the cards' page
chart.css/js        data reading, drawing the cards, tooltip, clicks
model.js            cards from the data, value against target, status, arrangement (tested)
periods.js          day, month and year to date, targets, pace, forecast (tested)
detail.*            the details window opened by the link row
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
| **Date** | any date level, up to 4 combined (optional) | the trend line; the big number is the latest date |
| **Tooltip** (Tableau's own tile) | a field with the status text (optional) | the pill: *Normal*, *Critical*… Several text fields go with the cards by position, or choose one per card in *Format → Each card*. Without one the status follows the change |

Tableau allows a viz extension four tiles of its own; the status therefore uses the Tooltip tile, which is always on the Marks card.

**Two ways to set it up.** If every KPI is a measure of its own, drop them all on Values and leave Card empty. If the data has
one row per KPI (*KPI name, date, actual, target, status*), drop the name on Card and one measure on Values.

## The numbers

- **Big number:** the latest date *that has a value* (targets already filled in for later months don't matter), month or year to date, or the total or average of all dates.
- **Change:** `(value − comparison) / |comparison|`, or the difference. Hidden when the comparison is 0 or missing. Green for better, red for worse; **Lower is better** swaps them, for all cards or one.
- Several worksheet rows for one date (a field on Detail) are added up; choose *Average* in *Format → Numbers* for ratios.

## The status

- **From a field:** a calculation such as `IF SUM([Actual]) < 0.8 * SUM([Target]) THEN "Critical" ELSE "Normal" END` on Tableau's **Tooltip** tile. The color comes from the status with that name, or with that word under *Also for these field values*; other texts are shown in grey.
- **From the change** (no field): *Normal* from −15%, *Warning* from −30%, *Critical* below. Change the limits, names and colors, or add statuses, in *Format → Status*.
- The trend line has the color of the status; it can follow the change or have its own color, also per card.

## The link row

Off by default: switch it on per card in *Format → Each card → Link row*, or for all cards in *Format → Link row*. On click it can

- **open the details window** (the default), see below.
- **run Tableau's dashboard actions:** the click selects the card, so a *Go to Sheet*, *Go to URL* or filter action on this sheet (run on *Select*) fires. With a dimension on Card the member is selected, so every card can lead somewhere else. Without one the latest date is selected, because Tableau can't select a measure: the action is then the same for every card.
- **open a web address:** one per card, `https://` only. `{Field}` and `<Parameter>` are filled in and encoded.

## The details window

Opens on top of the dashboard in Tableau's own window, so it is not limited to the size of the cards' zone. Close it with ×, Esc or the window's own button.

| Section | Shows |
| --- | --- |
| **Daily** (dates by day) | the latest day, its target and achievement |
| **Monthly** | month to date, target so far, achievement, average per day, month-end forecast against the full target |
| **Annual** | the same for the year, with a chart of running totals: actual, target, forecast |

**Tell it what the data means** in *Format → Details window* (or per card in *Each card*):

- **Values hold:** *values that add up* (payments, new customers) or *levels* (balances, customer base, rates). A level is never added up: the window shows the latest value, its target, and the change since the previous date, last month and last year.
- **One target value is for:** *that date only*, *the whole month* or *the whole year*. If 12,000 a month stands on every daily row, choose *the whole month*; otherwise it is read as 12,000 a day.

How it is calculated, for 5,774 up to 20 December and a target of 12,000 a month:

- target so far = 12,000 × 20 / 31 = 7,741.94, achievement = 5,774 / 7,741.94 = 74.6%
- pace = 5,774 / 20 = 288.7 a day, forecast = 5,774 + 288.7 × 11 = 8,949.7
- the year works the same way; months without a target yet get the average month
- data that starts later than the period counts from its first day, and the window says so
- with monthly dates, the current month counts up to today
- without a target, the window compares with the same days of last month and last year (if the sheet has them)

It uses the rows of the worksheet: for the year to date the sheet must hold the whole year, by day for the daily section. With a dimension on Card that is often more than 1,000 rows: raise *Format → Zone → Maximum rows*; the window warns when rows are missing. The dates need a year (exact date, *May 2026*, or YEAR + MONTH).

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
| **Details window** | what values and targets stand for, sections, forecast, chart, texts, colors, window size |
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
