### fix(revision.city): seal the OAuth state cookie

The `diffs-github-oauth-state` cookie was plain JSON, so a cookie that another host or a script
wrote could pass the state check of the sign-in callback. Sign-in now seals the cookie with the
`GITHUB_TOKEN_KEYS` keys, for the host that started the sign-in, with a lifetime of ten minutes. The
callback refuses a plain, expired or other-host cookie. `sealText` and `openText` in
`token-cipher.ts` give the AES-GCM sealing of the GitHub tokens to other text.
