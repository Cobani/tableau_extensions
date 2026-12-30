# Changelog — KPI Card

All user-visible changes to this extension. Newest first. The version is the `extension-version` in `kpiCard.trex`.

## 2.14.1 — 2026-12-30
- Renaming a field or parameter in Tableau no longer breaks the chart: its settings, {Field} texts and formulas follow the new name, also when it was renamed while the dashboard was closed.

## 2.14.0 — 2026-12-29
- Rounded corners for the background (Format → Card → Background → Rounded corners), 25 px by default; 0 = square. Only a visible background is rounded, also in saved pictures.

## 2.13.0 — 2026-12-29
- Bottom text in a pill, as in the Data Table (Format → Bottom): Show as a pill for the change text, in the colors of the % change, and for each part of the custom text, in its own constant or dynamic color. With or without a dot. Off by default.

## 2.12.0 — 2026-12-27
- Custom text at the bottom of the card (Format → Bottom → Custom text): fields, parameters and the card's own values, in parts with their own color: constant, by + / −, by rules or from a field that returns a color code.

## 2.11.0 — 2026-12-27
- A measure without a value (NULL) shows - instead of the “Drag a date field…” message. Change the text in Format → Big number → When empty, show: 0, N/A, NULL….

## 2.10.0 — 2026-12-24
- Big number → Position → Custom: set the space above and below the big number yourself, in px. Middle stays the default.

## 2.9.0 — 2026-12-24
- Big number → Position → Under the title: no empty space between title and number, so low dashboard zones show the number instead of cutting it off. Middle stays the default.

## 2.8.1 — 2026-12-24
- Low zones: the card gives up its empty space (blank explanation line, padding) and then makes the text smaller (Big number → Shrink to fit), instead of cutting off the number.

## 2.8.0 — 2026-12-24
- A field in place of the % change (Format → % Change → Change value): put the measure on the Tooltip tile and pick it. Show it as a change (arrow, sign, colors) or as a plain value, with its own number format. Calculated change stays the default.

## 2.7.0 — 2026-12-22
- Tableau parameters as controls inside the chart (Format → Parameters): show or hide each one in the header next to the export button, or in a row above or below, as a dropdown, tabs, buttons, pills, toggle or stepper. Off by default.

## 2.6.3 — 2026-12-22
- Tooltips always stay inside the zone: one bigger than the zone is laid out in columns, wrapped or made slightly smaller instead of being cut off.

## 2.6.2 — 2026-12-17
- Close in the ! panel now closes it.
- Reload in the ! panel now refreshes the data in place instead of reloading the frame, which could leave the extension unable to reconnect to Tableau.

## 2.6.1 — 2026-12-15
- Right-click shows only Format Extension… (the standard for every extension); the browser's own menu no longer appears.

## 2.6.0 — 2026-12-10
- Calculated KPI (Format → Big number): show a formula of the Measure and Tooltip-tile measures, e.g. [Net Sales] / [Orders]. Month to date and last month add each field up first and divide once, like SUM(a) / SUM(b) in Tableau. Empty by default, so existing cards look the same.

## 2.5.0 — 2026-12-10
- When new data takes a moment to arrive (for example Tableau Server applying a filter), the chart fades and a small "Updating…" pill shows in the top-right corner until the new data is drawn. Quick refreshes and the first load look as before.

## 2.4.2 — 2026-12-10
- Tableau Desktop: no more self-reloads when Tableau is slow to answer (a reload there disconnects the extension for good); it waits instead, and if it still can't start, the message says to reopen the workbook instead of offering a Click to reload that couldn't work.

## 2.4.1 — 2026-11-17
- Fonts updated to Lato 2.015 with all nine weights (Hairline to Black, upright and italic); Light, Semibold and Black now use real font files, and Hairline, Thin and Heavy are new options in every Weight list.
- The Saudi riyal sign (⃁) now shows correctly everywhere (title, explanation, numbers, tooltips, Format dialog, saved pictures) instead of "?" or a box: the sign is bundled as a tiny font.

## 2.4.0 — 2026-11-16
- Title and explanation can show worksheet fields and parameters: {Sales}, {Sales.avg|K|1}, {Region}, {Region.count}, {Order Date.last}, <Parameter name>. Format → Title & text has Insert field / Insert parameter lists and a preview.

## 2.3.1 — 2026-11-15
- One date in the data: the card shows the big number on its own (the chart area collapses) instead of a message box that could cover it on small zones.

## 2.3.0 — 2026-11-10
- New: brand theme section in the Presets tab.
- New: use Tableau's own tooltip (Format → Card → Interaction), trend-line hover = that date's row, elsewhere = latest date.
- New: Save as picture button (Format → Card → Export), saves the card as a PNG.
- Format dialog: Undo and Redo (buttons and Ctrl/Cmd+Z), and a search box that finds a setting on any tab.
- New Presets tab: save a look and reuse it in other worksheets or workbooks (export / import as a file or via the clipboard, My presets in this browser).
- The extension now has its own icon in Tableau (remove and re-add the extension to see it).
- New option Click selects in Tableau (Card tab, off by default): click the card or a trend line point to select its date so dashboard actions fire.
- Added a local preview page (dev/preview.html) with test data sets, for trying the card without Tableau.
- New setting Format → Card → Maximum rows: the extension reads at most this many rows from the worksheet (default 1,000; 0 = all) and shows a note in the corner when rows were left out.
- Leftovers of the old last-render cache are deleted from the browser.
- Errors now show a small ! mark in the corner with details you can copy for support, instead of pointing to the browser console.
- Dynamic number scale adds T for trillions; number formatting, settings loading and pill-name matching now come from one shared, tested library used by every extension.

## 2.2.0 — 2026-11-04
- Measures on Tableau's Tooltip tile now appear in the hover tooltip, each with its own name, number format and colors (single color, positive/negative, or conditional rules).
- Tooltip measure names, values and heading can have their own font, size, weight and italic.

## 2.1.2 — 2026-11-02
- Date columns are found even when the Date tile's field isn't reported (published data sources).
- Fields are matched to columns across published data sources and renamed fields; unmatched ones are filled by role.
- A field match that misses the date is no longer cached, and the Marks card is re-checked after a cached first draw.
- More reliable start-up: if Tableau rejects the connection, a file fails to load or Tableau is slow to answer, the extension reloads itself (up to 3 times) and offers a manual reload after 90 seconds.

## Earlier
- Developed in the former per-extension repository.
