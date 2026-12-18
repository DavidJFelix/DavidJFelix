import {defineConfig} from 'drizzle-kit'

// This config only generates migrations: `db:generate` compares the schema with
// drizzle/meta and writes the next SQL file into drizzle/. `cf d1 migrations
// apply <database id> --dir drizzle` applies the migrations, so this file holds
// no database credentials.
export default defineConfig({
  dialect: 'sqlite',
  schema: ['./src/reviews/lib/schema.ts', './src/accounts/lib/schema.ts'],
  out: './drizzle',
})
