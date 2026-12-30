# Changelog — Measure Values Matrix

All user-visible changes to this extension. Newest first. The version is the `extension-version` in `measure-values-matrix.trex`.

## 1.9.1 — 2026-12-30
- Renaming a field or parameter in Tableau no longer breaks the chart: its settings, {Field} texts and formulas follow the new name, also when it was renamed while the dashboard was closed.

## 1.9.0 — 2026-12-29
- Rounded corners for the background (Format → Card → Background → Rounded corners), 25 px by default; 0 = square. Only a visible background is rounded, also in saved pictures.

## 1.8.0 — 2026-12-22
- Tableau parameters as controls inside the chart (Format → Parameters): show or hide each one in the header next to the export button, or in a row above or below, as a dropdown, tabs, buttons, pills, toggle or stepper. Off by default.

## 1.7.3 — 2026-12-22
- Tooltips always stay inside the zone: one bigger than the zone is laid out in columns, wrapped or made slightly smaller instead of being cut off.

## 1.7.2 — 2026-12-17
- Tooltip no longer errors when hovering a grand total over row or column groups.

## 1.7.1 — 2026-12-17
- Close in the ! panel now closes it.
- Reload in the ! panel now refreshes the data in place instead of reloading the frame, which could leave the extension unable to reconnect to Tableau.

## 1.7.0 — 2026-12-16
- Row and column groups: Totals → Total row / Total column now work, adding up the measures on each axis (corner = overall total).
- Measures tab: new Leave out of totals option (works on several selected measures).

## 1.6.1 — 2026-12-15
- Fill the width / Fill the height no longer leave a scroll bar: long column headers (also names without spaces) wrap, rows shrink when the matrix is taller than the worksheet, and a few-pixel rounding overflow is trimmed.

## 1.6.0 — 2026-12-15
- Layout → Row height: new Fill the height option (rows with values stretch so the matrix reaches the bottom of the worksheet); with Fill the width the matrix fills the whole canvas.
- Group names can take several lines when their column is narrow (Headers → Group headers → Names can take several lines, on by default).

## 1.5.0 — 2026-12-15
- Measures tab: select several measures (tick, Ctrl / ⌘-click, Shift-click, Select all) to change their display names, roll-up and number format together.
- Every measure now uses the Numbers tab format unless the Measures tab sets Like Tableau or Custom for it (before: Like Tableau). Percentages and currencies need their format set there or on the Numbers tab.
- Fixed: the Format window could draw its tab bar twice after renaming something.

## 1.4.0 — 2026-12-15
- Measure groups tab renamed Row groups (old workbooks keep their groups).
- New Column groups tab: group the same measures across the top. With column groups, rows show row groups and columns show column groups, and each cell shows the measure that is in both (e.g. Sales / Profit down, Actual / Plan across).

## 1.3.1 — 2026-12-15
- Row groups and Column groups (groups of a dimension's members) removed again. Dragging in the Measure groups list stays as it is.

## 1.3.0 — 2026-12-15
- Row groups and Column groups tabs: group the members of a dimension (groups of groups), shown in the matrix with expand / collapse and subtotals; clicking a group selects all its members.
- Dragging in the Measure / Row / Column groups lists now works like a sortable list: the row follows the mouse and the others make room; drag right or left to move it into or out of a group; Esc cancels.

## 1.2.0 — 2026-12-15
- Right-click now shows only Format Extension… (the standard for every extension); the old right-click menu and its shortcuts are gone.

## 1.1.0 — 2026-12-15
- Measure groups tab: drag measures and groups by their ⋮⋮ handle to reorder them or drop them into a group; tick several measures to drag them together.

## 1.0.0 — 2026-12-15
- First version: Measure Names / Measure Values as a matrix, measure groups (groups of groups) on rows or columns, dimensions as levels, expand / collapse, subtotals and grand totals, group aggregates (Sum, Average, Min, Max, Median, Count) with an optional Σ total, roll-up rule per measure, export to Excel / CSV, presets.
