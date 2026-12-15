# XLSX summary cell types — live export regression

The production browser export on 2026-12-15 successfully downloaded a real OOXML ZIP with six worksheets: Sessions, Misses, Courses, Target definitions, Post targets and Summary. It contains 66 session rows (one excluded test record), 65 statistical sessions, 62 competitions, 3 training sessions, 122 miss registrations / 123 missed clays, 73 course rows, 6 target definitions and 220 post targets. Winner-relative mean is 90.28472318820898%; the data agrees with the independent baseline for that metric. The ZIP integrity check passed.

The check found an actual formatting defect: `Scores included in weighted hit %` exported the count 62 as 0.62 with a percentage cell format. Percentage conversion was inferred from any `%` character in a metric label, including this count label. Summary percentage rows now declare their value type explicitly; counts remain numeric whole values. The summary export timestamp also declares its date/time type and becomes a true spreadsheet date. Existing sheet names and visible headers remain intact.

Regression reads the generated workbook through ExcelJS and asserts sample count, true percentage value/format, summary timestamp type and empty-data behavior, alongside the existing six-sheet, Unicode, 2,200-session, date, source-field and ownership-filter cases. No data migration or correction to saved scores is involved.

What's new: v11.12.26. Social: only a reliability-roundup candidate. Native Apple Numbers, Excel and Google Sheets opening remain unverified; OOXML/ExcelJS validation alone is not an interoperability signoff. No unrelated feature.
