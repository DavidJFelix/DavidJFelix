### docs(docs): track the lint rules that wait for types in oxlint JS plugins

A new blocked project, `type-aware-js-plugin-rules`, lists the TanStack rules that read the
TypeScript type checker: Query's `no-void-query-fn`, Router's `prefer-structural-sharing`, and the
two rules of the Start plugin. oxlint does not give its JS plugins type information yet. The plan
says where each rule goes and how to check that the types work.
