// A stand-in Kavita server for offline tests: swaps out Application.scheduleRequest,
// records what the extension sends and answers from a table of routes.
import type { Request, Response } from "@paperback/types";

export const BASE_URL = "http://kavita.test";
export const API_KEY = "0123456789abcdef0123456789abcdef";

export type Call = {
  method: string;
  path: string;
  query: string;
  headers: Record<string, string>;
  body: unknown;
};

// A route answers with a JSON value, or with { status, raw } for anything else.
type Raw = { status: number; raw: string };
export type Routes = Record<string, unknown>;

export const raw = (status: number, text = ""): Raw => ({ status, raw: text });

const isRaw = (value: unknown): value is Raw =>
  typeof value === "object" && value !== null && "raw" in value && "status" in value;

type Scheduler = (request: Request) => Promise<[Response, ArrayBuffer]>;
const application = Application as unknown as { scheduleRequest: Scheduler };

export function signIn(): void {
  Application.setSecureState(BASE_URL, "kavita.serverUrl");
  Application.setSecureState("tester", "kavita.username");
  Application.setSecureState(API_KEY, "kavita.apiKey");
}

export async function withFakeKavita(
  routes: Routes,
  run: (calls: Call[]) => Promise<void>,
): Promise<void> {
  const original = application.scheduleRequest;
  const calls: Call[] = [];

  application.scheduleRequest = async (request) => {
    const [path = "", query = ""] = request.url.replace(`${BASE_URL}/api`, "").split("?");
    const call: Call = {
      method: request.method,
      path,
      query,
      headers: { ...request.headers },
      body: typeof request.body === "string" ? JSON.parse(request.body) : undefined,
    };
    calls.push(call);

    let reply = routes[`${request.method} ${path}`];
    if (typeof reply === "function") reply = (reply as (call: Call) => unknown)(call);
    if (reply === undefined) reply = raw(404);

    const status = isRaw(reply) ? reply.status : 200;
    const text = isRaw(reply) ? reply.raw : JSON.stringify(reply);
    const response: Response = { url: request.url, headers: {}, status, cookies: [] };
    return [response, new TextEncoder().encode(text).buffer as ArrayBuffer];
  };

  signIn();
  try {
    await run(calls);
  } finally {
    application.scheduleRequest = original;
  }
}
