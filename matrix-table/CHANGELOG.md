# Changelog — Matrix Table

All user-visible changes to this extension. Newest first. The version is the `extension-version` in `matrix-table.trex`.

## 1.7.1 — 2026-12-30
- Renaming a field or parameter in Tableau no longer breaks the chart: its settings, {Field} texts and formulas follow the new name, also when it was renamed while the dashboard was closed.

## 1.7.0 — 2026-12-29
- Rounded corners for the background (Format → Card → Background → Rounded corners), 25 px by default; 0 = square. Only a visible background is rounded, also in saved pictures.

## 1.6.0 — 2026-12-22
- Tableau parameters as controls inside the chart (Format → Parameters): show or hide each one in the header next to the export button, or in a row above or below, as a dropdown, tabs, buttons, pills, toggle or stepper. Off by default.

## 1.5.2 — 2026-12-22
- Tooltips always stay inside the zone: one bigger than the zone is laid out in columns, wrapped or made slightly smaller instead of being cut off.

## 1.5.1 — 2026-12-17
- Close in the ! panel now closes it.
- Reload in the ! panel now refreshes the data in place instead of reloading the frame, which could leave the extension unable to reconnect to Tableau.

## 1.5.0 — 2026-12-15
- Right-click now shows only Format Extension… (the standard for every extension); the old right-click menu and its shortcuts are gone.

## 1.4.0 — 2026-12-10
- When new data takes a moment to arrive (for example Tableau Server applying a filter), the chart fades and a small "Updating…" pill shows in the top-right corner until the new data is drawn. Quick refreshes and the first load look as before.

## 1.3.1 — 2026-12-10
- Tableau Desktop: no more self-reloads when Tableau is slow to answer (a reload there disconnects the extension for good); it waits instead, and if it still can't start, the message says to reopen the workbook instead of offering a Click to reload that couldn't work.

## 1.3.0 — 2026-12-02
- Fold groups: choose the fold icon (arrows, chevrons, +/−, boxed or circled +/−), its size and colour.

## 1.2.1 — 2026-11-17
- Fonts updated to Lato 2.015 with all nine weights (Hairline to Black, upright and italic); Light, Semibold and Black now use real font files, and Hairline, Thin and Heavy are new options in every Weight list.
- The Saudi riyal sign (⃁) now shows correctly everywhere (title, explanation, numbers, tooltips, Format dialog, saved pictures) instead of "?" or a box: the sign is bundled as a tiny font.

## 1.2.0 — 2026-11-16
- Title and explanation can show worksheet fields and parameters: {Sales}, {Sales.avg|K|1}, {Region}, {Region.count}, {Order Date.last}, <Parameter name>. Format → Title & text has Insert field / Insert parameter lists and a preview.

## 1.1.0 — 2026-11-10
- Presets tab: apply a brand theme or save this look as a theme.
- Option to show Tableau's own tooltip on cells (Tooltip & actions: Use Tableau's tooltip, off by default).
- Save as picture: PNG of the whole matrix in the export menu (Export tab: Save as picture button, on by default).
- Format dialog: Undo and Redo (buttons and Ctrl/Cmd+Z), and a search box that finds a setting on any tab.
- The extension now has its own icon in Tableau (remove and re-add the extension to see it).
- New setting Format → Card → Maximum rows: the extension reads at most this many rows from the worksheet (default 1,000; 0 = all) and shows a note in the corner when rows were left out.
- Chart data is no longer kept in the browser between visits (the last-render cache is removed; old entries are deleted).
- Errors now show a small ! mark in the corner with details you can copy for support, instead of pointing to the browser console.
- Dynamic number scale adds T for trillions; number formatting, settings loading and pill-name matching now come from one shared, tested library used by every extension.

## 1.0.3 — 2026-11-08
- Card background color now drives the frozen header fill; headers are transparent unless the matrix scrolls.

## 1.0.2 — 2026-11-02
- More reliable start-up: if Tableau rejects the connection, a file fails to load or Tableau is slow to answer, the extension reloads itself (up to 3 times) and offers a manual reload after 90 seconds.

## Earlier
- Developed in the former per-extension repository.
