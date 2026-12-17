# revision.city — Context

revision.city (`apps/revision.city`) is a version control service centered on review. This glossary
holds the words of the diff viewer under `/diffs`, its Symbols tab, its Semantic Diff tab, the inbox
and the flags. The words of the review engine join it later.

## Language

### Diff viewer

**Diff**: The file changes of one pull request, one commit or one compare, as the viewer shows them.
_Avoid_: patch, changeset

**Compare**: A diff between two refs of one repository, named by a range such as `main...feature`.
_Avoid_: range diff, branch diff

**Diff URL**: The address of a pull request, commit or compare on GitHub or Codeberg. The viewer
path is the same address after `/diffs/`. _Avoid_: patch URL, diff link

**Share card**: The image that a shared viewer link shows in a chat or a feed. _Avoid_: OG image,
unfurl image

**File diff**: The changes to one file in a diff. _Avoid_: diff item, entry

**Hunk**: One run of changed lines and the context lines around them, inside a file diff. _Avoid_:
block

**Collapsed context**: The unchanged lines between hunks that the viewer hides until a visitor
expands them. _Avoid_: hidden lines, gap

**Split view** / **Unified view**: The two layouts of a file diff: old and new side by side, or one
column with the deleted lines above the added lines. _Avoid_: side-by-side, inline view

**Full diff**: The view of a diff as file diffs, line by line. The "Full Diff" tab shows it.
_Avoid_: raw diff, code view

**Semantic diff**: The view of what a diff changes about the code: its exported symbols, its renames
and moves, and then the rest. The "Semantic Diff" tab shows it. _Avoid_: summary, smart diff

**File tree**: The sidebar list of the files in a diff, each with its Git status letter. _Avoid_:
file list, file browser

**Comment**: A note that a visitor adds on one line of a file diff. Today a comment stays in the
page, and the viewer does not post it to GitHub or Codeberg. _Avoid_: annotation

### Inbox

**Inbox**: The page at `/inbox` that lists the open pull requests that a signed-in visitor can open
in the viewer, each with the reasons it is there. _Avoid_: pull request list, dashboard

**Inbox reason**: Why a pull request is in the inbox: GitHub asked the visitor for a review, the
visitor is an assignee, the repository belongs to the visitor or to one of the organizations of the
visitor, or the visitor watches the repository. _Avoid_: group, kind

### Symbols

**Symbol**: A named declaration in a file diff, such as a function, a class, a method or a config
key. _Avoid_: entity

**Exported symbol**: A symbol that code in another file can name. A member of a symbol that is not
exported is not exported. TypeScript and JavaScript: a declaration under `export`, a name in an
`export {...}` list, or an assignment to `module.exports` or `exports`, but not a `private` or
`#name` class member. Go: a top-level function, method, type, constant or variable whose name starts
with an upper case letter. Rust: an item with `pub` (but not `pub(self)`), a `#[macro_export]`
macro, or an item of a trait or a trait impl. A Rust impl block counts unless its module declares
its type or its trait without `pub`. Python: a name at module or class level with no leading `_`, or
a name that starts and ends with `__`, such as `__init__`. Java: `public` or `protected`, or a
member of an interface that is not `private`, but not a member of an anonymous class. Other
languages have no rule yet. _Avoid_: public symbol, external symbol

**Symbol kind**: The category of a symbol, shown as a short label such as `fn`, `class` or `key`.
_Avoid_: entity kind, symbol type

**Symbol change**: One change to a symbol between the two revisions of a file: added, modified,
renamed, moved or deleted. A symbol that only gained or lost its export is modified. A member that
gained or lost its export only because its parent symbol did has no change for that. _Avoid_: entity
change

**Renamed** / **Moved**: A renamed symbol has a new name and the same or a similar body. A moved
symbol has the same name under a different parent symbol. _Avoid_: relocated

**Symbol diff**: The list of symbol changes in one file diff. _Avoid_: entity diff

**Declaration**: The text of a symbol from its start to its body, such as the decorators, name,
parameters and return type of a function. A symbol change holds the declaration in each revision
that has the symbol, except when the symbol has no body or the text is over 500 characters. _Avoid_:
signature, which the symbol code uses for the hashes of a symbol

**Body hash**: The hash of the tokens of a symbol without its name, on an added or a deleted symbol
change. White space does not change it. An added change and a deleted change with the same body hash
have the same tokens in the same order, such as a function that moved to another file. Indentation
is not a token, so two Python bodies that nest a line differently can have the same body hash.
_Avoid_: content hash, which also holds the name

### Flags

**Flag**: A switch in `src/flags/flags.ts` that turns an unfinished feature on or off. Each flag has
a default for each environment: local, preview and production. _Avoid_: feature toggle, feature gate

**Flag override**: The on or off value that a visitor sets for a flag in the `flag-overrides`
cookie. It wins over the default, for that visitor only. _Avoid_: flag setting, flag preference

### Semantic diff

**File class**: What a file in a diff is, from its path alone: code, a test, docs or config. The
semantic diff reads the symbols of code files only. _Avoid_: file type, file kind

**Public surface**: The changes to exported symbols in a diff, one row for each change. A new or
deleted file with exported symbols is one row. A cross-file move is one row when the old file
exported the symbol, or when only the new file exports it. _Avoid_: public API, API changes

**Effect**: What a change to an exported symbol does to the code that uses the symbol: breaking,
unknown, additive or compatible. A rule gives the effect and its reason. Compatible means that the
callers do not need to change, not that the behavior stays the same. _Avoid_: impact, severity

**Cross-file move**: A symbol that a diff deletes from one file and adds to another file, with the
same body hash. Its deleted and its added symbol change are one change, not a removal and a new
symbol. The symbol can get a new name on the way. When the old file exported the symbol, the effect
is unknown, because the old file can export the symbol again from the new file. _Avoid_: moved
symbol, which in a symbol diff is a symbol under another parent in the same file
