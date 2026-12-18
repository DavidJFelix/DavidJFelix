### fix(djf.io): send Vary: Accept on HTML pages that also have a Markdown form

A djf.io page has two forms. A request with `Accept: text/markdown` gets Markdown, and other
requests get HTML. Before, only the Markdown answer had `Vary: Accept`. So a cache could give the
stored HTML to a request for Markdown. Today no request gets the wrong form, because the
`Cache-Control` header makes a cache check each page with the server before reuse. A longer cache
time would make the problem real.

Now the HTML answer of a GET or HEAD of a page also has `Vary: Accept`. The worker adds `Accept`
once to the `Vary` values that the page already has, and keeps `Vary: *` as it is. It does not read
the HTML body. Error answers, answers to other methods, and answers that are not HTML do not change.
