/**
 * 001-merchant-transaction-enrichment
 * Adds a merchant registry and preserves statement descriptions on ledger entries.
 */
import { addColumnIfMissing, migrate } from "../../lib/migrate";

migrate({
  id: "001-merchant-transaction-enrichment",
  description: "Add merchant identifiers and preserve merchant names plus original transaction descriptions",
  up: (database) => {
    addColumnIfMissing(database, "txns", "merchant_id INTEGER");
    addColumnIfMissing(database, "txns", "merchant TEXT NOT NULL DEFAULT ''");
    addColumnIfMissing(database, "txns", "description TEXT NOT NULL DEFAULT ''");
    addColumnIfMissing(database, "import_rows", "merchant_id INTEGER");

    database.exec(`
      UPDATE txns
      SET merchant = CASE WHEN TRIM(merchant) = '' THEN label ELSE merchant END,
          description = CASE WHEN TRIM(description) = '' THEN label ELSE description END
      WHERE TRIM(merchant) = '' OR TRIM(description) = '';
    `);

    database.exec(`
      INSERT OR IGNORE INTO merchants (name, normalized_name, default_kind, default_category, created_at)
      SELECT MIN(TRIM(label)), LOWER(TRIM(label)), MAX(kind), MAX(category), datetime('now')
      FROM txns
      WHERE TRIM(label) <> ''
      GROUP BY LOWER(TRIM(label));
    `);

    database.exec(`
      INSERT OR IGNORE INTO merchants (name, normalized_name, default_kind, default_category, created_at)
      SELECT MIN(TRIM(merchant)), LOWER(TRIM(merchant)), MAX(kind), MAX(category), datetime('now')
      FROM import_rows
      WHERE TRIM(merchant) <> '' AND LOWER(TRIM(merchant)) <> 'unknown'
      GROUP BY LOWER(TRIM(merchant));
    `);

    database.exec(`
      UPDATE txns
      SET merchant_id = (
        SELECT m.id FROM merchants m
        WHERE m.normalized_name = LOWER(TRIM(txns.merchant))
        LIMIT 1
      )
      WHERE merchant_id IS NULL AND TRIM(merchant) <> '';
    `);

    database.exec(`
      UPDATE import_rows
      SET merchant_id = (
        SELECT m.id FROM merchants m
        WHERE m.normalized_name = LOWER(TRIM(import_rows.merchant))
        LIMIT 1
      )
      WHERE merchant_id IS NULL AND TRIM(merchant) <> '' AND LOWER(TRIM(merchant)) <> 'unknown';
    `);
  },
});
