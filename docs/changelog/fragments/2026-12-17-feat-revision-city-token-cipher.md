### feat(revision.city): add token cipher and session id modules

Two new modules in `src/accounts/lib/` prepare the move from a cookie that holds the GitHub token to
accounts on the server. `token-cipher.ts` encrypts a GitHub token with AES-256-GCM and a fresh
96-bit nonce for each encryption. The associated data names the user id and the token field, so a
ciphertext moved to another row or column does not decrypt. The keys come from one secret that lists
`<version>:<base64 key>` entries, separated by commas. The highest version encrypts, and every
listed version decrypts. `session-id.ts` creates a random 256-bit session id and hashes it with
SHA-256 for storage. It reads a cookie value only when the value has the shape of a session id. A
new `src/lib/base64.ts` holds the base64 helpers of both modules. Nothing uses the modules yet;
later changes add the tables, the store and the sign-in switch.
