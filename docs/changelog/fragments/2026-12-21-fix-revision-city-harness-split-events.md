### fix(revision-city): pass on harness model events that the network splits

Since #1375, the harness reads each model reply of an ask with an answer tool through its own
stream, and it passes on only complete events. When a network chunk ended in the middle of an event,
a read gave no complete event, and the stream did not read again. Then the reply stopped until the
answer deadline cut it at 240 s, or, for the answer call, which has no deadline, until the 300 s
time limit of revision.city. Asks of 240 s or more went from 2 of 1,303 before #1375 to 236 of 1,244
after #1392. Only silent harness runs were affected. Now a read that gives no complete event reads
again at once. The smoke test sent each reply in one chunk, so it never split an event; now it sends
each reply in pieces of 16 bytes and fails without the fix, as a new unit test does. The
`watchReply` comment no longer says that a stream with its finish reason stays as it is.
