/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Kavita Extension Contributors */

import type { Request } from "@paperback/types";

import { apiUrl, getCredentials } from "./settings";

// An error whose message is meant for the user. `status` is unset when the
// server could not be reached at all.
export class KavitaError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "KavitaError";
  }
}

// True when nothing can be fetched: no connection, or the sign in was rejected.
export function isUnavailable(error: unknown): boolean {
  return error instanceof KavitaError && (error.status === undefined || error.status === 401);
}

// Builds an absolute API URL from a path like "/Series/123".
export function apiPath(path: string): string {
  const { serverUrl } = getCredentials();
  return `${apiUrl(serverUrl)}${path.startsWith("/") ? path : `/${path}`}`;
}

// Builds an authenticated image URL (cover / reader page). Kavita's page
// endpoint requires the key as a query parameter.
export function imageUrl(path: string): string {
  const { serverUrl, apiKey } = getCredentials();
  const separator = path.includes("?") ? "&" : "?";
  return `${apiUrl(serverUrl)}${path}${separator}apiKey=${encodeURIComponent(apiKey)}`;
}

// Sends a request and decodes the JSON reply. The auth key goes in a header so
// it stays out of logged URLs; pass an empty key for the anonymous login call.
export async function apiRequest<T>(request: Request, apiKey: string): Promise<T> {
  if (apiKey) {
    request.headers = { ...request.headers, "x-api-key": apiKey };
  }

  let response;
  let data;
  try {
    [response, data] = await Application.scheduleRequest(request);
  } catch {
    throw new KavitaError(
      "Could not reach the Kavita server. Check the server URL and your connection.",
    );
  }

  const { status } = response;
  if (status >= 300 && status < 400) {
    throw new KavitaError(
      `The server redirected the request (HTTP ${status}). Check the server URL for an http/https or port mismatch.`,
      status,
    );
  }
  if (status === 401) {
    throw new KavitaError(
      "Kavita rejected the sign in. Open the extension settings and sign in again.",
      status,
    );
  }
  if (status >= 400) {
    throw new KavitaError(
      `Kavita request failed (HTTP ${status}): ${request.url.split("?")[0]}`,
      status,
    );
  }

  const text = Application.arrayBufferToUTF8String(data);
  if (!text) {
    return [] as T;
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new KavitaError(
      "Kavita's reply was not JSON. A proxy or sign in page may be answering instead.",
      status,
    );
  }
}

export async function apiGet<T>(path: string): Promise<T> {
  return apiRequest<T>({ url: apiPath(path), method: "GET" }, getCredentials().apiKey);
}

export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  return apiRequest<T>(
    {
      url: apiPath(path),
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    getCredentials().apiKey,
  );
}
