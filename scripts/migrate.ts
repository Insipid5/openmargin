// Runs database migrations against DATABASE_URL (or the embedded PGlite database in ./data).
import { getDb } from "../src/db";

await getDb();
console.log("Migrations applied.");
process.exit(0);
