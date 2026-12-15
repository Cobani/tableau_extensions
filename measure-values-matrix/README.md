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
4. Format Extension → **Measure groups**: build the groups.

Without Measure Names on a tile, the measures go on Columns (Format → Layout lets you pick Rows, and
inside or outside the dimensions).

## Measure groups

Format → Measure groups is an outline of the measures on Measure Values:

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

## Row groups and column groups

Format → **Row groups** / **Column groups** group the members of a dimension on that axis, e.g. Regions
into *North & East* and *South & West*, or quarters into *H1* and *H2* — with groups of groups, the same
editor and dragging as measure groups. Pick the dimension at the top when there are several (a • marks
the ones with groups).

- In the matrix a group expands to its members (with its subtotal) and collapses to their total, worked
  out with each measure's roll-up. Members not in a group stay as they are.
- Clicking a group's header selects all its members in Tableau.
- Groups are kept per dimension and member name, so they follow the dimension between Rows and Columns,
  and members that disappear with a filter keep their place. The dialog lists up to 600 members per
  dimension.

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

- **Layout**: stepped (indented) or tabular row headers, transpose, column width (by content, fill,
  fixed), row height, frozen headers, banding, hide empty rows / columns.
- **Measures**: display name and number format per measure (*Like Tableau* copies the format Tableau
  uses, *Numbers tab*, or *Custom*).
- **Cells**: tiles (like Matrix Table) or grid, fills for subtotals, grand totals and group Σ totals,
  negative colour, empty cells.
- **Colors**: heat map or data bars, one scale per measure (default, since units differ), per top group
  or for the whole matrix.
- **Headers**, **Sort** (rows by label or by a measure's value), **Tooltip & actions** (click selects the
  members in Tableau, Tableau's own tooltip for single-value cells), **Export** (Excel / CSV as shown or
  all expanded, the data behind it, copy, picture), **Numbers**, **Card** (row limit, default 1,000 rows of
  summary data — with Measure Names, Tableau sends one row per measure), **Presets**.

## Development

`./serve.sh` in `tableau_extensions/`, then <http://localhost:8766/measure-values-matrix/dev/preview.html>
(made-up sample data; data sets: groups across, groups down, year over groups, measures dropped one by one,
one measure, a big one for the row-limit note).
