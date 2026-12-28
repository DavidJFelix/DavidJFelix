### feat(battleground): give each game pull request its own preview link

`cd-preview-battleground` builds the web version of a pull request that changes the game, deploys it
to a Worker of its own (`battleground-pr-<N>`), and posts the link in a comment. Each push updates
the same link. The game files go to a separate R2 bucket, `battleground-preview-files`, so a preview
never touches the files of the live game. When the pull request closes, the workflow deletes the
Worker and its files.
