### fix(djf.io): show the sun in light mode and the moon in dark mode

The theme button on djf.io showed the moon in light mode and the sun in dark mode. davidjfelix.com
and calendar-visualizer show the current mode: the sun in light mode, the moon in dark mode, and a
monitor in system mode. djf.io now does the same. Each icon has a `data-icon` name, and an e2e test
checks that only the correct icon shows in each of the three modes. The spoken label of the button
does not change.
