# Measure Sankey — Tableau Viz Extension

A flow diagram made from **measures** instead of dimensions. Each measure is a node, as tall as its value; you choose
the **level** (column) it stands on and, if you like, which measures it **comes from**. For a Sankey from dimension
members, use [Sankey](../sankey/README.md).

<p>
  <img src="examples/example-1.png" alt="Measure Sankey example 1" width="100%">
</p>
<p>
  <img src="examples/example-2.png" alt="Measure Sankey example 2" width="100%">
</p>
<p>
  <img src="examples/example-3.png" alt="Measure Sankey example 3: sources and uses" width="100%">
</p>

```
extension.json     manifest source; measure-sankey.trex is written from it
index.html         chart page
model.js           levels, sources and the flows between measures (tests/measure-sankey.test.js)
chart.css/js       header, legend, search, data reading, layout, SVG drawing, highlight, tooltip
configure.*        Format dialog (every option below)
config.js          shared defaults, settings read / write, number format, colours
icons.js, icons/   the Figma icons from *Icons for Extension*
presets/           sample presets (Default, Colorful gradient, Sources and uses)
dev/               browser preview with sample data (no Tableau needed)
```

## Use it

1. Marks card → mark type menu → **Add Extension** → **Access Local Extensions** → `measure-sankey.trex`.
2. Drop your measures on **Measures**, one by one. Or drop **Measure Values** there and **Measure Names** on the tile below.
3. **Format Extension → Levels**: drag each measure to its level, or pick the level on its row.

| Marks card tile | What to drop |
| --- | --- |
| **Measures** | up to 40 measures, or Measure Values (required) |
| **Measure Names** | Measure Names, only with Measure Values |

Until you choose a level, the first measure stands on level 1 and the others on level 2. A measure added later stays out
of the chart until it gets a level; a note in the corner names it (only while editing).

To try it without Tableau: `./serve.sh` in the repo root, then <http://localhost:8766/measure-sankey/dev/preview.html>.

## Middle levels

Five incomes and four kinds of spending, with one node between them that collects and distributes: put the incomes on
level 1 and the spending on level 2, then press **+ Middle level** between the two in Format → Levels.

- The total needs no measure. Its value is worked out: by default the larger of what comes in and what flows on, or
  always one of the two sides. When they differ, its tooltip shows what is *Left over* or *Short by*.
- **+ Total** on a level adds another one, for groups: incomes → Total → *Needs* and *Wants* → spending. Set *Comes from*
  on each kind of spending to its group.
- A total has a name, a colour, sources and a level like a measure, and can be dragged. *Remove this total* takes it out
  and closes its level.
- Sources that were chosen across the new level are moved to the total.

## Sources and uses look (example 3)

1. Levels: sources on level 1, uses on level 3, a middle level between them.
2. Presets → import `presets/Sources-and-uses.json`: labels outside the chart, the middle one above its bar, links in the
   color of the measure rather than the total, values with three digits (1.17B, 96.4M, 298M).
3. Levels → **Color groups**: add a named color per kind of source, then click each measure and choose its group. The
   legend lists the groups. Give the uses an *Own color*.

## How the flows are worked out

A measure is one total, so the data doesn't say how much of it went into another measure. The extension works that out:

- **Comes from → The measures I choose**: only those feed it. They can be on any earlier level.
- **Comes from → Automatic**: the level before is shared out. *By size* (every source feeds every measure in
  proportion) or *Top to bottom* (filled in list order, fewest links); *Off* draws only the sources you choose.
- **Comes from → Nothing**: the flow starts here.
- Chosen sources go first; automatic links share what is left. A measure never gives or receives more than its own
  value. If the numbers don't add up, part of a node has no link; its tooltip shows how much comes in and flows on.
- A link's tooltip says *Estimated from the measure totals* when both ends have several links.
- Other fields in the view (e.g. on Detail) make more rows; a measure's rows are **added up**. That is right for sums, not
  for averages or ratios, so keep those views to the measures alone.
- Zero, negative and empty measures are left out and named in the corner. *Negative measures → Draw by size* draws costs
  stored as −500 with a height of 500 and the label −500.

## In the chart

- **Hover** a measure: everything before and after it lights up. Hover a link: the link and its two ends.
- **Click** keeps the highlight; with Measure Names on its tile it also selects the measure in Tableau. Esc clears.
- **Double-click** a measure opens its settings. **Right-click**: *Format Extension…*.
- **Save as picture**: a button in the top-right corner, shown on hover.

- **Long names** go on to new lines (up to 3; *Nodes & labels → Lines for long names*, 1–6), breaking at spaces and after
  `-`, `/` and `_`. Where a column is too crowded, names get fewer lines and end in “…”; hover shows the full name.

## Format dialog

| Tab | Options |
| --- | --- |
| Icon · Title & text | as in every extension. `{total}` (first level), `{nodes}`, `{links}`, `{flow}` and `<Parameter>` work in texts |
| Levels | up to 8 levels: name, colour, measures (drag, list, order) · per measure: comes from, name, colour group, own colour · middle totals · colour groups (legend) · automatic links · order in columns · negative measures |
| Nodes & labels | width, radius, gap · colour by level, measure, main source or one colour · labels: side (also outside or above), one or two lines, value, %, and the same per level |
| Links & highlight | link colour (source, target, the measure rather than the total, gradient, one colour) and opacity · hover highlight |
| Numbers · Headers & legend | number format · column headers, totals, legend |
| Search & actions | search box (off by default) · tooltip · actions · Format window on top or floating |
| Card · Parameters · Presets | padding, backgrounds, save as picture, maximum rows · parameter controls · presets and brand theme · **rounded corners** of the background (25 px by default) |

## Fields and parameters in the title

The title and the explanation can show parameter values (`<Parameter name>`) and worksheet fields (`{Sales}`, `{Sales.avg|K|1}`, `{Region}`, `{Region.count}`, `{Order Date.last}`). *Format → Title & text* has *Insert field…* / *Insert parameter…* lists and a preview. The full list is in the [main README](../README.md#fields-and-parameters-in-titles).

## Parameters in the chart

*Format → Parameters* shows Tableau parameters as controls in the header, next to the export button, or in a row above or below the chart. Tick the ones to show; each has its own style (dropdown, tabs, segmented buttons, pills, toggle, stepper), values, labels and colors. Off by default. More in the [main README](../README.md#parameters-in-the-chart).

## Settings and deploying

Everything is stored in the workbook under one settings key (`measureSankey1`). Levels, sources, names and colours of the
measures are stored by the measure's name;
a renamed field keeps its settings (see *Renaming fields* in the main README).

1. The Tableau Extensions API library is bundled in `../shared/lib/tableau.extensions.1.17.0.min.js` (shared by all extensions, no CDN).
2. Run `python3 release.py` (repo root) before every commit: all checks plus cache-busting for GitHub Pages.
3. Host the folder over HTTPS (GitHub Pages: `Cobani/tableau_extensions`, folder `measure-sankey/`) and check `<source-location><url>` in
   `measure-sankey.trex`.
4. Add the URL to the Tableau Server extension safe list. `dev/` doesn't need to be deployed.

Tableau reads the `.trex` only when the extension is added, so after editing it, remove the extension and add it again.

### Presets

Presets (Format → Presets) store only the settings that differ from the defaults, with a format `version` (now 1).
When the extension changes:

- a new option needs nothing: presets without it get its default;
- a setting tied to the sheet's fields goes into `FIELD_PATHS` (left out of *Look only* presets);
- a renamed or moved setting bumps `PRESET_VERSION` and gets a step in `PRESET_MIGRATIONS` (`configure.js`), and the
  files in `presets/` are re-saved in the new version.

### Performance

- Hover and click only change opacity on the existing shapes; the layout runs only when data, size or settings change.
- With many measures the vertical gap shrinks and labels that would overlap are left out (smallest nodes first).

### Load timings (debug)

In DevTools, pick this extension's frame in the Console, run `localStorage.setItem('extDebug', '1')` and reload. Each
load prints a table of steps and files. `extTimings()` prints it on demand; `localStorage.removeItem('extDebug')`
turns it off. In the dev preview, add `?debug` to the URL.

## Data limit, errors and privacy

- **Maximum rows.** The extension reads at most 1,000 rows from the worksheet by default. Change it in *Format → Card → Maximum rows* (0 = all rows). When rows are left out, a note in the bottom-left corner says "Showing the first N rows".
- **Errors.** If something goes wrong, a small **!** mark appears in the bottom-right corner. Click it for details you can copy (extension version, Extensions API version, the error) and a Reload button.
- **Nothing is kept in the browser.** The chart is always drawn from live worksheet data; no data is stored between visits.
- **What changed in each version:** [CHANGELOG.md](CHANGELOG.md).
