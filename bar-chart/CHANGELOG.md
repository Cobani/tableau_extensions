# Changelog — Bar Chart

All user-visible changes to this extension. Newest first. The version is the `extension-version` in `bar-chart.trex`.

## 1.15.1 — 2026-12-30
- Value labels of 0 stand above the axis like the other labels (Place: Outside, at the end) instead of under it, on the dates.

## 1.15.0 — 2026-12-30
- Date labels: dates under vertical bars no longer get crowded. New default for date axes: months at their first bar with the year below; the step moves between days, months, quarters and years to fit the room.
- Format → Dimension Axis → Date labels: choose A months, B month blocks with a year bracket, C day with the month when it changes, D first, last and highest only, or a name under every bar as before. Charts with their own date format, angled or vertical names, or pills stay as they were.

## 1.14.1 — 2026-12-30
- Renaming a field or parameter in Tableau no longer breaks the chart: its settings, {Field} texts and formulas follow the new name, also when it was renamed while the dashboard was closed.

## 1.14.0 — 2026-12-30
- Active periods (Format → Active Periods): thin bars under the chart show when each promotion, campaign or other value was active, from its start date to its end date. Drop the field and its two dates on Tableau’s Detail tile and pick them. Periods that overlap go on separate rows; hover one for its name and dates, and the bars’ tooltip lists the periods active there. Names, colors, size and exact-day ends can be set. Off by default.

## 1.13.0 — 2026-12-29
- Rounded corners for the background (Format → Card → Background → Rounded corners), 25 px by default; 0 = square. Only a visible background is rounded, also in saved pictures.

## 1.12.0 — 2026-12-23
- Background by a field (Format → Background): drop a field such as a phase, season or campaign on Tableau’s Detail tile and pick it, and the plot is painted in colored zones, one per value, with the names under the chart and in the tooltip. Opacity, colors and name placement can be changed. Off by default.

## 1.11.0 — 2026-12-22
- Tableau parameters as controls inside the chart (Format → Parameters): show or hide each one in the header next to the export button, or in a row above or below, as a dropdown, tabs, buttons, pills, toggle or stepper. Off by default.

## 1.10.0 — 2026-12-22
- Small multiples: new “Show panels” setting (Grouping, Breakdown & Drill tab). “One at a time” shows one panel in the full space and rotates through the others, automatically every few seconds or with arrows and dots. “All together” stays the default, so existing dashboards look the same.

## 1.9.3 — 2026-12-22
- Tooltips always stay inside the zone: one bigger than the zone is laid out in columns, wrapped or made slightly smaller instead of being cut off.
- Long values no longer run out of the tooltip box.

## 1.9.2 — 2026-12-17
- Close in the ! panel now closes it.
- Reload in the ! panel now refreshes the data in place instead of reloading the frame, which could leave the extension unable to reconnect to Tableau.

## 1.9.1 — 2026-12-15
- Format → Tooltip & Actions: Show hidden bars button for bars hidden with the old right-click menu.

## 1.9.0 — 2026-12-15
- Right-click now shows only Format Extension… (the standard for every extension); the old right-click menu and its shortcuts are gone.

## 1.8.0 — 2026-12-13
- Panels: new “Space below title” setting (Grouping tab) sets the gap between each panel title and its chart; default 4 px keeps existing dashboards as they were.

## 1.7.1 — 2026-12-13
- Fix: Value Text → Stacked bars → "Total at the end of each stack" now works for the left-right / up-down (diverging) layout: each side gets its own total at its outer end, shown as a positive number like the axis and the segment labels. The end segment's label moves inside the bar to make room, as in stacked layouts.

## 1.7.0 — 2026-12-10
- When new data takes a moment to arrive (for example Tableau Server applying a filter), the chart fades and a small "Updating…" pill shows in the top-right corner until the new data is drawn. Quick refreshes and the first load look as before.

## 1.6.2 — 2026-12-10
- Tableau Desktop: no more self-reloads when Tableau is slow to answer (a reload there disconnects the extension for good); it waits instead, and if it still can't start, the message says to reopen the workbook instead of offering a Click to reload that couldn't work.

## 1.6.1 — 2026-11-30
- Fix: the Stack order setting now shows on the Chart Type tab (1.6.0 built it but didn't place it on the tab).

## 1.6.0 — 2026-11-30
- New Stack order setting (Chart Type tab, stacked / 100% / overlapping layouts): data order, reverse, largest or smallest total at the base, name A–Z / Z–A, or a custom order with up/down buttons. The legend follows the stack order.

## 1.5.2 — 2026-11-30
- Sort: new options Size, largest first / smallest first, which order the bars by absolute value (-90, 80, 100 → 80, -90, 100).

## 1.5.1 — 2026-11-30
- Sort by Date (oldest/newest first) now works when the axis is a date part such as WEEK ("Week 49"), MONTH, QUARTER or weekday, not only real dates.

## 1.5.0 — 2026-11-29
- Scroll: Bars → Width and spacing → Enable scroll, then pick how many bars show at once; scroll with the mouse wheel or the scroll bar under the chart (beside it with horizontal bars). Off by default.

## 1.4.0 — 2026-11-17
- Fonts updated to Lato 2.015 with all nine weights (Hairline to Black, upright and italic); Light, Semibold and Black now use real font files, and Hairline, Thin and Heavy are new options in every Weight list.
- Dimension tile takes up to 8 fields (was 6).

## 1.3.3 — 2026-11-17
- Names between the two sides wrap when they don't fit (long single words break too); left-right layout wraps them as well.

## 1.3.2 — 2026-11-17
- Diverging up-down with names between the two sides: Category axis Direction (Horizontal / Angled / Vertical) now applies.

## 1.3.1 — 2026-11-17
- The Saudi riyal sign (⃁) now shows correctly everywhere (title, explanation, numbers, tooltips, Format dialog, saved pictures) instead of "?" or a box: the sign is bundled as a tiny font.

## 1.3.0 — 2026-11-16
- Title and explanation can show worksheet fields and parameters: {Sales}, {Sales.avg|K|1}, {Region}, {Region.count}, {Order Date.last}, <Parameter name>. Format → Title & text has Insert field / Insert parameter lists and a preview.

## 1.2.3 — 2026-11-16
- Workbook format follows the pill's own format (right-click the pill → Format…) when it has one, over the field's default number format (Tableau 2025.1+).

## 1.2.2 — 2026-11-16
- Workbook format now works everywhere: Tableau's number format (prefix/suffix, decimals, separators, K/M/B, %, negatives) is read per measure and applied to summed bars, totals, groups, tooltips, lines and axis ticks, not only to single-row bars.

## 1.2.1 — 2026-11-15
- More space between the title and the chart, matching Line Chart (default 'Space above chart' 10 px, plot top margin 8 px).

## 1.2.0 — 2026-11-10
- Small multiples: new 'Small multiples' group on the Grouping tab (Split by, minimum panel width for automatic columns, axis labels on outer panels only, show at most N panels with a 'Showing N of M panels' note). Defaults keep today's look.
- New: dated event markers. With a date on the Dimension tile, Gridlines & Target → Events draws a labelled line at the bar holding each event date (hover shows label and date). Empty by default.
- Presets tab: apply a brand theme or save this chart's look as a theme (shared with the other extensions).
- Optional Tableau tooltip: Tooltip & Actions → Use Tableau's tooltip shows the tooltip designed in Tableau (Tableau 2024.2 or newer); off by default.
- Save as picture: the export menu now also saves the chart as a PNG (Export tab: Save as picture button).
- Format dialog: Undo and Redo (buttons and Ctrl/Cmd+Z), and a search box that finds a setting on any tab.
- The extension now has its own icon in Tableau (remove and re-add the extension to see it).
- New setting Format → Card → Maximum rows: the extension reads at most this many rows from the worksheet (default 1,000; 0 = all) and shows a note in the corner when rows were left out.
- Chart data is no longer kept in the browser between visits (the last-render cache is removed; old entries are deleted).
- Errors now show a small ! mark in the corner with details you can copy for support, instead of pointing to the browser console.
- Dynamic number scale adds T for trillions; number formatting, settings loading and pill-name matching now come from one shared, tested library used by every extension.

## 1.1.3 — 2026-11-10
- Progress bars can fill up to the total of all bars or a Detail-tile measure.

## 1.1.2 — 2026-11-02
- Left-right sides follow the data order or a per-value pick.
- Fixed the line tooltip showing "—" instead of the line value.
- Value Text, Stacked bars: "Total in the legend" adds a Total legend item.
- "Use shared format" moved to Values on the line; the line's own format now applies to line values, legend totals and the line axis.
- More reliable start-up: if Tableau rejects the connection, a file fails to load or Tableau is slow to answer, the extension reloads itself (up to 3 times) and offers a manual reload after 90 seconds.

## Earlier
- Developed in the former per-extension repository.
