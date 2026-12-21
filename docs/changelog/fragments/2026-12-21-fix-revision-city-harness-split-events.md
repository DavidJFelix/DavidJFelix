### fix(revision-city): pass on harness model events that the network splits

Since #1375, the harness reads each model reply of an ask with an answer tool through its own
stream, and it passes on only complete events. When a network chunk ended in the middle of an event,
a read gave no complete event, and the stream did not read again. Then the reply stopped until the
answer deadline cut it at 240 s, or, for the answer call, which has no deadline, until the 300 s
time limit of revision.city. Asks of 240 s or more went from 2 of 1,303 before #1375 to 236 of 1,244
after #1392. Now a read that gives no complete event reads again at once. A unit test and the smoke
test send events in small pieces, and both fail without the fix. A local workerd run of 40 asks in
one Durable Object with split model streams stalled without the fix and answered all 40 in at most
7.3 s with it.
