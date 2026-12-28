# Writing a UBA spec for the validator

The UBA Validator checks every UBA event the app sends during a test against a spec: a list of the
events each screen must send, and what their params must contain. You write the spec in Excel and
save it as CSV. Testers import the file into the validator's side panel.

[`uba-spec-sample.csv`](../extension/uba-spec-sample.csv) is a short example of a feature sheet (four rows);
testers can also download it from the panel's **Sample CSV** button. Each row's **Note** says what its
rule means. Copy it as a starting point; the tables below cover every rule and column.
The iimjobs baseline, the events every screen already sends, is built into the extension
([`../extension/baseline.csv`](../extension/baseline.csv), from the "Current Uba Events" sheet), so nobody
imports it. For a new feature, write a sheet with only its new events: it is checked together with the baseline.

## Columns

| Column | Required | What to put |
|---|---|---|
| **Screen** | yes | A name for the screen, as testers will see it. Rows with the same Screen form one screen. |
| **PageNames** | no | The exact `pageName` value(s) the app sends on this screen, separated by `;`. Defaults to the Screen name. |
| **Event** | yes | The event name, exactly as the app sends it (`loginPageClick`). |
| **Params** | no | The rules, as `key=rule; key=rule`. Params you leave out are not checked. |
| **Min** | no | How many times the event must arrive during one visit to the screen. Default 1. |
| **Max** | no | The most times it should arrive. Going over it is noted, not failed. Leave it empty for views: the app re-sends a view when it returns to the foreground. |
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
- **A row joins the screen that already uses its pageName.** If your Screen name differs from the
  baseline's (`Job Feed` for the baseline's `Jobfeed`), the row still lands on that screen, so its
  event is checked wherever the tester is when the app sends it.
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
| Passed | seen with every rule passing, at least Min times. Once passed it stays passed for the whole test: a later bad copy, or more copies than Max, is noted but does not change it |
| Wrong params | seen, but never yet with every rule passing; the row shows expected vs actual |
| Missing | the tester left the screen, or pressed **Finish**, while it was still pending |

Coming back to a screen reopens it; what already passed there stays passed.

## Getting your sheet back, marked

After a test run, the tester clicks **Export results** in the panel. It returns **the CSV that was
imported**, with all your own columns and rows unchanged, and five columns added to every event row:

| Column | Shows |
|---|---|
| **Status** | Passed, Wrong params, Missing, Pending, or **Not visited** if the test never reached the screen |
| **Fired** | Yes if the event arrived at least once, No if not |
| **Times fired** | how many times it arrived |
| **Missing params** | params the rules ask for that the event didn't send (`none` if all were there) |
| **Wrong values** | params sent with a value the rule doesn't allow, as expected vs actual. On a Passed row: notes on other copies (*passed, but another copy had: ...*, *fired 3 times, Max 1*) |

An automation run produces the same file without anyone clicking: see the main README, "Automation runs".

Events nobody listed are added at the end: *Unexpected* (on a known screen) and *Unknown* (a
`pageName` no screen lists). Results add up over every visit to a screen. The file can hold real values from
failing params, so keep it inside the team.
