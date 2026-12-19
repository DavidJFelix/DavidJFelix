### fix(revision.city): read public pull requests with an installation token

The share card lookup and a signed-out diff's API fallback sent the GitHub App's client id and
secret as basic auth. GitHub answers that with 401 "Bad credentials" on the REST API, because it
accepts client credentials there only from OAuth apps. So these reads always fell back to the
anonymous limit of 60 requests an hour for the Worker's address, and production logged 201 such 401s
in 30 days. Now they send an installation token that asks for metadata read only. The token is
minted with the app's private key, kept for the Worker's life until 5 minutes before it expires, and
shared by concurrent reads. A private repository's pull request still reads as missing on the share
card. When GitHub gives no token, the diff fallback is withheld and logged as `no-token`.
