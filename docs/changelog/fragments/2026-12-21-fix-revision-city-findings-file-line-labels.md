### fix(revision-city): post findings that give a file line as their label

A reviewer gives each finding a label of the diff piece. After a `read_file` call, the model often
gave the file line number instead. When that number was past the last label of the piece, the
finding was dropped with no log. About one answer with findings in five had such a number, on both
engines. Now the number gets repaired when the finding names the file of the piece and the number is
a new-file line of the piece. Then the finding posts on the line the model named. The end of a range
is repaired the same way. An end that is not a new-file line of the piece makes the range one line
and drops its suggestion. Nothing else is repaired. Each repaired or dropped finding writes a
`finding outside chunk` event. The event gives the engine, the reviewer, the path, the label given,
the number of labels in the piece, the new labels of a repaired finding, and the reason of a dropped
finding.
