### fix(revision.city): show why a file did not expand

When a file expansion fails, the separator now says why, after "Failed to load lines": "sign in with
GitHub" (401), "file is over 5 MB" (413), "not a text file" (422) or "rate limited, try again later"
(429). For all other failures it says only "Failed to load lines", as before. The label shows for
two seconds, which is the time that `@pierre/diffs` keeps the error on the separator.
