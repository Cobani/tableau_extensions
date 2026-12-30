# Calendar Filter — changelog

## 1.2.1 — 2026-12-30
- Renaming a field or parameter in Tableau no longer breaks the chart: its settings, {Field} texts and formulas follow the new name, also when it was renamed while the dashboard was closed.

## 1.2.0 — 2026-12-29
- Rounded corners for the background (Format → Look → Zone → Rounded corners), 25 px by default; 0 = square. Only a visible background is rounded, also in saved pictures.

## 1.1.3 — 2026-12-17
- Close in the ! panel now closes it.
- Reload in the ! panel now refreshes the data in place instead of reloading the frame, which could leave the extension unable to reconnect to Tableau.

## 1.1.2 — 2026-12-16
- Finds the date filter when its field name doesn't say 'date' (e.g. effective_dt) and the filter is on 'Use all': it now checks the field's data type. Preview: new 'useall' data set.

## 1.1.1 — 2026-12-15
- Right-click shows only Format Extension… (the standard for every extension); the browser's own menu no longer appears.

## 1.1.0 — 2026-12-10
- When new data takes a moment to arrive (for example Tableau Server applying a filter), the chart fades and a small "Updating…" pill shows in the top-right corner until the new data is drawn. Quick refreshes and the first load look as before.

## 1.0.5 — 2026-12-10
- Tableau Desktop: no more self-reloads when Tableau is slow to answer (a reload there disconnects the extension for good); it waits instead, and if it still can't start, the message says to reopen the workbook instead of offering a Click to reload that couldn't work.

## 1.0.4 — 2026-11-30
- Removed the 1.0.2 parameter-mode special case: the empty-sheet fix in 1.0.3 covers it.
- Exact Date filters: when Tableau ticks none of the dates sent (filter left on 'Select from list' with nothing selected), the dates are re-sent in another form until one is taken.

## 1.0.3 — 2026-11-30
- Loads when the sheet has no rows (it showed 'Could not read the data': 0 is invalid value for range).

## 1.0.2 — 2026-11-30
- Start / End from parameters: works when nothing is on the Start date / End date tiles (it showed 'Could not read the data').

## 1.0.1 — 2026-11-23
- New defaults: compact 20 px text box (9 px text, “All Dates”), 12 px regular title in grey, small calendar window, no padding around the box.

## 1.0.0
- New extension: a text box with the dates chosen; a click opens a calendar window (Tableau's dialog, not limited to the zone) to filter by year, month, week or day.
- Sets the date filter on the sheet's Filters shelf (Exact Date values or a range of dates), so the choice shows in the Filters pane and is saved with the workbook.
- Start date and End date tiles (FIXED calculations such as {MIN([Date])} / {MAX([Date])}): the calendar always shows every date between them.
- Single values, ranges (Shift-click or drag) and several values (Ctrl/⌘-click); Toggle, Single value and Range-only click behaviours; how-to line at the bottom.
- Week numbers in the Week view; weeks start on Sunday (Monday or Saturday in Format).
- Quick ranges (Today … Last year), counted back from today or the End date.
- Null dates: Include, Exclude or Only, with a default.
- Apply / Cancel, or Live mode that filters on every click.
- Any accent colour, a 24 px text box, presets and brand themes.
