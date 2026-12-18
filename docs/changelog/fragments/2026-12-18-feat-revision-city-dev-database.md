### feat(revision.city): give the dev worker its own D1 database

The dev worker `revision-city-dev` now binds `DB` to a new D1 database, `revision-city-dev`, apart
from production's. Sign-in for every pr-N preview runs through the dev worker, and each preview is a
version of it, so this one database will hold the accounts of the dev deployment and of every
preview. The deploy planner has a new `devD1DatabaseId` field: the dev entry of a deploy carries it,
so main's deploy applies the drizzle/ migrations to the dev database before it deploys the dev
worker. A preview applies no migrations, so a pull request that adds a migration sees its new tables
in its preview only after it merges.
