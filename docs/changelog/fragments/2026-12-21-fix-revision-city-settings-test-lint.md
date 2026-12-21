### fix(revision.city): make the settings page test pass the Testing Library lint rules

The settings page test from #1407 landed after #1415 turned on the Testing Library and jest-dom
lint rules, so main's lint failed. The test now queries through `screen`, asserts with jest-dom
matchers, and finds the Sign out everywhere form by its accessible name, which the form now has.
