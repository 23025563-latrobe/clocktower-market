# Submitted Run database

`submitted-run.sqlite` contains the Submitted Run **`RUN-20261129-084028-3PIZ`**: its frozen configuration, the complete 60-day history and version 1 of the written findings. The application opens this file read-only at startup, so the run is available for inspection immediately. Runs created in the app go to `data/workspace.sqlite`, never here.

- Created by `node scripts/create-submitted-run.js --seed 20270503` (model version 1.0.0). The script refuses to overwrite an existing file.
- SHA-256 of `submitted-run.sqlite`: `c515fe97138e92d01bac1e896fff99a91f3a12997d12386b86b62662e199b88c`. This file has not changed since the run was created.
- Checks at creation: 21 of 21 assurance checks PASS; `PRAGMA integrity_check` = `ok`; journal mode `delete` (a single self-contained file, no sidecars). After the 5 December 2026 refinement, the expanded assurance (26 checks) also passes on the unchanged file.

## Written findings and their versions

- `commentary.json` is the source of commentary version 1, stored inside `submitted-run.sqlite` when the run was submitted (34 of 34 cited figures matched).
- `commentary-v2.json` is the source of version 2, which corrects version 1 after an independent audit (see its `revision` block). It is stored in **`commentary.sqlite`**, a separate insert-only database, so that the correction does not modify the Submitted Run archive. `node scripts/attach-commentary.js --file submission/commentary-v2.json` stored it only after all 51 cited figures matched the run's stored history, including figures read from single records (for example Store Brain event 264).
- `commentary-v3.json` is the source of version 3, an editorial correction of version 2: the sushi conclusion now separates how often shortages and surpluses occurred from what they cost, A$686.43 is described as an estimated gross margin associated with unmet demand, and the cash bridge states that write-offs generate no cash. It is stored in `commentary.sqlite` after all 52 cited figures matched.
- The app shows the latest version (currently 3) by default and lists every stored version on the Findings page. The JSON files are import sources only; the app reads commentary from SQLite.

## Clarifications

Some source descriptions frozen with this run were imprecise (the WUR waste monitor link, the chains' gross-margin figures, the King's Birthday source, now confirmed on the Business Victoria page, and how closely each "observed" shelf price matches its listing). The frozen configuration is not edited. Dated clarifications are shown beside it in the app (Model declaration, section 9, and Store setup) and recorded in `docs/research-record.md`. No price, cost, rule or result changed.

An earlier archive with identical results was superseded before handover because one source description in its frozen configuration miscounted the observed prices (31 instead of 30). In line with the brief, the run was not edited: a new run was created and the earlier file was set aside outside the project.
