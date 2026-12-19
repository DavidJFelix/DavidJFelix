### fix(revision.city): leave no orphan check run when GitHub loses an answer

GitHub can create a check run and lose the answer, for example on a timeout. The start step of a
review then tried again and created a second check run. The review completed the second one, and the
first one stayed in progress until GitHub marked it stale 14 days later. A check run now carries the
id of its review run as its external id. The start step looks for an unfinished check run of the run
on the head before it creates one. When every attempt of the start step fails, a new step looks for
that check run and marks it as failed, with the same 15 days of retries as the failure report. A
passed or superseded check run keeps the run id as its external id, which the check run decoding
ignores.
