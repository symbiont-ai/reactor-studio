import { DurableObject } from "cloudflare:workers";
import { createClassroom } from "../server/water-classroom.mjs";

// A classroom lives in one named object. Reads, revision checks and writes in
// a transaction all execute synchronously against the same durable database.
export class Classroom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const {sql} = ctx.storage;
    const database = {
      schema: statements => sql.exec(statements),
      get: (statement, ...args) => sql.exec(statement, ...args).toArray()[0],
      all: (statement, ...args) => sql.exec(statement, ...args).toArray(),
      exec: (statement, ...args) => sql.exec(statement, ...args),
      transaction: work => ctx.storage.transactionSync(work)
    };
    this.classroom = createClassroom({
      database,
      classId: env.WATER_LAB_CLASS_ID || "water-lab",
      classCode: env.WATER_LAB_CLASS_CODE || "LAB",
      instructorCode: env.WATER_LAB_INSTRUCTOR_CODE || null
    });
  }

  fetch(request) {
    return this.classroom.handle(request);
  }
}
