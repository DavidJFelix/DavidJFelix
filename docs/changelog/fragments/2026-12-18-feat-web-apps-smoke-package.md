### feat(web-apps): add a shared smoke check package and use it in revision.city

The new `@davidjfelix/smoke` package holds the smoke check of the web apps. `checkRoute` is the
contract for one route: a complete production page with no dev-mode entry, and every JS and CSS file
that the page names on its own origin serves as a file, not as an HTML page. A redirect to another
origin fails the route, and the check follows redirects itself, so its headers (an Access token)
never go to another origin. `runLocalSmoke` starts the server of an app's production build, checks
its routes and any extra checks, and stops the server, also after a failure. A failed run prints the
end of the server output.

revision.city is the first app to use it. Its smoke check now fetches every client asset of each
route, not only the first one, so a missing JS chunk fails the check.
