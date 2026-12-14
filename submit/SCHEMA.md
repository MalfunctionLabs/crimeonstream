# COS report schema (website + in-game F8)

Same shape as PBR/ROS F8-style reports: a folder (or ZIP) with `report.txt` + optional `screenshot.jpg`.

## Folder name

`COS_<category>_<yyyyMMdd_HHmmss>_<shortid>/`

## report.txt

```
CRIME ON STREAM / LIVE CITY — REPORT
source: website|f8
time: 2026-12-13 21:10:00 America/Denver
category: bug|idea|art|model|fix
player: <display or guest>
build: <client build or web>
scene: <where / what you were doing>
platform: web|windows
location_x_m: <optional metres east>
location_z_m: <optional metres north>
cell: <optional Ccolrow e.g. C0606>

WHAT WENT WRONG / PITCH
<note>

CONTEXT
<doing>

Attachments: screenshot|none
```

## JSON POST (optional `intakeUrl`)

```json
{
  "report_id": "web:cos:bug:20261213T211000Z:abcd",
  "game": "COS",
  "category": "bug",
  "source": "website",
  "text": "note body",
  "doing": "context",
  "player": "guest",
  "build": "web",
  "scene": "",
  "platform": "web",
  "screenshot_jpeg_base64": "<optional, size-capped>",
  "path": "website-submit"
}
```

In-game F8 should write the same folder layout under the game install (`BugReports/`) and may upload this JSON to the Lab feed when connected.
