# Changelog — Dot Plot

All user-visible changes to this extension. Newest first. The version is the `extension-version` in `dot-plot.trex`.

## 1.2.1 — 2026-12-30
- Renaming a field or parameter in Tableau no longer breaks the chart: its settings, {Field} texts and formulas follow the new name, also when it was renamed while the dashboard was closed.

## 1.2.0 — 2026-12-29
- Rounded corners for the background (Format → Card → Background → Rounded corners), 25 px by default; 0 = square. Only a visible background is rounded, also in saved pictures.

## 1.1.0 — 2026-12-27
- Resize with the mouse: drag the edge between the names and the dots to change the width of the names, or the line under a row to change the height of all rows; double-click an edge to fit again. Switch it off in Format → Rows.
- Format → Labels: the column of names can have a fixed width.

## 1.0.0 — 2026-12-24
- First version: one row per category with a dot per measure (or per member of a dimension) joined by a line, e.g. before / during / after; headline changes against a baseline above the rows, shared axis, legend, sorting, Top N, presets, Tableau parameters as controls.
