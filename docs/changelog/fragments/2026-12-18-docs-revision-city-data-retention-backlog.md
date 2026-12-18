### docs(revision.city): add data retention to the backlog of the reviews plan

Nothing deletes old review results from the revision.city database. The database held 14 MB on
2026-12-17 and grew about 7 MB a month, far under the D1 limit. So no clean-up is built now. D1 is a
temporary home for this data. The reviews plan now has a backlog item to decide the data retention
and the database design together.
