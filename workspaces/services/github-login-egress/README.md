# github-login-egress

A small proxy for one request: the last step of a sign-in on
[revision.city](../../web-apps/apps/revision.city/README.md), when the Worker sends GitHub the
one-time code and gets an access token. The proxy sends that request to GitHub from an address that
only this service uses.

It does nothing else. The address that it calls is a constant in [`src/proxy.ts`](src/proxy.ts), it
never tries again, and it holds no GitHub secret: the Worker sends its own client ID and secret in
the form, as it does when it calls GitHub itself.

It is in `workspaces/services/`, not with the web apps, because the deploy planner
(`bin/plan-affected-apps.ts`) expects each web app to be a Cloudflare Worker with public routes.

## Requests and answers

The proxy listens on `127.0.0.1:8080`.

| Request                                                                  | Status          | `x-login-egress` | Body                             |
| ------------------------------------------------------------------------ | --------------- | ---------------- | -------------------------------- |
| `POST /login/oauth/access_token`, and GitHub answers                     | GitHub's status | `github`         | GitHub's body                    |
| `POST /login/oauth/access_token`, and the proxy cannot reach GitHub      | 502             | `error`          | `{"error":"github_unreachable"}` |
| `POST /login/oauth/access_token`, and GitHub takes longer than 4 seconds | 504             | `error`          | `{"error":"github_timeout"}`     |
| `GET /healthz`                                                           | 200             | none             | empty                            |
| Every other request                                                      | 404             | `error`          | empty                            |

GitHub gets the form and these headers of the request: `accept`, `content-type` and `user-agent`.
The Worker gets these headers of GitHub's answer: `content-type`, `retry-after` and
`x-github-request-id`.

## Log

The proxy writes one JSON line when it starts, one for each token request, and one when it stops:

```json
{
  "event": "exchange",
  "route": "login-egress",
  "exchangeId": "0b9f5c1e-5a55-4f0e-9d5e-2f1f6f0f7a11",
  "outcome": "answered",
  "status": 200,
  "durationMs": 176,
  "errorCode": null
}
```

`exchangeId` is the `x-exchange-id` header of the request, or null when that is not a UUID. The same
ID is in the log of the Worker, so one sign-in can be found in both. The proxy never logs the form,
a header value other than that ID, or the body of an answer.

## Run it

```sh
bun run dev                              # the proxy on 127.0.0.1:8080
bun run test                             # the contract above
bun run smoke                            # start, answer, stop
docker build -t github-login-egress .    # the image
```
