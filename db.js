const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new Database(path.join(DATA_DIR, 'stock.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS articles (
    id TEXT PRIMARY KEY,
    nom TEXT NOT NULL UNIQUE,
    prix_unitaire INTEGER NOT NULL,
    quantite INTEGER NOT NULL,
    seuil INTEGER NOT NULL DEFAULT 5,
    date_ajout TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sorties (
    id TEXT PRIMARY KEY,
    numero TEXT NOT NULL UNIQUE,
    date TEXT NOT NULL,
    total INTEGER NOT NULL,
    auteur TEXT
  );

  CREATE TABLE IF NOT EXISTS sortie_lignes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sortie_id TEXT NOT NULL REFERENCES sorties(id) ON DELETE CASCADE,
    article_id TEXT,
    nom TEXT NOT NULL,
    prix_unitaire INTEGER NOT NULL,
    quantite INTEGER NOT NULL,
    prix_global INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS counters (
    name TEXT PRIMARY KEY,
    value INTEGER NOT NULL
  );
`);

const seedCounter = db.prepare(`INSERT OR IGNORE INTO counters (name, value) VALUES ('ticket', 0)`);
seedCounter.run();

module.exports = db;
