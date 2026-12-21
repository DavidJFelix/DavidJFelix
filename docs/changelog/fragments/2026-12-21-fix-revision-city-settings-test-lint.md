### fix(revision.city): settings page test passes the Testing Library rules

The settings page test from #1407 landed after the Testing Library lint rules of #1415, and its 14
findings made main's lint fail. The test now queries through `screen`, asserts with jest-dom
matchers, and relies on the automatic cleanup. For the sign-out-everywhere form, it clicks the
button and reads the `method` and `action` of the form that the submit event comes from, instead of
a walk up the DOM from the button.
