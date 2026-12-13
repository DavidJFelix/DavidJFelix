### fix(revision.city): review through the tool loop again

Production reviews ask the tool loop again: `REVIEW_ENGINE` is `tool-loop` in the top-level `[vars]`
of revision.city. In the first review through the harness, 6 of 24 chunk reviews failed, so the
check failed. After the step limit, the model answered with text and not with the JSON answer. One
answer was a usage limit message, and two answers had only one character. The harness engine stays
in the code, and it comes back when these answers are fixed.
