import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, test } from "vitest";
import { signInAsGuest } from "./dev-check-login.ts";

const KEY = "sb_publishable_test";
let answer: [status: number, body: string];
const requests: unknown[] = [];
const supabase = createServer(async (request, response) => {
  let body = "";
  for await (const part of request) body += part;
  requests.push([request.method, request.url, request.headers.apikey, JSON.parse(body)]);
  response.writeHead(answer[0]).end(answer[1]);
});
let url: string;
beforeAll(async () => {
  await new Promise<void>((resolve) => supabase.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(supabase.address() as AddressInfo).port}`;
});
afterAll(() => supabase.close());

test("a guest is signed in like the app does it", async () => {
  answer = [200, JSON.stringify({ access_token: "a.b.c", user: {} })];
  expect(await signInAsGuest(url, KEY)).toBe("a.b.c");
  expect(requests).toEqual([["POST", "/auth/v1/signup", KEY, { data: {} }]]);
});

test("a refusal says what to do", async () => {
  answer = [422, JSON.stringify({ error_code: "anonymous_provider_disabled" })];
  await expect(signInAsGuest(url, KEY)).rejects.toThrow("422, anonymous_provider_disabled");
  answer = [429, "slow down"];
  await expect(signInAsGuest(url, KEY)).rejects.toThrow("Try again in an hour");
  answer = [200, "not json"];
  await expect(signInAsGuest(url, KEY)).rejects.toThrow("HTTP 200");
  await expect(signInAsGuest("http://127.0.0.1:1", KEY)).rejects.toThrow("SUPABASE_URL");
});

test("the secret key is never sent from here", async () => {
  const before = requests.length;
  await expect(signInAsGuest(url, "sb_secret_test")).rejects.toThrow("must be the public key");
  expect(requests).toHaveLength(before);
});
