# Measure Values Matrix

A Tableau viz extension that shows **Measure Names / Measure Values** as a matrix, with your own
**measure groups** (groups of groups), placed on rows or columns, mixed with ordinary dimensions, and
**expand / collapse** on every level.

<p>
  <img src="examples/example-1.png" alt="Measure groups across, product hierarchy down" width="100%">
</p>
<p>
  <img src="examples/example-2.png" alt="Measure groups down, years and quarters across" width="100%">
</p>

## Set up

1. Add `measure-values-matrix.trex` to a worksheet (Marks card → Viz Extension).
2. Drag **Measure Values** onto the **Measure Values** tile (or drop measures one by one).
3. Put **Measure Names** on **Rows** or **Columns**, and any dimensions on Rows or Columns, outermost
   first. Measure Names can sit anywhere among them: *Order Year › Measure Names* puts every group under
   each year.
4. Format Extension → **Row groups** (and **Column groups**): build the groups.

Without Measure Names on a tile, the measures go on Columns (Format → Layout lets you pick Rows, and
inside or outside the dimensions).

## Row groups (measure groups)

Format → **Row groups** is an outline of the measures on Measure Values. Until Column groups has a
group, these groups go wherever Measure Names is (usually down the side):

- **+ Group**, **Group ticked measures**, **Group by name prefix** (“Revenue - Fees”, “Revenue - Interest”
  → group *Revenue*), **Remove all groups**.
- **Drag** a row by its ⋮⋮ handle (or its name): it follows the mouse and the other rows make room as
  you go. Drag right while moving to put it into the group above, left to take it out of its group. A
  group moves with everything in it; tick several measures to drag them together; Esc cancels; the list
  scrolls at its edges. ▲ ▼ ◀ ▶ move one step at a time. Groups can hold groups.
- The eye hides a measure. New measures added to Measure Values appear at the top level; measures removed
  from it keep their place (marked *not in the data*).
- Per group: **When collapsed** shows *Sum / Average / Min / Max / Median / Count of measures* (worked out
  cell by cell from the group's visible measures), one of its measures, or nothing. **Σ total when
  expanded** adds that aggregate as a column (or row) next to the group's measures. ⚠ warns when a group
  mixes units (e.g. $ and %). **Starts** expanded or collapsed.

Groups and per-measure settings are stored by measure name, so presets (Everything) carry them to other
workbooks with the same measure names.

## Column groups

Format → **Column groups** groups the same measures a second time, across the top. As soon as it has one
group, row groups go down the side and column groups across, and each cell shows the measure that is in
both its row's group and its column's group. A measure can be in one row group and one column group.

Example: measures Sales Actual, Sales Plan, Profit Actual, Profit Plan. Row groups *Sales* and *Profit*,
column groups *Actual* and *Plan*: the cell Sales × Plan shows Sales Plan. With dimensions on the tiles
(e.g. Category on Rows, Order Year on Columns) every member gets the same layout.

- Measures not in a column group get a column of their own, and only meet their own row.
- When a row and a column share several measures (or a group is collapsed), the group's **Several in a
  cell** choice decides: an aggregate (Sum, Average …), one of the measures, or nothing; without a choice
  they are summed.
- Measures hidden on Row groups stay hidden. **Remove all groups** on Column groups goes back to one set of
  groups.
- **Totals → Total row / Total column** add a grand total across the measures: the Total row adds up every
  measure on the rows (per column), the Total column every measure on the columns (per row), and the corner
  is the overall total. Group header rows aren't counted twice. Tick **Leave out of totals** on the Measures
  tab (several at once if you like) for measures that shouldn't count, e.g. outgoing amounts next to incoming.

## Expand and collapse

- Dimensions next to each other on a tile form a hierarchy: click ▸ to collapse a member (it then shows
  its subtotal) or a group (it shows what *When collapsed* says).
- The toolbar (on hover by default) has ＋ / − one level, **Expand all**, **Collapse all** for rows and
  columns.
- Format → Expand & collapse: allow per axis, click the arrow or the whole header, start state (and per
  level), icon (chevron, + / −, triangle).
- What a viewer opens or closes lasts while the dashboard is open; nothing is stored in the browser.

## Totals and roll-up rules

Tableau sends values only at the worksheet's level of detail, so totals, collapsed members and group
aggregates are worked out by the extension. A cell that holds one value from Tableau always shows
Tableau's value. For more, each measure has a **roll-up** (Format → Measures):

| Roll-up | Total = | Default for |
|---|---|---|
| Sum | Σ values | SUM, CNT, COUNTD (⚠ approximate) |
| Average | mean of the values | AVG, MEDIAN (⚠ an average of averages) |
| Weighted average | Σ (value × weight) ÷ Σ weight | — |
| Ratio of two measures | Σ numerator ÷ Σ denominator (e.g. Profit ÷ Sales) | — |
| Min / Max | lowest / highest | MIN / MAX |
| Count | number of values | — |
| No roll-up | blank | AGG(…) calculations (⚠ until a rule is picked) |

Subtotals (after or before, on the parent's row in stepped rows) and grand totals (row and column) are on
Format → Totals.

## Other tabs

- **Layout**: stepped (indented) or tabular row headers, transpose, column width (by content, **fill the
  width**, fixed), row height (by content, **fill the height**, fixed: rows with values grow to reach the
  bottom of the worksheet), frozen headers, banding, hide empty rows / columns. Group names go onto
  several lines when their column gets narrow (Headers → Group headers).
- **Measures**: display name, roll-up and number format per measure — select several (tick them, Ctrl / ⌘-click,
  Shift-click for a range, or Select all) to change them together. Number format: *Numbers tab* (the
  default), *Like Tableau* (copies the format Tableau uses) or *Custom*.
- **Cells**: tiles (like Matrix Table) or grid, fills for subtotals, grand totals and group Σ totals,
  negative colour, empty cells.
- **Colors**: heat map or data bars, one scale per measure (default, since units differ), per top group
  or for the whole matrix.
- **Headers**, **Sort** (rows by label or by a measure's value), **Tooltip & actions** (click selects the
  members in Tableau, Tableau's own tooltip for single-value cells), **Export** (Excel / CSV as shown or
  all expanded, the data behind it, copy, picture), **Numbers**, **Card** (row limit, default 1,000 rows of
  summary data — with Measure Names, Tableau sends one row per measure), **Presets**.

## Rounded corners

A visible card background has corners of 25 px by default (*Format → Card → Background → Rounded corners*, 0 = square). A transparent background is not affected.

## Development

`./serve.sh` in `tableau_extensions/`, then <http://localhost:8766/measure-values-matrix/dev/preview.html>
(made-up sample data; data sets: groups across, groups down, year over groups, measures dropped one by one,
one measure, a big one for the row-limit note).

## Parameters in the chart

*Format → Parameters* shows Tableau parameters as controls in the header, next to the export button, or in a row above or below the chart. Tick the ones to show; each has its own style (dropdown, tabs, segmented buttons, pills, toggle, stepper), values, labels and colors. Off by default. More in the [main README](../README.md#parameters-in-the-chart).
