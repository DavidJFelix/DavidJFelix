### chore(tooling): new objects as JSX props are lint errors

`react-perf/jsx-no-new-object-as-prop` runs at `error`, and all 36 findings are fixed, with no
disables. This empties the oxlint warn list in the root config:

- Objects that use nothing from the component move to module scope: router `search`, `params` and
  `activeProps` values, the Sonner toast options, test frames and fixtures, and the f311x loader
  styles, which are now made once per item and size.
- Objects that come from props or state use `useMemo`, such as link params from a product handle and
  the position of the revision.city URL error.
- revision.city's `CHANGE_STYLES` entries carry a ready `textStyle`, so the symbol rows pass one
  shared object.
