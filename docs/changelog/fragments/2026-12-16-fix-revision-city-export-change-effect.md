### fix(revision.city): give a gained or lost export its effect on the semantic diff page

On the Semantic Diff page, a symbol that lost its export is now Breaking, and a symbol that gained
its export is Additive. This rule wins over the rule of the change type, so a function that only
lost `export` is no longer Compatible, and a Go rename from `load` to `Load` is Additive. A new or
deleted file in a language with no export rule now shows under "No export rule for this language
yet", and its row no longer says that no other file can name its symbols.
