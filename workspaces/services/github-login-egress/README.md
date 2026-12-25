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

## On AWS

[`alchemy.run.ts`](alchemy.run.ts) makes everything that the service needs: the images, an ECS
service on Fargate in `us-east-2`, a Cloudflare Tunnel, and a VPC Service with the name
`github-login-egress`, which a Worker binds to reach the proxy.

One task has two containers. `cloudflared` holds the tunnel open from the inside, so the task
accepts no connection from the internet. The proxy sends its requests from the public address of the
task. AWS gives each new task another address.

`cloudflared` starts when the proxy answers `/healthz`. ECS replaces the task when the proxy is down
for about 30 seconds.

Both containers log to one CloudWatch log group, which keeps 30 days. The deploy prints its name as
`logGroupName`.

### Deploy

A push to `main` deploys the service when it changes this directory or a root file that sets the
versions of the deploy tools, such as `bun.lock`
([workflow](../../../.depot/workflows/cd-deploy-github-login-egress.yml)). The job gets its AWS
rights from the role in the Depot variable `AWS_LOGIN_EGRESS_ROLE_ARN`. After the deploy,
[`bin/check-live.ts`](bin/check-live.ts) calls the proxy through the VPC Service, as a Worker does.

### Stop and start

```sh
depot ci dispatch --repo davidjfelix/davidjfelix --ref main \
  --workflow cd-deploy-github-login-egress.yml --input desired_count=0
```

`desired_count=1` starts it again, and so does the next deploy from a push.

### Remove

Remove the binding from each Worker first, because a Worker that binds a deleted VPC Service cannot
deploy. Then run this with AWS credentials for `us-east-2` (`AWS_REGION`) and the
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` of the deploy job in the environment:

```sh
node_modules/.bin/alchemy destroy --stage prod
```

### Cost

About $10.86 for a month of 730 hours, at the prices of December 2026 for
[Fargate](https://aws.amazon.com/fargate/pricing/) and
[public IPv4 addresses](https://aws.amazon.com/vpc/pricing/) in `us-east-2`:

| Part                | Price per hour      | Per month |
| ------------------- | ------------------- | --------- |
| 0.25 vCPU, ARM      | $0.03238 for 1 vCPU | $5.91     |
| 0.5 GB of memory    | $0.00356 for 1 GB   | $1.30     |
| Public IPv4 address | $0.005              | $3.65     |

The images in ECR ($0.10 per GB in a month) and the logs add a few cents.

## Run it

```sh
bun run dev                              # the proxy on 127.0.0.1:8080
bun run test                             # the contract above
bun run smoke                            # start, answer, stop
docker build -t github-login-egress .    # the image
```
