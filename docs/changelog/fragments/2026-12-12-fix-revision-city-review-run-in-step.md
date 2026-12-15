### fix(revision.city): keep the stored review run in step with the check run

After a review run ends, three events can change its check run: a dismissal, the resolve of the last
open thread of the app, and a thread that opens again. The stored review run now gets the new status
of the check run after each of them, so the inbox does not show findings on a check that passes. The
thread sync gives the check run that it changed. The webhook stores the new status after a dismissal
or a sync, and the review run stores it after its own sync, which is now a separate step. A failed
write only warns, and an event for a check run with no stored run changes nothing.
