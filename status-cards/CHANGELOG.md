# Changelog — Status Cards

All user-visible changes to this extension. Newest first. The version is the `extension-version` in `status-cards.trex`.

## 1.1.2 — 2026-12-30
- Fixed: Tableau refused the extension (“Error parsing extension manifest”, FD722608), because it had five tiles and four is the limit. The status field now goes on Tableau's own Tooltip tile instead of a Status tile.

## 1.1.1 — 2026-12-30
- Renaming a field or parameter in Tableau no longer breaks the chart: its settings, {Field} texts and formulas follow the new name, also when it was renamed while the dashboard was closed.

## 1.1.0 — 2026-12-30
- Days that are shown with the same text (e.g. Dec 2026) are no longer merged into one date.
- Big number → month to date and year to date, against the whole target or the part so far.
- Details window: a click on the link row opens a window on top of the dashboard with day, month and year to date, targets, achievement, daily pace, forecasts and a chart of the year. Set it up in Format → Details window.

## 1.0.0 — 2026-12-30
- First version: KPI cards with a status pill, a big number, the change against a target or the previous date, a trend line, a comparison text and an optional link row. One card per measure or per member of a dimension, with settings per card, presets and Tableau parameters as controls.
