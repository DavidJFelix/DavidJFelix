### fix(revision.city): limit file expansion reads to 5 MB

The GitHub and Codeberg file endpoints read the old and new file so the viewer can expand collapsed
context. They now stop reading a side when it passes 5,000,000 bytes, and do not read it at all when
its Content-Length is over that. Before, they read the whole file into the Worker's memory, so one
large file could use it up. A file over the limit gets a 413 answer with the text "`<file>` is
larger than 5 MB, so the viewer cannot expand it." The GitHub answer keeps the session cookie and
the cache headers. The Symbols limit of 1 MB does not change.
