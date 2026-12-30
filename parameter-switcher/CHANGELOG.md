# Changelog — Parameter Switcher

All user-visible changes to this extension. Newest first. The version is the `extension-version` in `parameter-switcher.trex`.

## 1.3.1 — 2026-12-30
- Renaming a field or parameter in Tableau no longer breaks the chart: its settings, {Field} texts and formulas follow the new name, also when it was renamed while the dashboard was closed.

## 1.3.0 — 2026-12-29
- Rounded corners for the background (Format → Card → Background → Rounded corners), 25 px by default; 0 = square. Only a visible background is rounded, also in saved pictures.

## 1.2.2 — 2026-12-17
- Close in the ! panel now closes it.
- Reload in the ! panel now refreshes the data in place instead of reloading the frame, which could leave the extension unable to reconnect to Tableau.

## 1.2.1 — 2026-12-15
- Right-click shows only Format Extension… (the standard for every extension); the browser's own menu no longer appears.

## 1.2.0 — 2026-12-10
- When new data takes a moment to arrive (for example Tableau Server applying a filter), the chart fades and a small "Updating…" pill shows in the top-right corner until the new data is drawn. Quick refreshes and the first load look as before.

## 1.1.2 — 2026-12-10
- Tableau Desktop: no more self-reloads when Tableau is slow to answer (a reload there disconnects the extension for good); it waits instead, and if it still can't start, the message says to reopen the workbook instead of offering a Click to reload that couldn't work.

## 1.1.1 — 2026-11-17
- Fonts updated to Lato 2.015 with all nine weights (Hairline to Black, upright and italic); Light, Semibold and Black now use real font files, and Hairline, Thin and Heavy are new options in every Weight list.
- The Saudi riyal sign (⃁) now shows correctly everywhere (title, explanation, numbers, tooltips, Format dialog, saved pictures) instead of "?" or a box: the sign is bundled as a tiny font.

## 1.1.0 — 2026-11-16
- Title and explanation can show worksheet fields and parameters: {Sales}, {Sales.avg|K|1}, {Region}, {Region.count}, {Order Date.last}, <Parameter name>. Format → Title & text has Insert field / Insert parameter lists and a preview.

## 1.0.2 — 2026-11-15
- Dropdown: only the current value is shown in the selected colour in the open list; the other values use the normal text and background colours.

## 1.0.1 — 2026-11-15
- When Tableau refuses a value, the message under the control now shows what was sent and how Tableau describes the parameter (for diagnosing).
- Fixed: switching an integer (or any list) parameter whose values have aliases ("Display as") failed with "Error in parameters for command 'set-parameter-value' bad value: value-string". The alias is now sent, as Tableau's API requires for aliased list parameters; the selected value is also matched by alias. Dev preview: new "Scenario (integer with aliases)" data set.

## 1.0.0 — 2026-11-11
- First version.
