### feat(revision.city): add a search box and a drafts switch to the inbox

The `/inbox` page gets a filter bar above the list: a search box for the title, repository, number
and author, and a "Hide drafts" switch. While a filter is set, the count line reads "12 of 34 pull
requests" with a "Clear filters" button, and an empty result says "No pull requests match these
filters." The filters live in an XState Store for the page, so a reload of the list keeps them, a
reload of the page clears them, and the address does not change.
