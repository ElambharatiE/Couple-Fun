const migrationModules = import.meta.glob('/supabase/migrations/*.sql', { query: '?raw', import: 'default' })

export interface Migration {
  name: string
  sql: string
}

/** The project's real SQL migrations in application order (bundled lazily by Vite). */
export async function loadMigrations(): Promise<Migration[]> {
  const names = Object.keys(migrationModules).sort()
  const migrations: Migration[] = []
  for (const name of names) {
    const sql = await migrationModules[name]()
    if (typeof sql !== 'string') throw new Error(`Migration ${name} did not load as text`)
    migrations.push({ name: name.split('/').pop() ?? name, sql })
  }
  return migrations
}
