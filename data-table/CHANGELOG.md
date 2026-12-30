# Changelog — Data Table

All user-visible changes to this extension. Newest first. The version is the `extension-version` in `data-table.trex`.

## 1.4.1 — 2026-12-30
- Renaming a field or parameter in Tableau no longer breaks the chart: its settings, {Field} texts and formulas follow the new name, also when it was renamed while the dashboard was closed.

## 1.4.0 — 2026-12-29
- Rounded corners for the background (Format → Card → Background → Rounded corners), 25 px by default; 0 = square. Only a visible background is rounded, also in saved pictures.

## 1.3.1 — 2026-12-29
- Order when the table opens works with hidden columns too, and with fields on the other tiles (Sub-levels, Extra fields, Tooltip); the list says which ones are not columns.

## 1.3.0 — 2026-12-23
- Resizing works on the rows too: drag a column's edge anywhere down the table (double-click fits the content), and drag the line under a row to change the height of all rows. One switch for both: Format → Sort & filter → Resize with the mouse.

## 1.2.0 — 2026-12-23
- Text and headers that don't fit a column's width go on to a second, third … line, and the row grows with them (Format → Columns → Wrap what doesn't fit; numbers still end in "…").
- The header and total row are really transparent now when their opacity is 0, also while the table scrolls: rows scroll between them instead of under them.
- Save as picture now takes the whole table, also the rows that are out of view.

## 1.1.0 — 2026-12-23
- Column widths by mouse: drag the right edge of a header, or double-click it to fit the content. Widths dragged while editing the workbook are saved in it; a viewer's last until the dashboard is closed. Format → Columns has Reset all column widths; dragging can be switched off in Format → Sort & filter.

## 1.0.2 — 2026-12-23
- Clicking the selected row again now deselects it, in the table and in Tableau, so dashboard actions clear too.

## 1.0.1 — 2026-12-23
- Status pills get slimmer in low rows, so they no longer touch each other or stretch the row.
- New default look, more compact: rows 20 px and headers 25 px high, 12 px text, softer row text color, first column and total row in Bold. Tables with saved format settings keep their look; the Scorecard preset still gives the larger one.

## 1.0.0 — 2026-12-23
- First version: sort and filter in every header, expandable sub-levels for any text or date column, row highlight and click-to-select, pills, markers, bars, second values, symbols, a total row with a rule per measure, export and presets.
