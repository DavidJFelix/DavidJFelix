### fix(alchemy-state-viewer): show rows whose whole record is a secret

The resource and stage pages no longer fail when a row's whole `props`, `attr` or `old` value is a
redacted or duration envelope. Masking turns such a value into a string, and the pages parsed the
masked row against the raw schema, which requires a record there. `maskStateView` now parses the
masked row with a schema that allows any JSON in those three fields. Revision City found this on
PR 1408.
