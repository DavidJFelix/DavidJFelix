### fix(revision.city): read the review guides when GitHub cuts the file tree

GitHub cuts the recursive file tree of a very large repository. Before, a review of such a
repository then got no `AGENTS.md` guide, and no log said so. Now the review reads the guides
directly at the base commit. For each selected file it asks for the `AGENTS.md` paths from the
folder of the file up, and it stops at the first guide that exists. It asks for each path once. The
guides and their limits are the same as from the full tree. Only a symlink named `AGENTS.md`
differs. The tree gives the link text. The direct read gives the target file, or no guide when the
target is not a file. A guide over 1 MB comes from the blob endpoint. One read of the guides makes
at most 100 of these lookups. Past that limit, the root guide is still read. The files that were not
looked up add no folder guide, and one warning gives the number of lookups that were left out.
