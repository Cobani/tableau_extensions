# Line Chart — Tableau Viz Extension

A line and area chart for any number of measures over a date: each measure is a line or an area, with an optional
Color dimension, stacked and 100% areas, a dual axis, reference lines, a band between two measures, a forecast zone
and an interactive legend. The icon, title, explanation and card options are the same as **KPI Card 3** and
**Waterfall**, and so is the number formatting.

<p>
  <img src="examples/example-1.png" alt="Line Chart example 1" width="100%">
</p>
<p>
  <img src="examples/example-2.png" alt="Line Chart example 2" width="100%">
</p>

```
line-chart.trex  manifest: Marks card tiles + "Format Extension" button
index.html       chart page
chart.css/js     header, legend, data reading, chart drawing, crosshair tooltip
configure.*      Format dialog (every option below)
config.js        shared defaults, palettes, number formatting
icons.js, icons/extension/ the 14 Figma icons from *Icons for Extension* (same files as KPI Card)
../shared/ API library, Lato fonts and timing.js, shared by every extension in the repo
../serve.sh    local server (repo root) on :8766, also lists Tableau shape palettes
dev/             browser preview with sample data (no Tableau needed)
```

## Run it

```bash
cd .. && chmod +x serve.sh && ./serve.sh     # from the tableau_extensions repo root
```

In Tableau Desktop (2024.2+): Marks card → mark type dropdown → **Add Extension** → **Access Local Extensions** →
`line-chart.trex` (in the `tableau-extensions` folder; it loads the extension from GitHub Pages).

To try it without Tableau, open <http://localhost:8766/line-chart/dev/preview.html>. It has seven sample data sets (monthly flows
with areas, lines and a dual axis; orders by channel with a Color dimension; actual + forecast with a band;
daily raw order values with exact dates and weekend gaps; YEAR + MONTH pills as percentages; negative values; no date)
and opens the Format dialog next to the chart. Each data set keeps its own settings; some start with settings that
show off a feature. **Reset settings** brings those back.

| Marks card tile | What to drop | Drives |
| --- | --- | --- |
| **Date** | one or more date fields at any level (YEAR, QUARTER, MONTH, WEEK, DAY, exact date), or any other dimension (up to 4) | the horizontal axis. Several date parts (e.g. YEAR + MONTH) are combined and sorted by date whatever order you drop them in |
| **Measures** | one measure per series, dropped **one at a time** (up to 20) | the lines and areas, in the order of the pills on the tile |
| **Color** | one dimension (optional) | splits every measure into one series per member, e.g. by channel |
| **Detail** (Tableau's) | a dimension with a few values (optional) | the background zones, once picked in Format → Background |

- Rows that share the same date (and Color member) are added up.
- Missing values leave a gap, connect across, or count as zero (Format → Series → Chart).
- With exact dates you can space points by their real distance in time instead of evenly.
- If Tableau delivers the measures as *Measure Names / Measure Values*, the extension pivots them back. Nothing to do.

## Interacting

- **Hover** anywhere in the chart: a crosshair snaps to the nearest date and the tooltip lists every series at that
  point with full, unabbreviated values (Tableau's own format when the point is a single value), plus the stacked
  total, each area's share with 100% stacking, and the band range. Under each series: the change vs the previous
  point (↗ +3.25%, KPI Card arrows, coloured good / bad) and the previous value — set per series on the Series tab.
- **Tableau's tooltip** (Format → Legend & tooltip → *Use Tableau's tooltip*, off by default): hovering shows the tooltip
  you designed in Tableau (Worksheet → Tooltip, including viz in tooltip) instead of this extension's box; the hover line
  stays. With a Color dimension or several measures it uses the series nearest the pointer, else the first row of that
  date. Needs Tableau 2024.2 or newer; older versions keep the extension's own tooltip.
- **Save as picture** (Format → Export → *Save as picture button*, on by default): the export button's menu also saves
  the whole chart (title, legend, plot) as a PNG picture.
- **Brand theme** (Format → Presets → last group): apply a theme file, pasted theme or one of your saved themes, or save
  this chart's look as a theme.
- **Click** a point (Format → Legend & tooltip → *Click selects in Tableau*, off by default): selects that date, and
  the series under the mouse when there is a Color dimension, in Tableau, so dashboard filter and highlight actions
  fire. Click it again, click empty space or press Escape to clear.
- **Legend**: click an item to hide or show that series, hover to highlight it, double-click to format it. Hiding
  is for this session only; to hide a series for everyone, set it to *Hidden* in Format → Series.
- **Right-click** anywhere → *Format Extension…* (the only item, as in every extension). **Double-click** a line
  opens its settings directly.
- **Format Extension** button at the bottom of the Marks card opens the same dialog.

In the dialog, the **↶ / ↷** buttons in the footer (or Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z) step back and forward through your changes; a slider drag or a typed number counts as one step. The search box above the tabs finds a setting on any tab: type two or more letters, click a result, and the dialog opens that tab and highlights the setting.

The dialog is modeless, so the chart updates as you change things. **Cancel** undoes everything since the dialog
opened, and **Reset tab** restores the defaults for that tab.

| Tab | Options |
| --- | --- |
| Icon | as KPI Card 3: built-in Figma icons, Tableau shapes, upload, size, colour. Default icon: line chart |
| Title & text | as KPI Card 3. An empty title shows the measure names ("Revenue vs Returns") |
| Series | pick **All series (defaults)** or one series, then: label · **draw as line, area or hidden** · colour (or the palette colour) · **left or right axis** (dual axis) · width · solid / dashed / dotted · straight / smooth / step · **dash the last N segments** (e.g. an incomplete month) · markers (none, every point, last, highest and lowest) and their size · **value labels** (none, last value right of the line, every point, highest and lowest, first and last) with size, weight and colour · **tooltip change** vs the previous point (as KPI Card's % Change: show, % or pp change, 0–1 ratio, decimals, increase is good, previous value, positive / negative / no-change colours). **Chart:** palette (House, Tableau 10, Color blind, Blues, Warm), missing values, even or by-date spacing |
| Areas | overlap · **stacked** · **100% stacked** · fill opacity · gradient fill · outline on/off · a quick line / area / hidden switch for every series |
| Reference lines | any number of horizontal lines: **constant (target)**, average, median, min, max or latest value, of one series or of every visible series on an axis · label, show value, label side, colour, width, style, text size. **Band between two measures:** pick a lower and an upper measure (e.g. *Forecast Low* / *Forecast High*), name, colour, opacity, hide the two lines, dashed edges. **Forecast / projection:** pick the first forecast point; from there lines are dashed on a shaded background with a label |
| Axes | **Left and right axis**, each: starts at zero / close to the data (room around the data, %) / fixed value · fixed or automatic maximum · tick count · title (e.g. *Revenue (M)*) · font, size, weight, colour · axis line · own number format or the shared one (which follows the series' format when every series on that axis has the same one). **Horizontal:** labels on/off, horizontal / angled / vertical (labels that don't fit are skipped; the last point is always labelled), **date format** (*As Tableau writes it*, Jan 2026, Jan 26, Q1 2026, 05/01/2026, 2026-01-05 … — also changes the date in the tooltip; works with full dates and with YEAR / QUARTER / MONTH / DAY pills that include YEAR), title, font, axis line, tick marks |
| Lines | horizontal gridlines, vertical gridlines, zero line, hover crosshair: each with show, colour, width, solid / dashed / dotted |
| Background | **colour the plot by a field** (see below): field, opacity, where a zone starts, colour per value, zone names, tooltip row |
| Legend & tooltip | legend on/off, top / bottom / right, alignment, click to hide / show, **latest value** next to each name, font · tooltip on/off, row order, full numbers, stacked total · fade other series on legend hover · right-click menu |
| Numbers | K / M / B / Dynamic / full / Percentage / Percentage dynamic / workbook format · 0–1 ratio · decimals · unit text and position · "+" on positive values · negatives as −201.4, -201.4 or (201.4) · **formats for some series**: add as many as needed, each for one series or a group of series (e.g. *Amounts* in K, *Rates* in %); with a Color dimension and several measures, a whole measure can be picked, so members that appear later get it too. One series' format can also be set on the Series tab · chart font |
| Card | as KPI Card 3: padding, space above the chart, dashed divider, background colour and opacity · **rounded corners** of the background (25 px by default) |

### Areas, stacking and the axes

Areas always fill down to zero, so an axis with an area on it starts at zero even when set to *Close to the data*.
Stacking happens per axis, in Marks card order. With **100% stacked**, the areas take the left axis (0–100%) and any
lines move to the right axis.

### Event markers

Format → Reference lines → **Events**: add a date, a short label and (optionally) a colour; the chart draws a vertical
line at that date with the label at the top or bottom of the plot. On a date axis the line is placed between the
neighbouring points (at its real distance with *Spacing: By date*); on any other x axis it sits at the first x value that
reads as a date on or after the event. Dates outside the chart are not drawn. Labels never overlap: a label that would
touch another drops to the next row (3 rows), then is cut with "…" (hover the line for the full label and date).
Shared colour, line style and label size are below the list. No events listed means nothing is drawn.

### Background by a field

Paints the plot in soft coloured zones, one per value of a field: a phase, a season, a campaign, before / after. Drop the
field on Tableau's own **Detail** tile, then pick it in *Format → Background → Field* (a field on Tooltip or on the
Date tile works too). Neighbouring points with the same value share a zone; if one point has several values, the most
frequent one is used, and Null is not painted. In the same tab: opacity, a colour or “not painted” per value, where a zone starts, the zone names
(under the chart, inside at the top or bottom) and the row in the tooltip. A new field on Detail splits the rows, so averages and
distinct counts can change unless each date has a single value of it. Off until a field is picked.

### Small multiples

Format → Series → **Small multiples**. *Split by Color dimension* draws one small chart per Color member (same x axis,
shared value axis unless you switch it off, titled with the member name); *Split by Measure* draws one per measure,
each with its own scale. Columns 0 = automatic (panels at least about 220 px wide). Value labels sit on the first column
(shared axis), x labels on the bottom row, one legend for all. Hover, crosshair, click-to-select and tooltips work in the
panel under the pointer. More than 24 panels: the first 24 are drawn and a note says "Showing 24 of N panels".

### Presets tab

The last tab of the Format window saves and loads every setting of the chart. **Export** a preset as "Look only" (leaves out per-series colours, styles and number formats, the band's lower / upper series, the forecast start, title and explanation text, export file name) or "Everything"; download it as .json, copy it, or keep it under **My presets** on this computer. **Import** from a file or pasted text; "Keep this chart's…" keeps the sheet-specific settings. Presets store only values that differ from the defaults, and carry a version so older files keep working.

## Fields and parameters in the title

The title and the explanation can show parameter values (`<Parameter name>`) and worksheet fields (`{Sales}`, `{Sales.avg|K|1}`, `{Region}`, `{Region.count}`, `{Order Date.last}`). *Format → Title & text* has *Insert field…* / *Insert parameter…* lists and a preview. The full list is in the [main README](../README.md#fields-and-parameters-in-titles).

## Parameters in the chart

*Format → Parameters* shows Tableau parameters as controls in the header, next to the export button, or in a row above or below the chart. Tick the ones to show; each has its own style (dropdown, tabs, segmented buttons, pills, toggle, stepper), values, labels and colors. Off by default. More in the [main README](../README.md#parameters-in-the-chart).

## Settings and deploying

Series settings are stored by the pill's name (e.g. `SUM(Revenue)`), or `SUM(Orders) · Channel` with a Color
dimension. Everything is saved in the workbook.

**Renaming pills.** Renaming a measure pill (double-click, type `//New name`, Shift+Enter) keeps its settings, its
Color-member settings, and the band and reference lines that use it: the chart remembers the pill names it last saw,
and a name that disappears while a new one appears in the same place is treated as a rename. The data column is then
found by position when Tableau reports it under another name (the console logs *matched renamed fields by position*).

1. The Tableau Extensions API library is bundled in `../shared/lib/tableau.extensions.1.17.0.min.js` (shared by all extensions, no CDN). To upgrade, replace that file and update the `<script>` path in `index.html` and `configure.html`.
2. Hosting is GitHub Pages (repo `Cobani/tableau_extensions`, folder `line-chart/`). Run `python3 stamp-versions.py` (repo root) before every commit so browsers never mix old and new files.
3. Add the URL to the Tableau Server/Cloud extension safe list. `dev/` doesn't need to be deployed.

Tableau reads the `.trex` only when the extension is added, so after editing it, remove the extension and add it again.

### Load timings (debug)

To see where load time goes, open the dashboard, open DevTools, pick this extension's frame in the Console's context dropdown, run `localStorage.setItem('extDebug', '1')` and reload. Each load then prints a table of steps (page received, API library loaded, Tableau handshake, fields received, data received with row count, cached/live result drawn) plus every file with its download time and whether it came from the browser cache. Later refreshes (filters etc.) print one line each. `extTimings()` prints the table on demand; `localStorage.removeItem('extDebug')` turns it off. In the dev preview, add `?debug` to the URL instead.

## Data limit, errors and privacy

- **Maximum rows.** The extension reads at most 1,000 rows from the worksheet by default. Change it in *Format → Card → Maximum rows* (0 = all rows). When rows are left out, a note in the bottom-left corner says "Showing the first N rows".
- **Errors.** If something goes wrong, a small **!** mark appears in the bottom-right corner. Click it for details you can copy (extension version, Extensions API version, the error) and a Reload button.
- **Nothing is kept in the browser.** The chart is always drawn from live worksheet data; no data is stored between visits.
- **What changed in each version:** [CHANGELOG.md](CHANGELOG.md).
