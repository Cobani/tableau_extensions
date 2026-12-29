# Matrix Table — Tableau Viz Extension

A matrix (crosstab) with tiles: dimensions on rows and columns with several levels each, one main value per cell with
smaller, faded values under it (other measures, % of total, difference, % difference, running total, rank), heat-map
shading, group totals that fold, a diagonal mark for From → To matrices, and export to Excel (as shown or data only)
and CSV. The icon, title and explanation are the same as **KPI Card**; the card options, number formatting and presets
are the same as **Bar Chart**.

<p>
  <img src="examples/example-1.png" alt="Matrix example 1" width="49%">
  <img src="examples/example-2.png" alt="Matrix example 2" width="49%">
</p>

```
matrix-table.trex  manifest: Marks card tiles + "Format Extension" button
index.html         matrix page
chart.css/js       header, data reading, matrix model and calculations, table, tooltip, export
export.js          CSV and a small XLSX writer (no libraries): fills, fonts, borders, number formats, merged headers
configure.*        Format dialog (every option below)
config.js          shared defaults, number and date formatting, Excel number formats
icons.js, icons/extension/ the 14 Figma icons from *Icons for Extension* (same files as KPI Card)
../shared/   API library, Lato fonts and timing.js, shared by every extension in the repo
presets/           example preset (Transfer matrix = the base design)
../serve.sh      local server (repo root) on :8766, also lists Tableau shape palettes
dev/               browser preview with sample data (no Tableau needed)
```

`Development Resources/` stays out of git.

## Run it

```bash
cd .. && chmod +x serve.sh && ./serve.sh     # from the tableau_extensions repo root
```

In Tableau Desktop (2024.2+): Marks card → mark type dropdown → **Add Extension** → **Access Local Extensions** →
`matrix-table.trex` (in the `tableau-extensions` folder; it loads the extension from GitHub Pages).

To try it without Tableau, open <http://localhost:8766/matrix-table/dev/preview.html>. It has ten sample data sets (From → To
products, Region › Segment by Year with a Color measure, two levels on both axes, months by year, negatives, raw large
numbers, rows only with three measures, averages and distinct counts, no dimensions, a wide one for scrolling) and opens
the Format dialog next to the matrix. To get the base design, import `presets/Transfer-Matrix.json` in Format →
Presets.

| Marks card tile | What to drop | Drives |
| --- | --- | --- |
| **Rows** | 0–6 dimensions, outermost first (e.g. Category, Sub-Category) | the row headers. Outer fields group the inner ones; they can have group totals and fold |
| **Columns** | 0–6 dimensions, outermost first (e.g. Year, Quarter) | the column headers |
| **Measure** | one or more measures, dropped **one at a time** | the cell values. The first is the main value (Layout → *Main measure*); the others sit under it, smaller, or get their own columns or rows |
| **Color** | one measure (optional) | the cell shading (Colors → *Shade by* Automatic) |
| **Tooltip** (Tableau's) | measures (optional) | extra rows in the tooltip |

- **Measures** (Layout tab): *In the cell* (main value big, the rest small), *As columns* or *As rows* (like Measure
  Names on Columns / Rows), innermost or outermost.
- **Calculations** (Calculations tab): % of total, difference, % difference (from the previous or first cell), running
  total and rank. **Compute using** sets the direction for all of them, like Tableau's table calculations: *Table*,
  *Table across* (each row), *Table down* (each column), *Pane across* and *Pane down* (within the outer group). Each
  calculation can override it.
- Every part of a cell can be shown or hidden: main value, other measures (with or without names), each calculation.
  Their order and placement (under or beside the main value) are on the Calculations tab; their size, colour and fading
  on the Cells tab.
- **Totals** (Totals tab): a total row and a total column (labels editable, e.g. IN / OUT), and group totals per
  outer field. Click the fold icon next to an outer header to fold the group into its totals; click again to unfold. Format → Totals → Fold groups sets the icon (arrows, chevrons, +/−, boxed or circled +/−), its size and colour.
- **How totals add up** (Measures tab): automatic from the aggregation (SUM / COUNT add up, AVG averages, MIN / MAX,
  distinct counts and AGG() stay empty), or set per measure. The extension computes totals from the cells it gets, so
  ratios need *Average* or *Leave empty*. % of total is only shown for measures that add up.
- **Diagonal**: a cell whose row and column are the same member shows a mark (default —). **Same members both ways**
  lists the same members on both axes for From → To matrices; missing pairs show *n/a*.
- **Headers** (Headers tab): orientation (horizontal, vertical up, vertical down), alignment across and up/down, font,
  capitals and letter spacing, separately for the innermost and the outer levels of rows and columns; merged or
  repeated outer members, top-left corner text, and a colour per member (e.g. one colour per product family).
- **Shading** (Colors tab): heat map, − / + (diverging) or data bars, by the value, % of total, the Color tile or any
  measure, across the whole table, each row or each column. Rules colour cells that meet a condition.
- **Sort** (Sort tab): members as in the data, by name or by total, at every level; click a column header to sort the
  rows by it (high to low, low to high, off).
- Hover highlights the row and column; headers stay in view while scrolling (Layout → *Freeze headers*).
- **Swap rows and columns** (Layout tab) without moving pills.
- If Tableau delivers the measures as *Measure Names / Measure Values*, the extension pivots them back.

## Export

The button at the top right (on hover, always or never — Export tab) offers:

| Export | What you get |
| --- | --- |
| **Excel — as shown** | the matrix as drawn: merged headers, colours, fonts, borders, number formats, rotated headers, frozen headers, title on top. Cells with smaller values keep both sizes of text in one cell (they are text then); Export → *Smaller values: Leave out* keeps every cell a number |
| **Excel — data only** | one row per cell: Rows fields, Columns fields, every measure and the shown calculations of the main measure; filter and frozen header row |
| **CSV — data** | the same as a CSV (UTF-8) |
| **CSV — crosstab** | the matrix as shown, one CSV cell per matrix cell |
| **Copy table** | the matrix as a table on the clipboard; paste into Excel, Sheets or an email with colours |
| **Picture (PNG)** | the whole matrix, including the part you would have to scroll to, saved as a picture. On by default; switch it off with *Save as picture button* on the Export tab |

**Tableau's own tooltip.** Tooltip & actions tab → *Use Tableau's tooltip* (off by default) shows the tooltip you design
in Tableau (Worksheet → Tooltip, including viz in tooltip) instead of this extension's own. It needs Tableau 2024.2 or
newer. A cell uses the data row of its row × column members (and of its measure when several measures are shown);
subtotal and total cells have no single row, so they show no Tableau tooltip.

**Brand theme.** The Presets tab can apply a brand theme (colours and fonts) from a file or from *My themes*, and save
this matrix's look as a theme for the other extensions.

Tableau Desktop can block downloads from extensions. Then use **Copy table**. Tableau Server and Cloud in a browser
download normally.

## Format dialog

| Tab | What it sets |
| --- | --- |
| Icon | built-in icons, Tableau shapes (via `serve.py`) or an uploaded image; size and colour |
| Title & text | title, explanation, fonts, alignment |
| Layout | measures in the cell / as columns / as rows, main measure, swap, same members both ways, column width (fit, by content, fixed), row height, gaps, freeze headers, banded rows, hide empty rows / columns, diagonal, texts for no data and zero |
| Measures | display name, how totals add up, own number format, per measure |
| Calculations | compute using, main value, other measures, % of total, difference, % difference, running total, rank, their order and placement |
| Cells | tile colour, radius, padding, border, alignment, main value font, smaller values (size, weight, colour, opacity), empty cells, number format |
| Colors | heat map, − / +, data bars, shade by, range, rules |
| Headers | orientation, alignment, fonts per level, merge, wrap, background, lines between groups, corner, colour per member |
| Totals | total row and column (position, label), group totals, fold (icon style, size, colour), total cell look, labels, number format |
| Sort | member order for rows and columns, rows by a column |
| Tooltip & actions | tooltip contents, row / column highlight, header sort, right-click menu, double-click, select in Tableau, Format window always on top or floating |
| Export | export button, file name, title in Excel, smaller values in Excel, calculations and totals in data exports |
| Numbers | one format for everything or each part its own, font |
| Card | padding, space above the matrix, card and matrix backgrounds · **rounded corners** of the background (25 px by default) |
| Presets | export / import the settings as a file, by copy-paste, or in *My presets* |

**Undo and search.** The **↶ / ↷** buttons in the footer (or Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z) step back and forward through your changes in this dialog; a slider drag or a typed number counts as one step. The search box above the tabs finds a setting on any tab: type two or more letters, click a result, and the dialog opens that tab and highlights the setting.

## Fields and parameters in the title

The title and the explanation can show parameter values (`<Parameter name>`) and worksheet fields (`{Sales}`, `{Sales.avg|K|1}`, `{Region}`, `{Region.count}`, `{Order Date.last}`). *Format → Title & text* has *Insert field…* / *Insert parameter…* lists and a preview. The full list is in the [main README](../README.md#fields-and-parameters-in-titles).

## Parameters in the chart

*Format → Parameters* shows Tableau parameters as controls in the header, next to the export button, or in a row above or below the chart. Tick the ones to show; each has its own style (dropdown, tabs, segmented buttons, pills, toggle, stepper), values, labels and colors. Off by default. More in the [main README](../README.md#parameters-in-the-chart).

## Settings and deploying

All settings are saved in the workbook under one key (`matrixTable1`). The extension is served from GitHub Pages
(`Cobani/tableau_extensions`) at `https://cobani.github.io/tableau_extensions/matrix-table/` (`matrix-table.trex`). Before every commit run
`python3 stamp-versions.py` (repo root) so browsers never mix old and new files. A version bump needs no re-add; re-add the
extension only when its manifest content changes (tiles, URL, id, permissions, name).

## Fast reload

The last drawn data is kept in the browser (`matrixtable:lastRender:v1:…`, 30 days, up to 400k characters) and drawn
straight after the Tableau handshake, then replaced by the live data. It is dropped when the fields on the Marks card
change.

## Load timings (debug)

Add `?debug` to the preview URL (or the `.trex` URL) to log the load steps to the console.

## Data limit, errors and privacy

- **Maximum rows.** The extension reads at most 1,000 rows from the worksheet by default. Change it in *Format → Card → Maximum rows* (0 = all rows). When rows are left out, a note in the bottom-left corner says "Showing the first N rows".
- **Errors.** If something goes wrong, a small **!** mark appears in the bottom-right corner. Click it for details you can copy (extension version, Extensions API version, the error) and a Reload button.
- **Nothing is kept in the browser.** The chart is always drawn from live worksheet data; no data is stored between visits.
- **What changed in each version:** [CHANGELOG.md](CHANGELOG.md).
