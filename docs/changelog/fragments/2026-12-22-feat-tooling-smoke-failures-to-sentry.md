### feat(tooling): report a failed production smoke check to Sentry

When the `smoke production` step of the web-apps deploy fails after all its attempts,
`bin/smoke-url.ts` now sends one event to the app's own Sentry project. The event gives the app, the
commit as the release, each problem, and the number of attempts. All failures of an app go into one
Sentry issue, "Production smoke check failed". The event count of that issue shows how often the
check fails.

The step uses the DSN that the build gives the browser, the `SENTRY_DSN_<app>` workflow variable. So
the step needs no new secret. An app without that variable sends nothing, and previews send nothing.
The step stays red when the check fails, also when Sentry does not accept the event.
