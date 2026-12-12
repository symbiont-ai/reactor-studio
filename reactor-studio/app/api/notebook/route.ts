import { env } from "cloudflare:workers";
import { handleNotebook } from "../../../server/notebook.mjs";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handleNotebook(request, env);
}

export function PUT(request: Request) {
  return handleNotebook(request, env);
}
