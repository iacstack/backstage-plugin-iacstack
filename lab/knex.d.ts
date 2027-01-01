// The test dialect extends the Knex client and opens a named local file.
declare module 'knex/lib/dialects/better-sqlite3' {
  import { Knex } from 'knex';
  export default class Better extends Knex.Client {
    connectionSettings: { filename: string };
  }
}
