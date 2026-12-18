### refactor(theme): let one controller own the theme behavior

`bindThemeToggle` is the toggle of the three Astro apps. It kept its own copy of the storage read
and write, the OS preference listener, and the cross-tab storage listener, and it removed none of
them. It now drives a `createThemeController` and returns a function that removes the click listener
and destroys the controller. The toggle and `ThemeProvider` now apply the theme to the document
through one function, `applyThemeToDocument`.

`ThemeProvider` used a module controller with the fixed key `theme`, but the bootstrap script took a
key. The provider now takes the same options as `createThemeBootstrapScript` and keeps one
controller per storage key. The five React apps pass one options object to both. pkg.dog parses the
stored mode with `@davidjfelix/theme/schema` and no longer keeps its own copy of the schema.
`@nuxtjs/color-mode` still applies the theme in pkg.dog before first paint. No app changes what it
shows.
