# KPI Card Multi — Tableau Viz Extension

By [ilyas coban](https://www.linkedin.com/in/ilyascoban/).

<p>
  <img src="examples/example-1.png" alt="KPI Card Multi example 1" width="100%">
</p>
<p>
  <img src="examples/example-2.png" alt="KPI Card Multi example 2" width="100%">
</p>

Several KPI cards in **one** extension zone. Each measure on the **Measures** tile becomes a card that looks and works
like the single KPI Card (Figma *KPI Card 3*): icon, title, explanation, big number with unit, % / pp change, trend
line or "vs previous period" text.

**Why:** Tableau Server checks and starts every extension zone separately, through one queue for the whole dashboard.
With 11 single KPI Cards it sometimes answered its permission check (`getExtensionLoadStatus`) with
`{"errors":[{"code":0}]}` and never created that card's frame (seen often in Firefox). One KPI Card Multi zone with 6
measures needs 1 permission check, 1 handshake and 1 data request instead of 6 of each.

```
kpiCardMulti.trex  manifest: Measures (1–12) + Date tiles, "Format Extension" button
index.html         the row of cards (one <template> card, cloned per measure)
card.css/js        layout of the row, data reading, rendering each card
configure.*        Format dialog: card picker + tabs
config.js          defaults (Figma), PER_CARD list, settings store, formatting helpers
icons.js           built-in icon list · icons/extension/ the Figma icons
dev/               preview.html + mock.js: preview without Tableau
../serve.sh      local server (repo root) on :8766
../shared/   API library, Lato fonts and timing.js, shared by every extension in the repo
```

## Run it

```bash
cd .. && chmod +x serve.sh && ./serve.sh     # from the tableau_extensions repo root
```

Preview without Tableau: `http://localhost:8766/kpi-card-multi/dev/preview.html` (`?debug` for load timings).

In Tableau: on the Marks card choose **Add Extension** and pick `kpiCardMulti.trex` (GitHub Pages URL).

| Marks card tile | What to drop | Drives |
| --- | --- | --- |
| **Measures** | 1–12 measures, one card each, in the order on the tile (drag pills to reorder) | each card's big number, change, trend line |
| **Date** | any date level, or up to 4 combined — shared by all cards | ordering by date |

All cards on one sheet share its filters and Date field. Measures that need a different date or filter go on a
second KPI Card Multi sheet.

## Format Extension

The dialog opens with a **Card** picker at the top. Settings tagged **this card** apply only to the selected card;
everything else applies to the whole row.

**Undo and search.** The **↶ / ↷** buttons in the footer (or Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z) step back and forward through your changes in this dialog; a slider drag or a typed number counts as one step. The search box above the tabs finds a setting on any tab: type two or more letters, click a result, and the dialog opens that tab and highlights the setting.

| Per card (tagged *this card*) | Shared by all cards |
| --- | --- |
| icon on/off, source, built-in icon, uploaded/shape image · title text · explanation text · big number: single day / MTD, MTD roll-up, number format, decimals, unit, unit position, 0–1 ratio, text when empty · % change: on/off, compare with, period, roll-up, % / pp, decimals, ratio, increase is good, [a field in its place](#a-field-in-place-of-the--change) and its format · width weight | fonts, sizes, colours, icon size and colour, alignment, keep explanation space, shrink to fit, change colours, bottom (trend line / text) and chart style, padding, divider, background, layout |

- **Apply to all** (footer) copies the selected card's *this card* settings on the open tab to every card (except the change field: each card keeps its own).
- **Reset tab** restores the Figma defaults for that tab (shared settings, and the selected card's own).
- **Layout** tab: minimum card width (default 180 px; cards that don't fit wrap onto the next row and rows share the
  height), gap between cards, and the selected card's **width weight** (2 = twice as wide).
- The dashed divider is off by default (Card tab). When on, it is drawn on the right of every card; untick "Divider after last card in row" to leave it off the last card of each row.

Cards are matched to their settings by measure name without the aggregation (`SUM(Total Stock Value)` → `Total
Stock Value`), so changing SUM to AVG keeps a card's settings; renaming the field starts that card from the shared
settings. Settings are one JSON string under the key `kpiCardMulti1` in the workbook.

## Fields and parameters in the title

The title and the explanation can show parameter values (`<Parameter name>`) and worksheet fields (`{Sales}`, `{Sales.avg|K|1}`, `{Region}`, `{Region.count}`, `{Order Date.last}`). *Format → Title & text* has *Insert field…* / *Insert parameter…* lists and a preview. The full list is in the [main README](../README.md#fields-and-parameters-in-titles).

## Performance

- One `getSummaryDataAsync` call for all cards. On a page load the card order comes from this browser's cache
  (`kpi-card-multi:fields:v1`) so the first draw needs no Marks card call; 4 s later the Marks card
  (`getVisualSpecificationAsync`) is asked once in the background and the cards are redrawn if the pills were
  reordered meanwhile. Every later refresh (filters, reordering pills) asks the Marks card, so cards always follow the
  Measures tile order.
- A slow handshake is never reloaded (Tableau's queue is just busy); the frame reloads only when a file didn't load or
  Tableau rejected the handshake, and offers *Click to reload* after 90 s.

## Click selects in Tableau
Optional (Format → Card → Interaction → **Click selects in Tableau**, off by default, shared by all cards). Click a card to select its latest date in Tableau, or click a point on its trend line to select that date, so dashboard filter, highlight and go-to-sheet actions fire. Only the date is selected (a measure cannot be selected), so every card shows the outline while a date is selected. Click the same place again (or press Esc) to clear. It needs a field on the Date tile; without one a click does nothing.

## Tableau's own tooltip
Optional (Format → Card → Interaction → **Use Tableau's tooltip**, off by default, shared by all cards). Shows the tooltip you design in Tableau (Worksheet → Tooltip), including viz in tooltip, instead of this extension's own tooltip. Tableau keeps one summary-data row per date with every measure, so hovering a card's trend line shows the tooltip of the hovered date, and hovering anywhere else on a card shows the latest date's. Needs Tableau 2024.2 or newer; on an older Tableau the extension's own tooltip is used.

## Save as picture
Optional (Format → Card → Export → **Save as picture button**, off by default, shared by all cards). One button for the whole zone appears in the top-right corner on hover and saves the whole row of cards as a PNG picture (not one picture per card). No vector SVG: the cards are HTML.

## Brand themes
Format → Presets → bottom of the tab: apply a brand theme (file, pasted text, My themes, bundled themes) or save this look as a theme. A theme sets the shared look of the row. A card that has its own per-card value for a setting (for example its own number format or icon) keeps it.

## Tooltip tile → tooltip

Measures dropped on Tableau's own **Tooltip** tile (Marks card) are listed in the tooltip, in tile order:
hovering the trend line shows their values at that date; hovering anywhere else on the card shows the
latest date (turn that off with *Tooltip on the card*). Rows that share a date are added up, like the main measure.
Dimensions on the Detail / Tooltip tiles only add rows; they are never read as dates.

Format Extension → **Tooltip** (shared by every card):
- **Measure names / Measure values / Heading**: font, size, weight, italic (heading also color), shared by all tooltip measures;
- **On this card** (per card): tick / untick each Tooltip-tile measure to customise the selected card's tooltip; *Apply to all* copies the list to every card (stored as `details.hidden` per card);
- per measure (pick it from the list): **Name** (empty = the field name) and whether it's shown on all cards;
  **Value format** (dynamic K/M/B, fixed K/M/B, full number, percentage with the 0–1 ratio option, workbook format; decimals, unit and position);
  **Name color** and **Value color**, each by *Single* color, *+ / −* (positive / negative / zero by the value's sign) or *Conditional* rules
  (`>`, `≥`, `<`, `≤`, `=`, `≠`, `between`; first match wins, else *Otherwise*). Rules compare the raw value (a ratio stays 0.45, not 45%).

Settings are stored per measure name without aggregation (`details.items`), so SUM → AVG keeps them.

## Custom text at the bottom

Format Extension → **Bottom** → **Custom text** shows your own text where the trend line would be (one text per card; *Apply to all* copies it). Build it from
**parts**; every part has its own color, so `2.2B SAR` can be dark and `+5.2% vs plan` green.

- **What a part can show**: plain text; `{Field}` for a field on the **Detail** or Tooltip tile (or any other tile); `<Parameter>`; and the
  card's own `{Big number}`, `{% Change}`, `{Latest date}` and `{Card title}`. The *Insert…* lists write them for you.
- **Fields show their value at the latest date** (every row when there is no Date tile), unlike in the title, where `{Field}` is the total of the sheet.
- **Number format**: `|K` `|M` `|full` `|1` (decimals) `|%` `|+`, e.g. `{Uplift|%|1|+}`.
- **Color**: *Constant*; *+ / −* by the sign of a value; *Rules* (`>`, `≥`, `<`, `≤`, `=`, `≠`, `between`, first match wins; `=` and `≠` also compare texts);
  or *From a field* that returns a color code such as `"#2E9E6A"`. *Based on* picks the value: the one in the part, or any field, parameter or card value.
- Rules compare the value in the data (5% is 0.05 for a 0–1 ratio); `{% Change}` compares the number shown (5 for 5%).
- Parts are joined exactly as typed: put spaces where you want them, or tick *Start on a new line*. Long text wraps.
- **Pill**: *Show as a pill* puts a part on a rounded tint of its color, with or without a dot, as in the Data Table. The color can be constant or dynamic like any other part's. The *Change text* option has the same tick box; its pill uses the colors of the % Change tab.
- **Text style**: font, size, weight, italic and alignment, shared by all cards.

## A field in place of the % change

By default the change next to the big number is calculated from the measure. To show a field of your own instead (vs plan,
vs last year, a table calculation…):

1. Drop the measure on Tableau's **Tooltip** tile (Marks card).
2. Format Extension → **% Change** → **Change value**: pick it; each card can use a different field.

- The card shows the field's value at the latest date; the trend line tooltip shows its value at the hovered date.
- **Show as**: *Change* (arrow, + / − sign and the positive / negative colours, following *Increase is good*) or *Plain value* (no arrow or +, in the *No change* colour).
- **Number format**: percentage, percentage points, K / M / B, full number or workbook format, with a 0–1 ratio option for percentages. A value that rounds to 0 counts as no change.
- *Also list it in the tooltip* keeps or removes its line among the Tooltip tile measures (all cards).
- The value is used as it is on each date: rows that share a date are added up, and month to date (Big number tab) does not roll it up.
- If the field is taken off the Tooltip tile the card shows "—" rather than a calculated change that could be mistaken for it.
- The **Change text** at the bottom of the card is still calculated from the measure.

## Calculated KPIs

Format Extension → **Calculated KPIs** → *Add calculated KPI*: each one adds a card after the measure cards, showing a
formula of the measures on the **Measures** and **Tooltip** tiles, e.g. Margin per order = `[Gross Margin] / [Total Orders]`.
Month to date and last month add **each field** up over the period first and apply the formula once (SUM(a) ÷ SUM(b),
as in Tableau), not the average of daily ratios. A calculated card is formatted like any other card (pick it at the top of
the Format window after closing and reopening it); its own settings are kept under its name (`calc: <name>`), so keep the
name once you have formatted it. No calculated KPIs = no extra cards (the default, so existing workbooks are unchanged).

Write field names in square brackets, any capitals, with or without the aggregation (`[Loan Amount]`, `[SUM(Loan Amount)]`).
You can use `+ - * / ( )`, numbers and `ABS`, `ROUND(x, 2)`, `MIN`, `MAX`, `ZN(x)` (empty → 0), `IFNULL(x, y)` and
`DAYS()` (days with data in the period: 1 for a single day, 9 for month to date on the 9th). Empty values and dividing by
zero give no value instead of a wrong number. A misspelled field or a missing bracket shows a plain message on the card that
lists the fields you can use. The rules live in `shared/formula.js` (tests: `tests/formula.test.js`).

## Number and change logic

- **Big number**: `1336040000` with format *M* and 2 decimals shows as `1,336.04M`. *Dynamic* picks K, M or B from the size of the number.
- **Percentage formats**: the % sign is part of the number, at the same size. With *Metric is a 0–1 ratio* ticked, 0.4523 shows as `45.23%`; unticked, 45.23 shows as `45.23%`. *Percentage dynamic* also abbreviates large values, so 1,336.04 (a ratio) shows as `133.60K%`. Differences between two percentages (in the tooltip and the change text) are shown in percentage points, e.g. `-11.36 pp`.
- **% change**: `(latest − previous) / |previous|`. It's hidden when previous is 0 or there's nothing to compare with.
- **Comparison base** (% Change tab):
  - *Previous date* + *Single day*: the value at the date before the latest.
  - *Same day last month* + *Single day*: 11 Oct vs 11 Sep. Days that don't exist clamp to the month end (31 Mar vs 28/29 Feb). No value on that day → no change shown.
  - *Month to date*: 1–11 Oct vs 1–11 Sep (same day last month), or vs MTD as of the previous date. Days are summed (flows) or averaged (balances, ratios).
  - Same day last month and MTD need real dates on the Date tile (exact date, or DAY/MONTH as a date), not date parts. They read the full data, so they work even when *Points shown* hides last month from the trend line.
- **pp change**: `latest − previous`. With *Metric is a 0–1 ratio* ticked, the difference is multiplied by 100, so 0.45 vs 0.40 gives `+5.00 pp`.
- **Arrows**: ↗ when the change is positive, ↘ when negative, → when zero. The colour follows *Increase is good*.
- **Change text**: `-1,135.8M less than previous period`. It uses the big number's scale and colour, the explanation text's size, and is never italic.

### How dates are ordered

The card sorts by the Date field itself, not by Tableau's row order, so any level works:

- real dates (exact date, or truncated like *May 2026*) sort by time
- date parts sort by number or name: `2026`, `Q2`, `Week 18`, `May`, `Monday`
- several date fields sort coarse to fine (YEAR, then QUARTER, then MONTH ...), whatever order you dropped them in

A date *part* on its own drops the year, so MONTH alone would merge May 2025 and May 2026 into one "May". For data that
covers more than a year, add YEAR alongside it, or use the truncated form (right-click the pill → the second MONTH, which
shows *May 2026*).

## Transparent background

The card background is transparent by default. To see the dashboard behind it:

- set **Format → Shading → Worksheet** to *None*
- set the dashboard object's and container's background to *None*

## Presets

The last tab of the Format window saves and loads the settings of the whole row of cards. **Export** a preset as "Look only" (the shared look; leaves out each card's own settings, title and explanation text, tooltip items, row limit) or "Everything" (shared settings plus every card's own settings, which are stored by measure name); download it as .json, copy it, or keep it under **My presets** on this computer. **Import** from a file or pasted text. A look preset replaces the shared settings and keeps your cards' own settings; "Keep this row of cards'…" keeps the sheet-specific settings. Presets carry a version so older files keep working.

Sample files to import: `presets/Default.json` (the default look) and `presets/Dark.json` (dark card, light text) (in the `presets/` folder; the Format window doesn't list them, use Import → Choose file).

## Deploying

1. The Tableau Extensions API library is bundled in `../shared/lib/tableau.extensions.1.17.0.min.js` (shared by all extensions, no CDN). To upgrade, replace that file and update the `<script>` path in `index.html` and `configure.html`.
2. Host the folder over HTTPS and change `<source-location><url>` in `kpiCardMulti.trex`.
3. Add the URL to the Tableau Server/Cloud extension safe list.

If you edit the `.trex`, remove the extension and add it again, because Tableau reads the manifest only when the extension is added.

### Load timings (debug)

To see where load time goes, open the dashboard, open DevTools, pick this extension's frame in the Console's context dropdown, run `localStorage.setItem('extDebug', '1')` and reload. Each load then prints a table of steps (page received, API library loaded, Tableau handshake, fields received, data received with row count, result drawn) plus every file with its download time and whether it came from the browser cache. Later refreshes (filters etc.) print one line each. `extTimings()` prints the table on demand; `localStorage.removeItem('extDebug')` turns it off. In the dev preview, add `?debug` to the URL instead.

## Parameters in the chart

*Format → Parameters* shows Tableau parameters as controls in the header, next to the export button, or in a row above or below the chart. Tick the ones to show; each has its own style (dropdown, tabs, segmented buttons, pills, toggle, stepper), values, labels and colors. Off by default. More in the [main README](../README.md#parameters-in-the-chart).

## Data limit, errors and privacy

- **No value (NULL).** When the measure is on its tile but has no value at all (NULL, or no rows left after filtering), the card shows the text in *Big number → When empty, show*: `-` by default, or `0`, `N/A`, `NULL`… (blank = no number); it can differ per card. Hovering it says why. The change and the trend line are hidden.
- **Space around the big number.** *Big number → Position*: **Middle** of the free space (default), **Under the title**, or **Custom** with your own *Space above* and *Space below* in px. With Custom, the trend line or change text follows the number at the distance you set; the trend line keeps its *Chart height*. Negative values move things closer. The spaces apply to all cards, so the numbers stay lined up.
- **Low zones.** Tableau can draw a sheet taller than its dashboard zone (about 160 px high in one case we measured); it then cuts the rest off and adds its own scroll bar, which an extension can't see or remove. Set *Big number → Position* to **Under the title** there, so title and number stay in the visible part. When the sheet itself is too low for the text, the card gives up empty space (the blank explanation line, then the padding) and then makes the text smaller (*Shrink to fit*). Cards in one row share the title height and text size, so their numbers line up when only some titles wrap.
- **Rounded corners.** A visible card background has corners of 25 px by default (*Format → Card → Background → Rounded corners*, 0 = square). A transparent background is not affected.
- **Maximum rows.** The extension reads at most 1,000 rows from the worksheet by default. Change it in *Format → Card → Maximum rows* (0 = all rows). When rows are left out, a note in the bottom-left corner says "Showing the first N rows".
- **Errors.** If something goes wrong, a small **!** mark appears in the bottom-right corner. Click it for details you can copy (extension version, Extensions API version, the error) and a Reload button.
- **Nothing is kept in the browser.** The chart is always drawn from live worksheet data; no data is stored between visits.
- **What changed in each version:** [CHANGELOG.md](CHANGELOG.md).
