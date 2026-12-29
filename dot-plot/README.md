# Dot Plot — Tableau Viz Extension

One row per category with a dot per measure (or per period) on a shared axis, joined by a line: a **dot plot** or
**dumbbell chart**, e.g. *before / during / after* a campaign. Above the rows, the change of each dot against a baseline
over all rows. The icon, title and card options are the same as in the other extensions, and so is the number formatting.

<p>
  <img src="examples/example-1.png" alt="Dot Plot example 1" width="100%">
</p>
<p>
  <img src="examples/example-2.png" alt="Dot Plot example 2" width="100%">
</p>

```
extension.json      name, version, tiles: dot-plot.trex is written from it
index.html          chart page
chart.css/js        header, headline, data reading, drawing, tooltip
model.js            rows and dots from the data, headline changes, sorting, axis scale (tested)
configure.*         Format dialog (every option below)
config.js           shared defaults, number formatting
icons.js, icons/    the Figma icon set (same files as the other extensions)
../shared/          API library, Lato fonts and helpers shared by every extension in the repo
dev/                browser preview with sample data (no Tableau needed)
```

## Marks card tiles

| Tile | What to drop | Drives |
| --- | --- | --- |
| **Rows** | up to two dimensions | one row per member (two dimensions: one row per combination) |
| **Values** | 1–8 measures (required) | one dot per measure, in the order of the pills |
| **Dots** | one dimension (optional) | one dot per member of it, for the first measure on Values. Use it when the data has a *Period* field instead of separate measures |
| **Weight** | one measure (optional) | how much each row counts in the headline |

A missing value gives no dot. A dot fed by several worksheet rows adds them up; choose *Average* in *Format → Rows* for ratios.

## The headline numbers

- Every dot is compared with the **baseline** (the first dot, or the one you choose), as a % change or a difference.
- **Only rows that have both dots are compared.** A campaign that hasn't finished has no *After*, so it is left out of
  *After vs before*. Hover a number to see how many rows it uses.
- **All rows together** compares the average of the rows; **Average of the rows' own changes** averages each row's %.
- Every row counts the same unless there is a **Weight**. For a ratio such as purchases per customer, drop the number of
  customers on Weight: the headline is then the change of the overall ratio.
- Green for better, red for worse; **Lower is better** swaps them. Each text can be changed or hidden.
- Top N does not change the headline: it always uses all rows that were read.

## Formatting

Two ways in: the **Format Extension** button at the bottom of the Marks card, or **right-click** (*Format Extension…*). Double-clicking a row opens it too.
The Format window opens on top of Tableau, and the chart behind it updates live. **Cancel** undoes everything since it opened;
**Reset tab** restores that tab's defaults. The **↶ / ↷** buttons (or Ctrl/Cmd+Z) undo and redo; the search box finds a setting on any tab.

| Tab | Options |
| --- | --- |
| **Icon** / **Title & text** | as in the other extensions, plus *Swap arrows*; the explanation sits next to the title or below it |
| **Dots** | order, name, color and show / hide per dot; size, gap around a dot, which dot is in front, values next to the outer dots; the line; default colors |
| **Headline** | baseline, % or difference, calculation, decimals, texts, colors, fonts |
| **Rows** | fit the zone or a fixed height, sort (name, a dot's value, a dot's change), Top N, add up / average, tooltips, *Resize with the mouse*, *Click selects in Tableau* |
| **Axis & legend** | automatic range around the dots, from zero, or fixed; steps, grid lines, labels; legend above or below, aligned left / center / right |
| **Labels** | row labels (align, font, column width: fit the names or fixed), font of the values next to dots |
| **Numbers** | number format of values and axis (K / M / B, decimals, unit, negatives) |
| **Card** | padding, background, divider, *Save as picture* button, Maximum rows · **rounded corners** of the background (25 px by default) |
| **Parameters** | Tableau parameters as controls in the chart |
| **Presets** | export / import, My presets, Brand theme |

- The axis does not start at zero by default, because dots show position, not length. Choose *Automatic, from zero* when that matters.
- With a **fixed** range, dots outside it are not drawn and a note says how many.
- **Resize with the mouse** (on by default): drag the edge between the names and the dots to change the width of the names, or the
  line under a row to change the height of all rows. Double-click an edge to fit again; Esc cancels a drag. While editing, sizes are
  saved in the workbook; a viewer's last until they leave.
- Rows that don't fit scroll; the axis and the legend stay in place. Without Top N at most 500 rows are drawn and a note says so.
- In a very low zone the legend, then the headline, make room for the rows.
- **Click selects in Tableau** (on by default): click a row to select it, so dashboard filter and highlight actions fire. Click again, click an empty area or press Escape to clear.
- **Use Tableau's tooltip** (off by default) shows the tooltip designed in Tableau. Needs Tableau 2024.2 or newer.
- On a colored card, set *Dots → Gap color* to the card's color.

## Fields and parameters in the title

The title and the explanation can show parameter values (`<Parameter name>`) and worksheet fields (`{Sales}`, `{Sales.avg|K|1}`, `{Region}`, `{Region.count}`, `{Order Date.last}`). *Format → Title & text* has *Insert field…* / *Insert parameter…* lists and a preview. The full list is in the [main README](../README.md#fields-and-parameters-in-titles).

## Presets

Sample files to import (*Format → Presets → Import → Choose file*): `presets/Campaign-comparison.json` (the look of the first picture),
`presets/Compact.json` (small zones, values next to the dots), `presets/Dark.json` and `presets/Default.json`.
**Export** as "Look only" (leaves out what belongs to this sheet: texts, each dot's own settings, axis range, row limit) or "Everything".
**Brand theme** applies a color and font theme shared by all extensions.

Settings are stored in the workbook under the key `dotPlot1`; new settings always default to the old behaviour.

## Parameters in the chart

*Format → Parameters* shows Tableau parameters as controls in the header, or in a row above or below the chart. Off by default. More in the [main README](../README.md#parameters-in-the-chart).

## Data limit, errors and privacy

- **Maximum rows.** The extension reads at most 1,000 rows from the worksheet by default. Change it in *Format → Card → Maximum rows* (0 = all rows). When rows are left out, a note in the bottom-left corner says "Showing the first N rows".
- **Errors.** If something goes wrong, a small **!** mark appears in the bottom-right corner. Click it for details you can copy and a Reload button.
- **Nothing is kept in the browser.** The chart is always drawn from live worksheet data; no data is stored between visits.
- **What changed in each version:** [CHANGELOG.md](CHANGELOG.md).

## Run it locally

```bash
cd .. && ./serve.sh     # from the tableau_extensions repo root
```

Open <http://localhost:8766/dot-plot/dev/preview.html>. Six sample data sets: three measures, one measure split by Period with a Weight,
two dimensions on Rows, negatives / zeros / nulls, 1,200 rows, and renamed pills. Add `?debug` to the chart URL for load timings.

In Tableau: Marks card → mark type → **Add Extension** → **Access Local Extensions** → `dot-plot.trex`.
