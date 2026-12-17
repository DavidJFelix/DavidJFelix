### fix(revision.city): show why a file did not expand

When a file expansion fails, the diff viewer now shows a toast. Before, it showed only "Failed to
load lines" for two seconds. The toast shows the text of the answer when the file endpoints wrote
that text for people: sign-in needed (401), file over 5 MB (413), not a text file (422) and rate
limit (429). For all other failures it shows "Could not load the file. Try again." When the same
file fails again, its toast changes and no second toast appears. The "Failed to load lines" label in
the separator does not change.
