// The SQLite test adapter extends this internal dialect, which Knex does not type.
declare module 'knex/lib/dialects/better-sqlite3' {
  import type { Knex } from 'knex';
  export default class Better extends Knex.Client {
    connectionSettings: { filename: string };
  }
}
