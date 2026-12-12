import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClassroom } from "./water-classroom.mjs";
import { guideTurnWithProvider } from "./water-guide.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const activeServices = new Map();

export function createWaterService(options = {}) {
  const filename = options.filename ?? process.env.WATER_LAB_DB ?? resolve(root, ".sites-runtime", "water-lab.sqlite");
  if (filename !== ":memory:") mkdirSync(dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  try {
    db.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000");
    const database = {
      schema: sql => db.exec(sql),
      get: (sql, ...args) => db.prepare(sql).get(...args),
      all: (sql, ...args) => db.prepare(sql).all(...args),
      exec: (sql, ...args) => db.prepare(sql).run(...args),
      transaction(work) {
        db.exec("BEGIN IMMEDIATE");
        try {
          const result = work();
          db.exec("COMMIT");
          return result;
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
      }
    };
    const service = createClassroom({
      database,
      catalog: options.catalog,
      classId: options.classId ?? process.env.WATER_LAB_CLASS_ID ?? "water-lab",
      classCode: options.classCode ?? process.env.WATER_LAB_CLASS_CODE ?? "LAB",
      instructorCode: options.instructorCode ?? process.env.WATER_LAB_INSTRUCTOR_CODE ?? randomBytes(12).toString("base64url"),
      localInstructorCLI: options.localInstructorCLI === true,
      guideTurn: guideTurnWithProvider
    });
    return {...service, close: () => db.close()};
  } catch (error) {
    db.close();
    throw error;
  }
}

export function handleWaterRequest(request, options = {}) {
  const key = options.filename ?? process.env.WATER_LAB_DB ?? "default";
  if (!activeServices.has(key)) activeServices.set(key, createWaterService(options));
  return activeServices.get(key).handle(request);
}
