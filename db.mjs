import fs from 'node:fs';
import path from 'node:path';

/**
 * Camada de persistência híbrida:
 * - Em produção (quando DATABASE_URL está configurada, ex: Neon / Supabase / PostgreSQL):
 *   salva automaticamente no PostgreSQL com criação automática da tabela e fila serializada de escrita.
 * - Em desenvolvimento local (sem DATABASE_URL):
 *   salva localmente em data/db.json (gravação atômica).
 */

export function createDatabaseManager({ dataDir, createInitialDb, runMigrations }) {
  const dbPath = path.join(dataDir, 'db.json');
  const databaseUrl = String(process.env.DATABASE_URL || '').trim();

  let pool = null;
  let storageMode = 'local-json';
  let cachedDb = null;
  let writeChain = Promise.resolve();

  function saveLocalFile(db) {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const tmpPath = `${dbPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf-8');
    fs.renameSync(tmpPath, dbPath);
  }

  function loadLocalFile() {
    if (!fs.existsSync(dbPath)) {
      const initial = createInitialDb();
      saveLocalFile(initial);
      return initial;
    }
    const raw = fs.readFileSync(dbPath, 'utf-8');
    const parsed = JSON.parse(raw);
    if (runMigrations(parsed)) {
      saveLocalFile(parsed);
    }
    return parsed;
  }

  async function init() {
    if (databaseUrl) {
      try {
        const pgModule = await import('pg');
        const Pool = pgModule.default?.Pool || pgModule.Pool;

        const useSsl =
          !databaseUrl.includes('localhost') &&
          !databaseUrl.includes('127.0.0.1') &&
          !databaseUrl.includes('sslmode=disable');

        pool = new Pool({
          connectionString: databaseUrl,
          ssl: useSsl ? { rejectUnauthorized: false } : false,
          max: 5,
          idleTimeoutMillis: 30000,
          connectionTimeoutMillis: 15000,
        });

        await pool.query(`
          CREATE TABLE IF NOT EXISTS cag_app_state (
            id TEXT PRIMARY KEY,
            payload JSONB NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
        `);

        const { rows } = await pool.query(
          `SELECT payload FROM cag_app_state WHERE id = 'main' LIMIT 1;`
        );

        if (rows.length > 0 && rows[0]?.payload) {
          cachedDb = rows[0].payload;
          if (runMigrations(cachedDb)) {
            await persistToPostgres(cachedDb);
          }
          console.log('[DB] Conectado ao PostgreSQL com sucesso (dados carregados da nuvem).');
        } else {
          // Primeira inicialização no PostgreSQL: cria dados iniciais (ou importa db.json local se existir)
          cachedDb = createInitialDb();
          await persistToPostgres(cachedDb);
          console.log('[DB] Conectado ao PostgreSQL com sucesso (banco inicializado pela primeira vez).');
        }

        storageMode = 'postgres';
        return;
      } catch (err) {
        console.error('[DB] ERRO ao conectar no PostgreSQL:', err.message);
        throw err;
      }
    }

    cachedDb = loadLocalFile();
    storageMode = 'local-json';
    console.log(`[DB] Usando armazenamento local em ${dbPath}`);
  }

  async function persistToPostgres(snapshot) {
    if (!pool) return;
    await pool.query(
      `
      INSERT INTO cag_app_state (id, payload, updated_at)
      VALUES ('main', $1::jsonb, NOW())
      ON CONFLICT (id)
      DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW();
      `,
      [JSON.stringify(snapshot)]
    );
  }

  function getDb() {
    if (!cachedDb) {
      if (storageMode === 'local-json') {
        cachedDb = loadLocalFile();
      } else {
        throw new Error('Banco de dados ainda não inicializado.');
      }
    }
    return cachedDb;
  }

  function saveDb(db) {
    cachedDb = db;
    if (storageMode === 'postgres') {
      const snapshot = structuredClone(db);
      writeChain = writeChain
        .then(() => persistToPostgres(snapshot))
        .catch((err) => {
          console.error('[DB] Falha ao persistir no PostgreSQL:', err.message);
        });
      return writeChain;
    }
    saveLocalFile(db);
    return Promise.resolve();
  }

  async function flush() {
    await writeChain;
  }

  function getStorageMode() {
    return storageMode;
  }

  return {
    init,
    getDb,
    saveDb,
    flush,
    getStorageMode,
  };
}
