### feat(login-egress): add a proxy for the GitHub token request of a sign-in

GitHub sometimes answers 429 to the last step of a revision.city sign-in, the request that turns the
one-time code into an access token. Why it does so is not known. The new `github-login-egress`
service will send that request from an address that no other site uses. This first part is the proxy
and its container image. Nothing runs or uses it yet. The proxy accepts one path, always calls the
same GitHub URL, does not try again, and stops waiting for GitHub after 4 seconds. Its log has the
exchange ID, status, duration, and outcome, and never the code, a token, or the client secret.

The service is the first member of `workspaces/services/`, a new tree for services that run in
containers. The web app tree is for Cloudflare Workers: the deploy planner needs a Worker name,
routes, and a deploy command for each directory there. CI, Renovate, and the Markdown check now
cover the new tree, and the agent rules name it as the exception to "deploy to Cloudflare".
