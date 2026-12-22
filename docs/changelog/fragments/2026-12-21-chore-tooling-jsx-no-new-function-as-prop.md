### chore(tooling): new functions as JSX props are lint errors

`react-perf/jsx-no-new-function-as-prop` leaves the oxlint warn list and runs at `error`, and all
104 findings are fixed, with no disables:

- Handlers that a component makes during render use `useCallback`. Handlers that use nothing from
  the component, and the no-op props in tests, move to module scope.
- A row inside a `.map` becomes its own component that binds its own id, such as the comment cards
  and the Git status filter items in revision.city and the conversation rows in onvibes.
- The shared theme package gives `cycleMode` from `useTheme`, so every theme toggle takes one stable
  handler.
- The f311x prompt input fits its height in a layout effect instead of a new callback ref at each
  render, and the forzamonica cart settles its mutations through one `settleMutation` helper.
