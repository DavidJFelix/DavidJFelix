### feat(login-egress): run the sign-in proxy on AWS behind a Cloudflare Tunnel

The proxy for the last step of a sign-in now has a place to run: one small ECS task on Fargate,
which Alchemy deploys from `main`. The task accepts no connection from the internet. A second
container holds a Cloudflare Tunnel open, and a Worker reaches the proxy through a VPC Service. Both
containers log to CloudWatch, which keeps the lines for 30 days. The service costs about $11 a
month. No Worker uses it yet.

After each deploy, a check calls the proxy as a Worker does and passes when GitHub answers. A manual
run of the deploy job can stop the service, to test what a sign-in does without it. The job stores
no AWS key: it takes a role that trusts only runs on `main`. Until that role exists, the job says so
and does nothing.

The Alchemy and Effect versions moved to the root catalog, because two packages use them.
