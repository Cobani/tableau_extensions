# Data Table — Tableau Viz Extension

A table for dashboards: sort and filter in every header, rows that expand into sub-levels, status pills, colored markers, bars, a
second value in a cell and a total row. Clicking a row runs the dashboard's actions. Part of the `tableau_extensions` repo (shared
files in `../shared/`).

<p>
  <img src="examples/example-1.png" alt="Data Table example 1" width="100%">
</p>
<p>
  <img src="examples/example-2.png" alt="Data Table example 2" width="100%">
</p>

## Run it

```bash
cd .. && chmod +x serve.sh && ./serve.sh     # from the tableau_extensions repo root
```

In Tableau Desktop (2024.2+): Marks card → mark type dropdown → **Add Extension** → **Access Local Extensions** → `data-table.trex`.

To try it without Tableau, open <http://localhost:8766/data-table/dev/preview.html>. Sample data sets (`?data=`): `scorecard`
(formatted), `plain` (the same fields, default settings), `regions` (region › city › store), `big` (3,000 rows) and `empty`.

## Marks card tiles

| Marks card tile | What to drop | Drives |
| --- | --- | --- |
| **Columns** (required) | dimensions and measures | one table column each, in this order. One row per combination of the dimensions |
| **Sub-levels** (optional) | dimensions, outermost first | what rows expand into |
| **Extra fields** (optional) | any field | used inside other columns: a code beside a name, an end date, a weight for totals |
| Tableau's **Tooltip** tile (optional) | any field | listed in the hover tooltip |

Drop measures one by one (or several together); **Measure Values** can't be a table column. A measure placed as a discrete text field
works as a text column, but rows can't be selected in Tableau by it.

## In the table

- **Sort**: click a header. Numbers start largest first, text A → Z; the second click turns it round, the third goes back to the start
  order. **Shift**-click sorts by several columns. Empty values always come last; sub-level rows stay under their row.
- **Filter**: the funnel in a header opens a searchable tick list, *only* picks one value, and number columns also take **From / To**
  (`700M`, `12%`). A column with a hierarchy can be filtered on each of its levels. Totals follow. **Clear filter** at the top right removes them all.
- **Resize**: drag a column's right edge, in the header or on any row; double-click it to fit the content. Drag the line under a row to change the
  height of all rows. While editing the workbook the sizes are saved in it (also *Columns → Width* and *Rows → Row height*); a viewer's last until the dashboard is closed. *Reset all column widths* goes back to automatic.
  Text and headers that don't fit a set width go on to more lines (off per column: *Wrap what doesn't fit*); numbers end in "…".
- **Expand**: the arrow in front of a value opens the next level; the arrow in the header opens or closes every row.
- **Highlight**: the row under the mouse is tinted, the clicked row a little darker (*Format → Tooltip & actions*).
- **Click a row** to select its marks in Tableau, so filter, highlight and go-to actions set on the sheet run on the other sheets. Click it
  again, or an empty part of the table, to clear. **Ctrl / ⌘**-click picks several rows. A sub-level row selects only its own marks.

Header sorts and filters belong to the person looking at the table: they last until the dashboard is closed, are not saved in the
workbook and do not filter other sheets.

## Hierarchies

Fields on **Sub-levels** open the first text column by themselves. For anything else, pick a column under *Format → Columns* and build its
**Hierarchy**: any text or date column can have its own, from any dimension on the sheet (one that was a column stops being one). When a row
can open by several columns, it is open by one at a time. Measure columns have no members, so they have no hierarchy of their own; their
values are worked out for every level.

## Totals and rows with sub-levels

Tableau sends one value per mark. A row that is one mark shows that value. A row with sub-levels, and the total row, are worked out here with the
column's **Add up as** rule: automatic (SUM and counts add up, AVG is averaged, MIN / MAX stay), sum, simple or **weighted average**,
**ratio**, **formula** (`[During] / [Before] - 1`), min, max, count or blank.

A calculation (`AGG(…)`) has no safe automatic rule: such a row shows **?** until you pick one, and its total stays empty. If every mark holds
the same number, that number is shown. Distinct counts are added up, which can count someone twice.

## Columns

*Format → Columns* sets, per column: name, order, show or hide, alignment, width and wrapping, text style, **Display as** (text, colored marker,
pill, number with a bar), member colors, text for empty values, a **second value** from another field with text before and after it, a **symbol**
when another field has a given value, date and number format, and whether its header sorts and filters.

Numbers are short by default (three digits: `820M`, `1.21B`, `2,821`); percentages, currency and units follow Tableau's own format.

## Format dialog

Icon · Title & text · **Columns** · **Rows** · **Headers** · **Expand** · **Total row** · **Sort & filter** · Tooltip & actions · Export ·
Numbers · Card · Parameters · Presets. Double-click a cell to jump to its column; right-click shows *Format Extension…*. The window stays on top
of Tableau and the table updates live.

## Export

The button at the top right: Excel and CSV of the table as shown (filters, order and open rows included; a second value gets its own column), Excel
and CSV of the data (one line per mark), copy, and picture (PNG).

## Presets

The last tab saves and loads every setting. "Look only" leaves out the columns, title, explanation, file name and start sort. Samples in `presets/`:
`Default.json`, `Scorecard.json` and `Compact-lines.json`. It also has **Brand theme** (shared by all extensions).

## Fields and parameters in the title

`<Parameter name>` and `{Field}` work in the title and explanation; see the [main README](../README.md#fields-and-parameters-in-titles). *Format → Parameters*
shows Tableau parameters as controls in the chart ([more](../README.md#parameters-in-the-chart)).

## Data limit, errors and privacy

- **Rounded corners.** A visible card background has corners of 25 px by default (*Format → Card → Background → Rounded corners*, 0 = square). A transparent background is not affected.
- **Maximum rows.** At most 1,000 rows are read from the worksheet by default (*Format → Card → Maximum rows*, 0 = all). Rows here means marks: 100 table rows
  with 20 sub-level members are 2,000. When some are left out a note says so, and totals cover only what was read.
- **Errors.** A small **!** mark in the corner has details you can copy and a Reload button.
- **Nothing is kept in the browser.** The table is always drawn from live worksheet data.
- Everything is saved in the workbook under one settings key (`dataTable1`). What changed in each version: [CHANGELOG.md](CHANGELOG.md).
