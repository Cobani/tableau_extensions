<div align="center">

# Tableau Viz Extensions

**Twenty-one viz extensions for Tableau, built on the Tableau Viz Extensions API.**<br>
Drop fields on the Marks card, style everything from a Format dialog, no code in the workbook.

![Tableau Extensions API 1.17](https://img.shields.io/badge/Tableau%20Extensions%20API-1.17-1f77b4)
![Viz extensions](https://img.shields.io/badge/type-viz%20(worksheet)%20extensions-e8762d)
![No dependencies](https://img.shields.io/badge/dependencies-none-2ea44f)
![Hosted on GitHub Pages](https://img.shields.io/badge/hosted%20on-GitHub%20Pages-222)

[KPI Card](#kpi-card) · [KPI Card Multi](#kpi-card-multi) · [Waterfall](#waterfall) · [Line Chart](#line-chart) · [Bar Chart](#bar-chart) · [Matrix](#matrix) · [Data Lineage](#data-lineage)<br>
[Sankey](#sankey) · [Measure Sankey](#measure-sankey) · [Funnel](#funnel) · [Bullet & Gauge](#bullet--gauge) · [Cohort Grid](#cohort-grid) · [Treemap & Donut](#treemap--donut) · [Maturity Ladder](#maturity-ladder) · [Parameter Switcher](#parameter-switcher) · [Narrative Card](#narrative-card) · [Calendar Filter](#calendar-filter) · [Measure Values Matrix](#measure-values-matrix) · [Data Table](#data-table) · [Dot Plot](#dot-plot) · [Status Cards](#status-cards)

</div>

---

## Contents

- [The extensions](#the-extensions)
- [What every extension can do](#what-every-extension-can-do)
- [Fields and parameters in titles](#fields-and-parameters-in-titles)
- [Renaming fields](#renaming-fields)
- [Parameters in the chart](#parameters-in-the-chart)
- [Extension details](#kpi-card)
- [Getting started in Tableau](#getting-started-in-tableau)
- [Repository layout](#repository-layout)
- [Local development](#local-development)
- [Deploying](#deploying)
- [Author](#author)

## The extensions

| | Extension | What it draws | Marks card tiles | Manifest |
|---|---|---|---|---|
| <img src="kpi-card/examples/example-1.png" width="120"> | [**KPI Card**](#kpi-card) | Latest value, % / pp change and a trend line | Measure · Date | [`kpiCard.trex`](kpi-card/kpiCard.trex) |
| <img src="kpi-card-multi/examples/example-1.png" width="120"> | [**KPI Card Multi**](#kpi-card-multi) | A row of KPI cards, one per measure, in one zone | Measures · Date | [`kpiCardMulti.trex`](kpi-card-multi/kpiCardMulti.trex) |
| <img src="waterfall/examples/example-1.png" width="120"> | [**Waterfall**](#waterfall) | Start → changes → End bridge chart | Start · Changes · End · Breakdown | [`waterfall.trex`](waterfall/waterfall.trex) |
| <img src="line-chart/examples/example-1.png" width="120"> | [**Line Chart**](#line-chart) | Lines and areas over a date, dual axis | Date · Measures · Color | [`line-chart.trex`](line-chart/line-chart.trex) |
| <img src="bar-chart/examples/example-1.png" width="120"> | [**Bar Chart**](#bar-chart) | Every common bar design, with drill-down | Dimension · Measure · Line · Target | [`bar-chart.trex`](bar-chart/bar-chart.trex) |
| <img src="matrix-table/examples/example-1.png" width="120"> | [**Matrix**](#matrix) | Crosstab with heat map, totals and Excel export | Rows · Columns · Measure · Color | [`matrix-table.trex`](matrix-table/matrix-table.trex) |
| <img src="data-lineage/examples/example-1.png" width="120"> | [**Data Lineage**](#data-lineage) | Sankey-style lineage flow with search | Levels · Details | [`data-lineage.trex`](data-lineage/data-lineage.trex) |
| <img src="sankey/examples/example-1.png" width="120"> | [**Sankey**](#sankey) | Flow between levels, link thickness by a measure | Levels · Value | [`sankey.trex`](sankey/sankey.trex) |
| <img src="measure-sankey/examples/example-1.png" width="120"> | [**Measure Sankey**](#measure-sankey) | Flow between measures: you choose the level of each measure and what it comes from | Measures · Measure Names | [`measure-sankey.trex`](measure-sankey/measure-sankey.trex) |
| <img src="funnel/examples/example-1.png" width="120"> | [**Funnel**](#funnel) | Stages of a process with conversion and drop-off | Stages (measures) or Stage · Value | [`funnel.trex`](funnel/funnel.trex) |
| <img src="bullet-gauge/examples/example-1.png" width="120"> | [**Bullet & Gauge**](#bullet--gauge) | Actual against target with ranges, as bullets, gauges or progress bars | Category · Actual · Target · Ranges · Comparison | [`bullet-gauge.trex`](bullet-gauge/bullet-gauge.trex) |
| <img src="cohort-grid/examples/example-1.png" width="120"> | [**Cohort Grid**](#cohort-grid) | Retention triangle: cohorts by periods since start, shaded by value | Cohort · Period · Value · Cohort size | [`cohort-grid.trex`](cohort-grid/cohort-grid.trex) |
| <img src="treemap-donut/examples/example-1.png" width="120"> | [**Treemap & Donut**](#treemap--donut) | Composition of a whole as a treemap, donut or pie, with drill-down | Category · Size · Colour | [`treemap-donut.trex`](treemap-donut/treemap-donut.trex) |
| <img src="maturity-ladder/examples/example-1.png" width="120"> | [**Maturity Ladder**](#maturity-ladder) | Amounts falling due per time bucket, stacked by group, with a running total | Maturity date · Amount · Group · Item | [`maturity-ladder.trex`](maturity-ladder/maturity-ladder.trex) |
| <img src="parameter-switcher/examples/example-1.png" width="120"> | [**Parameter Switcher**](#parameter-switcher) | Tabs, buttons, pills, a toggle or a stepper that set a Tableau parameter | Options (optional) | [`parameter-switcher.trex`](parameter-switcher/parameter-switcher.trex) |
| <img src="narrative-card/examples/example-1.png" width="120"> | [**Narrative Card**](#narrative-card) | Sentences you write, with live numbers, changes and conditions inside | Measures · Date | [`narrative-card.trex`](narrative-card/narrative-card.trex) |
| <img src="calendar-filter/examples/example-1.png" width="120"> | [**Calendar Filter**](#calendar-filter) | A text box that opens a calendar window and sets the date filter on the Filters shelf (year, month, week or day) | Start date, End date | [`calendar-filter.trex`](calendar-filter/calendar-filter.trex) |
| <img src="measure-values-matrix/examples/example-1.png" width="120"> | [**Measure Values Matrix**](#measure-values-matrix) | Measure Names / Measure Values as a matrix with measure groups, expand / collapse and roll-up rules | Rows · Columns · Measure Values | [`measure-values-matrix.trex`](measure-values-matrix/measure-values-matrix.trex) |
| <img src="data-table/examples/example-1.png" width="120"> | [**Data Table**](#data-table) | A table with sort and filter in every header, expandable sub-levels, pills, markers, bars and a total row | Columns · Sub-levels · Extra fields | [`data-table.trex`](data-table/data-table.trex) |
| <img src="dot-plot/examples/example-1.png" width="120"> | [**Dot Plot**](#dot-plot) | Before / during / after as dots on one axis, with headline changes | Rows · Values · Dots · Weight | [`dot-plot.trex`](dot-plot/dot-plot.trex) |
| <img src="status-cards/examples/example-1.png" width="120"> | [**Status Cards**](#status-cards) | KPI cards with a status pill, change against a target, trend line and a link row | Values · Card · Compare with · Date · Tooltip (status) | [`status-cards.trex`](status-cards/status-cards.trex) |

## What every extension can do

- **Format dialog for everything.** Open it with **Format Extension** on the Marks card (or right-click → **Format Extension…**, the only right-click item in every extension). The chart updates live behind it; **Cancel** undoes everything since it opened and **Reset tab** restores that tab's defaults. It stays on top of Tableau.
- **Card header** shared by all extensions: an icon (built-in icon set, Tableau shape palettes or your own upload), a title and an explanation line, each with full font control. Titles and explanations can show parameter values and worksheet fields: `<Parameter name>`, `{Sales}`, `{Region.count}` (see [below](#fields-and-parameters-in-titles)).
- **One number formatter** across the family: K / M / B / Dynamic / full / Percentage / workbook format, decimals, unit text, `+` sign, and negatives as `−201.4`, `-201.4` or `(201.4)`. Tooltips show full, unabbreviated values.
- **Settings live in the workbook.** They travel with it when you publish to Tableau Server, and new options always come with defaults so older workbooks keep working.
- **Works with dashboard actions.** A click selects marks in Tableau, so filter, highlight and go-to-sheet actions fire: a bar, node or cell (Bar Chart, Data Lineage, Matrix), a point or series (Line Chart), a breakdown segment (Waterfall), a card or a date on its trend line (KPI cards). It is a setting in each Format dialog; in Line Chart, Waterfall, Matrix and the KPI cards it is off until you switch it on.
- **Fast loading.** Tableau API calls are kept to a minimum (important when a dashboard has many extensions), shared files are downloaded once for all extensions, and a slow or rejected start-up is retried automatically, up to three times.
- **A row limit you control.** Each extension reads at most **1,000 rows** from the worksheet by default. *Format → Card → Maximum rows* changes it (0 = all rows). When rows are left out, a small note in the corner of the chart says so.
- **Nothing kept in the browser.** Chart data is never stored between visits; only your own Format-dialog presets are.
- **Presets everywhere.** Every Format dialog has a Presets tab: save a look and reuse it in another worksheet or workbook, as a file, via the clipboard or from *My presets*.
- **Brand themes.** The Presets tab of every extension can apply one theme file (colours, fonts, card style, number format), so a dashboard built from several extensions looks like one product. Two themes are bundled (Default, Midnight); you can save your own and they are offered in every extension.
- **Save as picture.** Every extension can save itself as a PNG: from the export menu where there is one, otherwise from a button that appears on hover (switch it on under *Format → Card → Export*).
- **Tableau's own tooltip, if you prefer it.** *Use Tableau's tooltip* (off by default) shows the tooltip you design in Tableau, including viz in tooltip, instead of the extension's.
- **Undo, redo and search in the Format dialog.** Ctrl/Cmd+Z works on every change, and the search box finds a setting on any tab.
- **Errors you can report.** If something goes wrong, a small **!** mark appears in the corner; click it for details (extension version, API version, the error) that you can copy to whoever supports the dashboard.
- **Self-contained.** No CDNs or external services: the Tableau Extensions API library and the Lato fonts are bundled.

## Parameters in the chart

Every chart can show Tableau parameters as controls, so no separate Parameter Switcher has to be floated over it. *Format → Parameters*:

- **Show in the chart**: tick the parameters to show, and order them. Unticking one keeps its formatting.
- **Place**: the header's right side, next to the export button, or a row above or below the chart. In a narrow zone, or without a title, header controls move to their own row.
- **Values from**: the parameter's own list or range. A parameter that accepts any value has no list: use a field on the worksheet, or type the values (`value | label`, one per line). Values can be renamed or hidden.
- **Style, colors, label, explanation, icon and box** per parameter, with *Use this look for all*.

The controls follow the parameter when it is changed elsewhere, and stay visible when a value leaves the chart without data. They are left out of saved pictures, and of "Look only" presets. The [Parameter Switcher](#parameter-switcher) remains for a control in a zone of its own.

## Fields and parameters in titles

The title and the explanation line of every extension can show values from the worksheet and Tableau parameters. *Format → Title & text* has **Insert field…** and **Insert parameter…** lists and a *Shows:* line with the result; a name that matches nothing is flagged there.

| Write | You get |
|---|---|
| `<Parameter name>` | the parameter's current value, as Tableau formats it |
| `{Sales}` | a measure: its total over the rows the worksheet sends (an AVG / MIN / MAX pill gives the average / smallest / largest) |
| `{Region}` | a dimension: its value, or "North, South, East and 2 more" when there are several |
| `{Sales.avg}` `.min` `.max` `.sum` `.count` `.first` `.last` | that statistic of a measure (`.count` = rows with a value) |
| `{Region.count}` `.list` `.first` `.last` | how many values, all of them, the first, the last |
| `{Sales.name}` | the field's name |
| `{Sales\|K\|1}` `{Sales\|full}` `{Margin\|%}` `{Change\|+}` | number overrides: scale (K, M, B, `dynamic`, `full`), decimals, percentage (×100), plus sign; they combine |

- Names are the pill names without SUM / AVG, in any capitals; `{SUM(Sales)}` and a renamed pill's shown name work too.
- Only fields on the worksheet can be used (put a field on *Detail* or the Tooltip tile to make it available). Values follow filters, like the chart.
- Numbers are written as 1.3M / 250K / 42 unless you add an override.
- *First* and *last* follow the first date on the worksheet, earliest first (`{Order Date.last}` is the latest date); without a date, the order of the rows.
- Text in braces or angle brackets that matches nothing stays as you typed it, so older titles look the same.
- Sankey, Measure Sankey and Data Lineage also have their own `{total}`, `{nodes}`, `{links}`, `{paths}` and `{flow}`.

---

## Renaming fields

Rename a field or parameter in Tableau and the charts keep working: formatting, order, sorts, groups, `{Field}` and `<Parameter>` texts and formulas move to the new name. The workbook remembers each field's Tableau id next to the settings, so this also works when the field was renamed while the dashboard was closed.

- The new names are saved in the workbook when an author opens the dashboard; viewers see the right result either way.
- A pill renamed on the shelf (`//New name`) is a new field for Tableau. It is recognised by its values while the sheet is open.
- Replacing a field with a different one is not a rename: the new field starts with its own settings (Waterfall, Line Chart and Funnel keep the settings of the place on the tile, as before).

## KPI Card

<p>
  <img src="kpi-card/examples/example-1.png" alt="KPI Card example 1" width="340">
  <img src="kpi-card/examples/example-2.png" alt="KPI Card example 2" width="340">
</p>

A single KPI: icon, title, explanation, **big number with unit**, **% or pp change** and a **trend line** (or "vs previous period" text).

**Tiles:** `Measure` (1) · `Date` (up to 4 levels, e.g. Year + Month + Day).

- Transparent background by default, so the card sits on any dashboard colour.
- Big number as a **single day** or **month to date** (sum for flows, average for balances and ratios).
- Compare with the **previous date** or the **same day last month** (month-end days clamp correctly), as **%** or **pp**.
- Arrows and colours follow *Increase is good*, so falling costs can show green.
- Trend line: smooth or straight, gradient fill, points shown, tooltips, height.
- 0–1 ratio support for percentage metrics (0.4523 → `45.23%`, 0.45 vs 0.40 → `+5.00 pp`).

[Full documentation →](kpi-card/README.md)


## KPI Card Multi

<p>
  <img src="kpi-card-multi/examples/example-1.png" alt="KPI Card Multi example 1" width="100%">
</p>
<p>
  <img src="kpi-card-multi/examples/example-2.png" alt="KPI Card Multi example 2" width="100%">
</p>

Up to **12 KPI cards in one extension zone**: each measure on the Measures tile becomes a card that looks and works like the single KPI Card.

**Tiles:** `Measures` (1–12) · `Date` (up to 4 levels).

- **One** permission check, handshake and data request for the whole row instead of one per card, which makes dashboards with many KPIs load much more reliably on Tableau Server.
- **Per-card or shared settings:** a card picker in the Format dialog; options tagged *this card* apply only to it, and **Apply to all** copies them to every card.
- Layout: minimum card width with wrapping rows, gap, and a width weight per card.
- Cards keep their settings when you change the aggregation (`SUM` → `AVG`).

[Full documentation →](kpi-card-multi/README.md)


## Waterfall

<p>
  <img src="waterfall/examples/example-1.png" alt="Waterfall example 1" width="100%">
</p>
<p>
  <img src="waterfall/examples/example-2.png" alt="Waterfall example 2" width="100%">
</p>

A bridge chart from a **Start** value through any number of **changes** to an **End** value.

**Tiles:** `Start` (1) · `Changes` (up to 30, one bar each, in tile order) · `End` (1, optional — calculated as Start + changes when empty) · `Breakdown` (up to 6 dimensions).

- Per-bar settings: label, colour (increase / decrease or custom), invert sign, total value placement.
- **Breakdown** dimensions split change bars into segments (top 10 shown).
- **Groups:** automatic runs of increases / decreases or custom named groups, with brackets and group totals.
- **Clipped-bar markers** when the axis doesn't start at zero.
- Connector lines, gridlines, zero line; one number format for all labels or each label its own.
- Double-click a bar to jump straight to its settings.

[Full documentation →](waterfall/README.md)

## Line Chart

<p>
  <img src="line-chart/examples/example-1.png" alt="Line Chart example 1" width="100%">
</p>
<p>
  <img src="line-chart/examples/example-2.png" alt="Line Chart example 2" width="100%">
</p>

Lines and areas for any number of measures over a date (or any dimension).

**Tiles:** `Date` (up to 4 levels) · `Measures` (up to 20) · `Color` (1 dimension, optional).

- Each series drawn as a **line, area or hidden**: colour, width, solid / dashed / dotted, straight / smooth / step.
- **Dual axis:** put any series on the left or right axis, each with its own range, title and number format.
- **Stacked** and **100% stacked** areas, gradient fills.
- **Dash the last N segments** to mark an incomplete period.
- **Reference lines:** constant target, average, median, min, max or latest value. **Band** between two measures and a forecast zone.
- Hover crosshair with every series, stacked totals and shares; interactive legend with latest values (click to hide, hover to highlight).

[Full documentation →](line-chart/README.md)

## Bar Chart

<p>
  <img src="bar-chart/examples/example-1.png" alt="Bar Chart example 1" width="100%">
</p>
<p>
  <img src="bar-chart/examples/example-2.png" alt="Bar Chart example 2" width="49%">
  <img src="bar-chart/examples/example-3.png" alt="Bar Chart example 3" width="49%">
</p>
<p>
  <img src="bar-chart/examples/example-4.png" alt="Bar Chart example 4" width="49%">
  <img src="bar-chart/examples/example-5.png" alt="Bar Chart example 5" width="49%">
</p>

A bar chart for every common bar design, with 22 one-click **Quick looks**.

**Tiles:** `Dimension` (up to 6: bars, then breakdown and drill levels) · `Measure` (up to 12) · `Line` (up to 4 measures drawn over the bars) · `Target` (1). Measures on Tooltip add tooltip rows.

- **Layouts:** vertical or horizontal; grouped, stacked, 100% stacked, left-right comparison and overlapping.
- **Styles:** plain bars, **lollipops** or **filling (progress) bars**, rounded ends, gradients, two-tone fills.
- **Per-dimension roles:** bars, split bars, breakdown segments or **panels** (small multiples).
- **Drill-down** on double-click (expand one bar, show only its detail, or expand all) with Back / Reset.
- **Member icons** per bar, from the built-in set, Tableau shape palettes (bundled for GitHub Pages) or uploads.
- **Targets**, reference lines and bands; **Top N with Others**; sorting by any measure.
- **Comments:** Format → Comments → *Add comment*, shown as a marker or callout and saved in the workbook.
- Rich tooltips (% of total, change vs previous bar, % of target), clickable legend.
- **Data export** (Excel, CSV, copy) and **presets** (export, import, *My presets*).

[Full documentation →](bar-chart/README.md)

## Matrix

<p>
  <img src="matrix-table/examples/example-1.png" alt="Matrix example 1" width="49%">
  <img src="matrix-table/examples/example-2.png" alt="Matrix example 2" width="49%">
</p>

A crosstab with tile-style cells, built for reports that end up in Excel.

**Tiles:** `Rows` (up to 6 levels) · `Columns` (up to 6 levels) · `Measure` (up to 10) · `Color` (1 measure, optional). Measures on Tooltip add tooltip rows.

- One **main value** per cell with smaller, faded values under it: other measures, **% of total**, difference, % difference, running total, rank.
- **Heat-map** shading, − / + colours, data bars and colour rules.
- **Group totals that fold**, total rows and columns, banded rows, frozen headers, merged and rotated headers.
- **Diagonal mark** for From → To (transfer) matrices.
- **Export:** Excel *as shown* (colours, merged headers, number formats), Excel / CSV data, CSV crosstab, or **copy table** to paste into Excel or an email.
- Sort rows and columns, highlight row / column on hover, and **presets**.

[Full documentation →](matrix-table/README.md)

## Data Lineage

<p>
  <img src="data-lineage/examples/example-1.png" alt="Data Lineage example 1" width="100%">
</p>
<p>
  <img src="data-lineage/examples/example-2.png" alt="Data Lineage example 2" width="100%">
</p>

A lineage flow: every row is one path, such as *table → data source → workbook → view*.

**Tiles:** `Levels` (up to 6 dimensions, one column of nodes each) · `Details` (up to 8, as subtitles or tooltip lines).

- **Click a node** to highlight every path through it and select it in Tableau.
- **Search** across all columns: highlight or filter to the matching lineage.
- **Collapse / expand** nodes and whole levels; optionally start collapsed with only the first column.
- Node ordering for **fewest crossings**, most paths or name; curved, elbow or straight links.
- Tooltips with upstream / downstream counts per level; scrolls with sticky column headers when there are many nodes.
- **Presets** for the look.

[Full documentation →](data-lineage/README.md)

## Sankey

<p>
  <img src="sankey/examples/example-1.png" alt="Sankey example 1" width="100%">
</p>
<p>
  <img src="sankey/examples/example-2.png" alt="Sankey example 2" width="100%">
</p>

A flow diagram where **link thickness is a measure**: each dimension on Levels is a column of nodes, and a link is as thick as the summed Value of the rows that pass through both ends.

**Tiles:** `Levels` (2–6 dimensions, one column each, outermost first) · `Value` (1 measure) · Tableau's `Tooltip` (optional measures).

- **Hover** a node or link and everything flowing through it lights up; **click** to select it in Tableau.
- **Search** finds nodes by name in any column and highlights their flow (or shows only it).
- Labels with value and share of the column; labels that would overlap are left out.
- **Top N per level** with an "Others" node; rows with an empty level skip that column or show a "Null" node.
- Links coloured by source, target, a gradient or one colour; nodes by level, first-level member or one colour.
- **Presets** for the look.

[Full documentation →](sankey/README.md)

## Measure Sankey

<p>
  <img src="measure-sankey/examples/example-1.png" alt="Measure Sankey example 1" width="100%">
</p>
<p>
  <img src="measure-sankey/examples/example-2.png" alt="Measure Sankey example 2" width="100%">
</p>

A flow diagram made from **measures** instead of dimensions: each measure is a node, as tall as its value, and you choose which level (column) it stands on.

**Tiles:** `Measures` (measures one by one, or Measure Values) · `Measure Names` (only with Measure Values).

- **Levels** in the Format dialog: drag each measure to its level (up to 8), or pick it from a list.
- **Middle levels**: a total between two levels collects one side and distributes it to the other, without a measure of its own.
- **Comes from**: choose the measures that feed a measure, or let the level before be shared out automatically.
- **Hover** a measure to light up everything before and after it.
- Negative measures (costs) can be drawn by size with their real value as label.
- Colors by level, measure or main source, or a color of its own per measure; **presets** for the look.

[Full documentation →](measure-sankey/README.md)

## Funnel

<p>
  <img src="funnel/examples/example-1.png" alt="Funnel example 1" width="100%">
</p>
<p>
  <img src="funnel/examples/example-2.png" alt="Funnel example 2" width="100%">
</p>

The stages of a process, each narrower than the one before, with the conversion and the drop-off between them.

**Tiles:** `Stages` (2–12 measures, one per stage) — or `Stage` (1 dimension) with `Value` (1 measure).

- Three shapes: **funnel** (trapezoids), **bars with drop-off** and **steps**.
- Labels: stage name, value, % of the first stage, % of the previous stage and the drop-off; they never overlap.
- Colours: one colour getting lighter, one per stage, or by conversion thresholds.
- The stage after the **biggest drop-off** is outlined; **overall conversion** under the chart.
- Click a stage to select it in Tableau (stages from a dimension); per-stage label, colour and hide.

[Full documentation →](funnel/README.md)

## Bullet & Gauge

<p>
  <img src="bullet-gauge/examples/example-1.png" alt="Bullet & Gauge example 1" width="100%">
</p>
<p>
  <img src="bullet-gauge/examples/example-2.png" alt="Bullet & Gauge example 2" width="100%">
</p>

Actual against target, with qualitative ranges (poor / OK / good), drawn as **bullet rows**, **gauges** or **progress bars**.

**Tiles:** `Category` (0–2 dimensions, optional) · `Actual` (1 measure) · `Target` (1, optional) · `Ranges` (up to 3, optional) · `Comparison` (1, optional).

- Bands from your Ranges measures, or at percentages of the target when there are none.
- Target tick, comparison tick (e.g. last year) and the value with its **% of target**.
- **Status colours**: the actual bar turns red / amber / green by % of target.
- **Lower is better** reverses band and status colours (costs, errors, wait times).
- Sort, **Top N**, one shared scale or each row its own.

[Full documentation →](bullet-gauge/README.md)

## Cohort Grid

<p>
  <img src="cohort-grid/examples/example-1.png" alt="Cohort Grid example 1" width="100%">
</p>
<p>
  <img src="cohort-grid/examples/example-2.png" alt="Cohort Grid example 2" width="100%">
</p>

A retention (cohort) triangle: one row per cohort, one column per period since the cohort started, every cell shaded by its value.

**Tiles:** `Cohort` (1 dimension) · `Period` (1 dimension: a number or a date) · `Value` (1 measure) · `Cohort size` (1 measure, optional).

- Cells show **% of cohort size** (retention), the value, or % of the previous period.
- **Heat map**: light-to-dark ramp, automatic or fixed limits, one scale for the grid or each cohort.
- Optional **Average** row, frozen headers, period headers from a template (`M{n}`, `Month {n}`).
- Sort cohorts, last N cohorts, first N periods; click a cell to select its cohort and period in Tableau.
- **Export** to Excel and CSV (grid as shown or the data), copy, and save as picture.

[Full documentation →](cohort-grid/README.md)

## Treemap & Donut

<p>
  <img src="treemap-donut/examples/example-1.png" alt="Treemap & Donut example 1" width="100%">
</p>
<p>
  <img src="treemap-donut/examples/example-2.png" alt="Treemap & Donut example 2" width="100%">
</p>

The composition of a whole, with drill-down through a hierarchy: a **treemap**, a **donut** or a **pie**.

**Tiles:** `Category` (1–4 dimensions, outermost first) · `Size` (1 measure) · `Colour` (1 measure, optional).

- **Drill**: click a tile or slice to look inside it; the path above the chart ("All › Apparel › Shoes") goes back.
- Treemap with one or two levels shown at once; donut with the total (or the hovered slice) in the centre.
- Small slices grouped into "Others"; donut labels with leader lines that never overlap.
- Colours by first-level member, tints of the parent, or by the Colour measure.
- Selecting sends every level's value to Tableau, so dashboard actions can filter by it.

[Full documentation →](treemap-donut/README.md)

## Maturity Ladder

<p>
  <img src="maturity-ladder/examples/example-1.png" alt="Maturity Ladder example 1" width="100%">
</p>
<p>
  <img src="maturity-ladder/examples/example-2.png" alt="Maturity Ladder example 2" width="100%">
</p>

Amounts that fall due over time (contracts, leases and agreements by end date): one bar per week, month, quarter or year.

**Tiles:** `Maturity date` (1–3 date fields) · `Amount` (1 measure) · `Group` (1 dimension, optional) · `Item` (1 dimension, optional).

- Buckets by week, month, quarter or year (*Auto* picks the unit); optional **Overdue** and **Later** bars.
- Bars stacked by group; colours: one colour, one per group, or by **distance from today**.
- **Today** marker (or a fixed date), with the next N buckets shaded if you like.
- Optional **running total** line on a right axis.
- Click a bar or segment to select its dates (and group) in Tableau; the tooltip lists the top 5 items.

[Full documentation →](maturity-ladder/README.md)

## Parameter Switcher

<p>
  <img src="parameter-switcher/examples/example-1.png" alt="Parameter Switcher example 1" width="340">
  <img src="parameter-switcher/examples/example-2.png" alt="Parameter Switcher example 2" width="340">
</p>

A control, not a chart: the allowed values of **one Tableau parameter** as tabs, buttons, pills, a dropdown, a toggle or a stepper, setting the parameter when one is clicked.

**Tiles:** `Options` (1 dimension, optional — the choices for a parameter that allows all values).

- Styles: **tabs**, **segmented** buttons, **pills**, **dropdown**, **toggle** (two choices), **stepper** (◀ value ▶).
- Always in step with Tableau: mirrors the parameter's current value, also when it changes elsewhere.
- Many choices switch to the dropdown automatically; tabs and pills otherwise scroll or wrap.
- Rename or hide a choice; colours for normal, hover and selected.
- Keyboard: arrow keys, Home / End, Enter or Space.

[Full documentation →](parameter-switcher/README.md)

## Narrative Card

<p>
  <img src="narrative-card/examples/example-1.png" alt="Narrative Card example 1" width="340">
  <img src="narrative-card/examples/example-2.png" alt="Narrative Card example 2" width="340">
</p>

Sentences written by the dashboard builder, with live numbers inside: `{Revenue} this month, {Revenue.change} vs last month.`

**Tiles:** `Measures` (1–12) · `Date` (0–4 date fields, optional).

- Each measure is read like the **KPI Card**: latest value or month to date, compared with the previous date or the same day last month.
- Tokens for the value, change, difference, previous value, date and direction ("rose" / "fell"), with per-token overrides.
- **Conditions** (`{if Revenue.change > 0}…{else}…{end}`), bullets, bold and italic.
- Per-measure format, "increase is good" colours and arrows.
- Template tab lists the fields as buttons; a name that matches no measure shows in red.

[Full documentation →](narrative-card/README.md)

---


## Calendar Filter

<p>
  <img src="calendar-filter/examples/example-1.png" alt="Calendar Filter example 1" width="340">
  <img src="calendar-filter/examples/example-2.png" alt="Calendar Filter example 2" width="340">
</p>

A filter, not a chart: a **text box** with the dates chosen; a click opens a **calendar window** (Tableau's dialog, not limited to the zone). The choice is written into the **date filter on the sheet's Filters shelf**, so it shows in the Filters pane and filters every sheet the filter applies to.

**Tiles:** `Start date`, `End date` (FIXED calculations such as `{MIN([Date])}` / `{MAX([Date])}`: the calendar shows every date between them).

- Filter by **year, month, week (with week numbers) or day**; switching granularity clears the choice.
- Single values, **ranges** (Shift-click or drag) and **several values** (Ctrl/⌘-click); a how-to line at the bottom.
- Works with an **Exact Date** filter (any days, null dates) or a **Range of dates** filter (one range).
- **Quick ranges**: Today … Month to date … Last year. **Null dates**: Include, Exclude or Only.
- **Apply / Cancel**, or **Live** filtering on every click. Weeks start on Sunday (or Monday / Saturday).

[Full documentation →](calendar-filter/README.md)

## Measure Values Matrix

<p>
  <img src="measure-values-matrix/examples/example-1.png" alt="Measure Values Matrix example 1" width="100%">
</p>
<p>
  <img src="measure-values-matrix/examples/example-2.png" alt="Measure Values Matrix example 2" width="100%">
</p>

Measure Names / Measure Values as a matrix, with your own measure groups and expand / collapse on every level.

**Tiles:** `Rows` (dimensions and/or Measure Names) · `Columns` (dimensions and/or Measure Names) · `Measure Values` (the Measure Values pill, or measures one by one).

- **Measure groups**, groups of groups, built in Format → Row groups; on rows or columns wherever Measure Names sits, mixed with dimensions (e.g. Year › Measure Names).
- **Column groups**: group the same measures across the top too (e.g. Sales / Profit down, Actual / Plan across); each cell shows the measure in both.
- **Expand / collapse** dimension members and groups; a collapsed group shows **Sum / Average / Min / Max / Median / Count** of its measures, or one of them, and can keep a **Σ total** while expanded.
- **Roll-up rule per measure** (sum, weighted average, ratio of two measures …) for totals and collapsed members, since Tableau only sends values at the sheet's level of detail.
- Subtotals and grand totals, stepped or tabular row headers, tiles or grid, heat map or data bars per measure, sort by a measure.
- **Export** to Excel and CSV (as shown or all expanded, or the data), copy, and save as picture.

[Full documentation →](measure-values-matrix/README.md)

## Data Table

<p>
  <img src="data-table/examples/example-1.png" alt="Data Table example 1" width="100%">
</p>
<p>
  <img src="data-table/examples/example-2.png" alt="Data Table example 2" width="100%">
</p>

One row per combination of the dimensions on Columns, one table column per field.

**Tiles:** `Columns` (dimensions and measures, in table order) · `Sub-levels` (dimensions, optional) · `Extra fields` (optional).

- **Sort** by clicking a header (Shift adds a column) and **filter** with a searchable list in every header, without the Format dialog.
- **Hierarchy** for any text or date column: rows expand level by level, with every measure worked out for each level.
- Rows highlight under the mouse, darker when clicked; a click runs the dashboard's **filter, highlight and go-to actions**.
- Cells as text, colored **marker**, status **pill** or number with a **bar**; a second value (`Name CODE`, `4.75% (3.25%)`, `15 Feb – 28 Feb`) and a symbol by condition.
- **Total row** with a rule per measure: sum, average, weighted average, ratio, formula, min, max.
- **Export** to Excel and CSV, copy, and save as picture.

[Full documentation →](data-table/README.md)

## Dot Plot

<p>
  <img src="dot-plot/examples/example-1.png" alt="Dot Plot example 1" width="100%">
</p>
<p>
  <img src="dot-plot/examples/example-2.png" alt="Dot Plot example 2" width="100%">
</p>

One row per category with a dot per measure or period, joined by a line (a **dumbbell chart**), e.g. *before / during / after*.

**Tiles:** `Rows` (up to 2 dimensions) · `Values` (1–8 measures, one dot each) · `Dots` (1 dimension, optional: splits one measure) · `Weight` (1 measure, optional).

- **Headline changes** against a baseline over all rows, comparing only rows that have both dots; weighted if you like.
- Name, color, order and show / hide per dot; values next to the outer dots.
- Axis around the dots, from zero or fixed. Sort by a value or a change, **Top N**.

[Full documentation →](dot-plot/README.md)

## Status Cards

<p>
  <img src="status-cards/examples/example-1.png" alt="Status Cards example 1" width="100%">
</p>
<p>
  <img src="status-cards/examples/example-2.png" alt="Status Cards example 2" width="100%">
</p>

A grid of KPI cards: title, **status pill**, big number, change against a target or the previous date, trend line, comparison text and an optional **link row**.

**Tiles:** `Values` (1–12 measures, one card each) · `Card` (1 dimension, optional: one card per member) · `Compare with` (targets) · `Date` · Tableau's own `Tooltip` (a field with the status text).

- **Status** from a field, or from the change with your own limits, names and colors.
- **Link row** that opens a **details window** (day, month and year to date against target, pace, forecast, chart), runs dashboard actions or opens a web address.
- Every card can have its own target, texts, status, number format and link.

[Full documentation →](status-cards/README.md)

## Getting started in Tableau

1. Download the extension's `.trex` file from the table above (or from its folder).
2. In Tableau Desktop, on a worksheet, open the mark type menu on the Marks card, choose **Add Extension → Access Local Viz Extensions** and pick the `.trex`.
3. Drop fields on the extension's tiles on the Marks card, then click **Format Extension** to style it.

**Tableau Server / Cloud:** add `https://cobani.github.io/tableau_extensions/` to the extension safe list. That one entry covers every extension in this repo.

> A new version needs no re-add: push, and the workbook loads the new code. Remove and re-add the extension only when the manifest's *content* changes: URL, id, Marks card tiles (encodings), permissions, name or min API version.

## Repository layout

```
tableau_extensions/
├── shared/                  loaded by every extension, downloaded once and cached for all
│   ├── lib/                 Tableau Extensions API 1.17.0 (bundled, no CDN)
│   ├── fonts/               Lato 2.0 (OFL), WOFF2 + fonts.css
│   ├── core.js              helpers used by every extension (formatting, settings, data, selection)
│   ├── boot.js              start-up, automatic reload, error mark
│   ├── dialog.js / .css     Format dialog controls and base styles
│   ├── snapshot.js          picture export (PNG / SVG)
│   ├── theme.js, themes/    brand themes shared by all extensions
│   ├── formula.js           calculated KPI formulas (KPI Card, KPI Card Multi)
│   ├── parts.js             custom text with colored parts (KPI Card, KPI Card Multi)
│   ├── dev/mock-tableau.js  the stand-in for Tableau behind every browser preview
│   └── timing.js            load timings (?debug)
├── kpi-card/                one folder per extension (15 in all; the first seven are shown):
├── kpi-card-multi/            extension.json   name, version, Marks card tiles → <name>.trex (written from it)
├── waterfall/                 index.html       the viz
├── line-chart/                chart.js / .css  data reading and drawing (KPI cards: card.js)
├── bar-chart/                 configure.*      Format dialog
├── matrix-table/              config.js        defaults, settings, number formatting
├── data-lineage/              icons.js, icons/ built-in icon set
│                              dev/             browser preview: its sample data sets (mock.js) + preview.html
│                              presets/         sample presets (all but line chart)
│                              CHANGELOG.md     what changed in each version
│                              examples/        README screenshots (made-up data)
├── serve.py / serve.sh      local server for all extensions (port 8766)
├── stamp-versions.py        cache-busting for GitHub Pages
├── tools/manifest.py        writes every .trex from its extension.json (release.py runs it)
├── release.py               every check in one command, version bump, changelog
├── tests/                   unit tests (node --test) and a browser smoke test
├── AGENTS.md, BACKLOG.md    how to work on this repo (people and AI models), planned work
└── index.html               landing page
```

Extensions share only what is in `shared/`, and everything there is covered by tests; everything else lives in the extension's own folder, so changing one extension never affects another.

## Local development

```bash
./serve.sh
```

Then open a browser preview with sample data, no Tableau needed (add `?debug` for load timings):

| Extension | Preview |
|---|---|
| KPI Card | http://localhost:8766/kpi-card/dev/preview.html |
| KPI Card Multi | http://localhost:8766/kpi-card-multi/dev/preview.html |
| Waterfall | http://localhost:8766/waterfall/dev/preview.html |
| Line Chart | http://localhost:8766/line-chart/dev/preview.html |
| Bar Chart | http://localhost:8766/bar-chart/dev/preview.html |
| Matrix | http://localhost:8766/matrix-table/dev/preview.html |
| Data Lineage | http://localhost:8766/data-lineage/dev/preview.html |
| Sankey | http://localhost:8766/sankey/dev/preview.html |
| Measure Sankey | http://localhost:8766/measure-sankey/dev/preview.html |
| Funnel | http://localhost:8766/funnel/dev/preview.html |
| Bullet & Gauge | http://localhost:8766/bullet-gauge/dev/preview.html |
| Cohort Grid | http://localhost:8766/cohort-grid/dev/preview.html |
| Treemap & Donut | http://localhost:8766/treemap-donut/dev/preview.html |
| Maturity Ladder | http://localhost:8766/maturity-ladder/dev/preview.html |
| Parameter Switcher | http://localhost:8766/parameter-switcher/dev/preview.html |
| Narrative Card | http://localhost:8766/narrative-card/dev/preview.html |
| Calendar Filter | http://localhost:8766/calendar-filter/dev/preview.html |
| Measure Values Matrix | http://localhost:8766/measure-values-matrix/dev/preview.html |
| Data Table | http://localhost:8766/data-table/dev/preview.html |
| Dot Plot | http://localhost:8766/dot-plot/dev/preview.html |
| Status Cards | http://localhost:8766/status-cards/dev/preview.html |

Every preview runs on one shared stand-in for Tableau (`shared/dev/mock-tableau.js`); each extension's `dev/mock.js` only
holds its sample data sets. Any preview page (`<extension>/index.html?mock`) also takes `&cfg=<settings JSON>` to start
with given settings (paste a workbook's settings to reproduce it) and `&viewing` to imitate viewer mode.

The local server also lists your Tableau shape palettes (from *My Tableau Repository* and the Tableau Desktop install) for the icon pickers. Python 3 standard library only.

Checks before committing (one command; it also refreshes the cache-busting stamps):

```bash
npm install          # once: ESLint only, the extensions themselves have no dependencies
python3 release.py   # syntax, manifests, stamps, lint, unit tests
```

GitHub Actions runs the same checks on every push, plus a browser test that opens every extension and every tab of its Format dialog with sample data. Working rules, recipes and the order of work for contributors (people and AI models) are in [AGENTS.md](AGENTS.md); planned work is in [BACKLOG.md](BACKLOG.md).

## Deploying

Hosted on GitHub Pages from `main` (root): `https://cobani.github.io/tableau_extensions/<extension>/`.

1. `python3 release.py` runs the checks and adds content hashes to every script and stylesheet link, so browsers never mix old and new files. For a user-visible change, first `python3 release.py bump <extension> patch "What changed"` (raises the version in the extension's `extension.json`, which writes the `.trex`, and adds the line to that extension's `CHANGELOG.md`). Bar Chart: run `python3 bar-chart/bundle_shapes.py` first if the bundled shape palettes changed.
2. Commit and push to `main`.

## Author

**Ilyas Coban** · [LinkedIn](https://www.linkedin.com/in/ilyascoban/)
