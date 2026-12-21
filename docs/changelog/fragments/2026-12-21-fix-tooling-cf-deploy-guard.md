### fix(tooling): restore the cf deploy guard

The one forced deploy of #1379 is done, so the revision.city workers run main with the sign-in
switch of #1361. The deploy runs `cf deploy --prebuilt` again, without `--force`, so a CI deploy
stops when a Worker changed outside a deploy. The workflow comment says what to do when a secret
update sets off the guard.
