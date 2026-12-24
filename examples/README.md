# Writing a UBA spec for the validator

The UBA Validator checks every UBA event the app sends during a test against a spec: a list of the
events each screen must send, and what their params must contain. You write the spec in Excel and
save it as CSV. Testers import the file into the validator's side panel.

[`uba-spec-reference.csv`](uba-spec-reference.csv) is a worked example with real iimjobs screens.
Each row's **Note** says which rule it demonstrates. Copy it as a starting point.
The full iimjobs spec built from the analytics sheet is [`../specs/iimjobs-uba.csv`](../specs/iimjobs-uba.csv).

## Columns

| Column | Required | What to put |
|---|---|---|
| **Screen** | yes | A name for the screen, as testers will see it. Rows with the same Screen form one screen. |
| **PageNames** | no | The exact `pageName` value(s) the app sends on this screen, separated by `;`. Defaults to the Screen name. |
| **Event** | yes | The event name, exactly as the app sends it (`loginPageClick`). |
| **Params** | no | The rules, as `key=rule; key=rule`. Params you leave out are not checked. |
| **Min** | no | How many times the event must arrive during one visit to the screen. Default 1. |
| **Max** | no | The most times it may arrive. Leave it empty for views: the app re-sends a view when it returns to the foreground. |
| **Note** | no | Anything the tester should know. It is shown next to the row. |

## Rules for a param

| Write | Passes when the param is | Example |
|---|---|---|
| `text` | exactly this text, same capitals | `actionType=click` |
| `*` | sent and not empty, any value | `jobID=*` |
| `re:^(A\|B\|C)$` | any one of the listed values | `actionSrc=re:^(Submit\|ForgotPassword\|Google)$` |
| `re:^Name_.+$` | the fixed part followed by any text | `actionSrc=re:^(FilterChip_.+\|JobCard)$` |
| `re:^\d+$` | a whole number | `jobPos=re:^\d+$` |
| `!absent` | not sent at all | `sessionUsername=!absent` |
| *(nothing after `=`)* | sent, and empty | `source=` |

## Choosing rows

- **One row per event** (recommended): list every allowed value in one `re:^(A|B|C)$` rule. The row
  passes when any listed button is used with correct params, and turns red if a value is not in the list.
- **One row per button**: one row per `actionSrc` value. Each row is a checklist item that shows
  *Missing* if the tester never taps that button. Use this only when every button must be tested,
  and list every button: a click no row covers shows *Wrong params*.

## Things that trip people up

- **Capitals count.** `others` and `Others` are different values. The live app sends `Others`.
- **PageNames must match the app exactly**, spaces included (`Applied Jobs`, not `AppliedJobs`). An
  event whose `pageName` no screen lists goes to *Unknown*.
- **One screen can have several pageNames.** Job detail sends `JD` with its views and `JobDetail`
  with its clicks, so its PageNames is `JobDetail; JD`.
- **Don't list `analyticsSource`.** The validator only looks at UBA events anyway.
- **A value cannot contain `;`** (it separates rules), and a cell with a comma needs Excel's
  normal quoting, which Excel does for you.
- **Save as CSV UTF-8**: File → Save as → *CSV UTF-8 (Comma delimited)*.
- **Importing adds and updates, it never deletes.** To rename or remove a screen, delete it in the
  panel first, then import.

## What the tester sees

| Status | Meaning |
|---|---|
| Pending | screen visited, event not seen yet |
| Passed | seen with every rule passing, at least Min times, and never with a failing rule |
| Wrong params | seen at least once with a failing rule; the row shows expected vs actual |
| Duplicate | seen more than Max times |
| Missing | the tester left the screen, or pressed **Finish**, while it was still pending |
