import Better from 'knex/lib/dialects/better-sqlite3';
import { DatabaseSync } from 'node:sqlite';
// Exercise Knex migrations and disk transactions even under npm ci --ignore-scripts.
export class Local extends Better {
  _driver() {
    return DatabaseSync;
  }
  async acquireRawConnection() {
    const db = new DatabaseSync(this.connectionSettings.filename);
    return {
      close: () => db.close(),
      prepare: (sql: string) => {
        const stmt = db.prepare(sql);
        return {
          reader: !!stmt.columns().length,
          run: (args: string[]) => stmt.run(...args),
          all: (args: string[]) => stmt.all(...args),
        };
      },
    };
  }
}
