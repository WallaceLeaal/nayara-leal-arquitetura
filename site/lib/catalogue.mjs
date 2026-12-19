// Stable public category keys; legacy entries are left in Outros until edited.
export const projectCategories = Object.freeze(["residencial","comercial","interiores","outros"]);

export function categoryFor(kind, value) {
  if (kind !== "projeto") return "outros";
  if (value === undefined) return null; // older clients must not erase a category
  if (!projectCategories.includes(value)) throw new Error("Categoria inválida.");
  return value;
}

// D1 may already have the entries table created by an earlier deployment.
export async function ensureProjectCategory(db) {
  const hasColumn = async () => (await db.prepare("PRAGMA table_info(entries)").all()).results.some(column => column.name === "category");
  if (await hasColumn()) return;
  try {
    await db.prepare("ALTER TABLE entries ADD COLUMN category TEXT NOT NULL DEFAULT 'outros'").run();
  } catch (error) {
    // Another worker may have migrated the same database concurrently.
    if (!await hasColumn()) throw error;
  }
}
