/**
 * Runs once when the server starts. Refuses to boot a production server with an
 * unsafe configuration, warns when a development server has no password, and opens the database.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { checkConfigOnStart, warmUpDatabase } = await import("./instrumentation-node");
    checkConfigOnStart();
    warmUpDatabase();
  }
}
