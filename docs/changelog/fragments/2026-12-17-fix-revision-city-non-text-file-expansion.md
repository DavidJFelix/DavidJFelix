### fix(revision.city): refuse to expand files that are not text

The GitHub and Codeberg file endpoints send both sides of a file as JSON, so the viewer can expand
collapsed context. JSON writes a control character such as NUL as six characters, and an invalid
UTF-8 byte as three bytes. So a 5 MB file that is not text could become about 30 MB of JSON for each
side. The endpoints now count the JSON size of each side before they answer. The count stops past
10,000,000 bytes, which is two times the 5 MB read limit. Ordinary UTF-8 text of 5 MB stays under
it. A side over it gets a 422 answer with the text "`<file>` is not a text file, so the viewer
cannot expand it." The GitHub answer keeps the session cookie and the cache headers.
