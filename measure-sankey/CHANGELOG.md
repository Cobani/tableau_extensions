# Changelog — Measure Sankey

All user-visible changes to this extension. Newest first. The version is the `extension-version` in `measure-sankey.trex`.

## 1.4.1 — 2026-12-30
- Renaming a field or parameter in Tableau no longer breaks the chart: its settings, {Field} texts and formulas follow the new name, also when it was renamed while the dashboard was closed.

## 1.4.0 — 2026-12-29
- Rounded corners for the background (Format → Card → Background → Rounded corners), 25 px by default; 0 = square. Only a visible background is rounded, also in saved pictures.

## 1.3.0 — 2026-12-24
- Long measure names go on to new lines instead of being cut off, up to 3 lines (Format → Nodes & labels → Lines for long names).

## 1.2.0 — 2026-12-24
- Links can take the color of the measure instead of the total (Links & highlight → Color), numbers can always show three digits (Numbers), and a new preset: Sources and uses.
- Labels outside the chart or above the node, on one or two lines, with their own position, value, % and weight per level (Format → Nodes & labels). Labels that clash move apart instead of being left out.
- Color groups: named colors shared by several measures and listed in the legend (Format → Levels → Color groups).

## 1.1.0 — 2026-12-24
- Middle levels: + Middle level in Format → Levels puts a total between two levels that collects one side and distributes it to the other (five incomes → Total → four kinds of spending). + Total adds more of them to a level, for groups.

## 1.0.0 — 2026-12-24
- First version.
