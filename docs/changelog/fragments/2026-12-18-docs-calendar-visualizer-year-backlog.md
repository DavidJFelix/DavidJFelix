### docs(calendar-visualizer): add the displayed year to the backlog

The calendar always draws 2025 and does not print the year. So the live page shows the weekdays and
holidays of last year with no label. The app has a low priority, so this change adds no code. The
plan now has a backlog item: decide the year together with the purpose of the app. The year change
will also make the position of each weekday header its React key, because the letters S and T occur
twice.
