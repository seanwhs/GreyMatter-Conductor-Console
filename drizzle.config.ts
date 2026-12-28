import { defineConfig } from "drizzle-kit";
import path from "node:path";

export default defineConfig({
  schema: path.resolve(__dirname, "./src/db/schema.ts"),
  out: path.resolve(__dirname, "./db/migrations"),
  dialect: "postgresql",
  strict: false,
  verbose: true,
});
