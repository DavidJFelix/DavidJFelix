### feat(revision.city): review through the harness

Production reviews now ask the `ReviewAgent` of the harness Worker: `REVIEW_ENGINE` is `harness` in
the top-level `[vars]` of revision.city. Each chunk review and each check of a finding asks the
agent, and a review run no longer sends the probe. The dev Worker stays on `tool-loop`, because it
has no `REVIEW_AGENT` binding. To go back to the tool loop, set `REVIEW_ENGINE` to `tool-loop`.
