/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Kavita Extension Contributors */

import {
  DEFAULT_OPTIONS,
  MAX_PAGE_SIZE,
  type KavitaCredentials,
  type KavitaOptions,
} from "./models";

// Secure storage keys.
const SECURE_KEYS = {
  serverUrl: "kavita.serverUrl",
  username: "kavita.username",
  apiKey: "kavita.apiKey",
} as const;

// Versions up to 1.0.3 also stored the password and a bearer token.
const RETIRED_SECURE_KEYS = ["kavita.password", "kavita.bearerToken", "kavita.authFailure"];

// Non secure storage keys (display options).
const STATE_KEYS = {
  pageSize: "kavita.pageSize",
  showOnDeck: "kavita.showOnDeck",
  showRecentlyUpdated: "kavita.showRecentlyUpdated",
  showNewlyAdded: "kavita.showNewlyAdded",
  excludeUnsupportedLibrary: "kavita.excludeUnsupportedLibrary",
  enableRecursiveSearch: "kavita.enableRecursiveSearch",
} as const;

// Turns what a user typed or pasted into a base URL without a trailing slash.
export function normalizeServerUrl(raw: string): string {
  const url = (raw.trim().split(/[?#]/)[0] ?? "").replace(/\/+$/, "");
  const [, origin = "", path = url] = /^([a-z]+:\/\/[^/]*)(.*)$/i.exec(url) ?? [];
  // Drop the API root or a web page path copied from the browser.
  return origin + path.replace(/\/(api|login|home|all-series|settings|library\/\d+.*)$/i, "");
}

export function hasHttpScheme(url: string): boolean {
  return /^https?:\/\/[^/]+/i.test(url);
}

// Returns the API root, e.g. "https://host/api".
export function apiUrl(serverUrl: string): string {
  return `${normalizeServerUrl(serverUrl)}/api`;
}

export function getCredentials(): KavitaCredentials {
  return {
    serverUrl: (Application.getSecureState(SECURE_KEYS.serverUrl) as string | undefined) ?? "",
    username: (Application.getSecureState(SECURE_KEYS.username) as string | undefined) ?? "",
    apiKey: (Application.getSecureState(SECURE_KEYS.apiKey) as string | undefined) ?? "",
  };
}

export function setCredentials(credentials: KavitaCredentials): void {
  Application.setSecureState(normalizeServerUrl(credentials.serverUrl), SECURE_KEYS.serverUrl);
  Application.setSecureState(credentials.username, SECURE_KEYS.username);
  Application.setSecureState(credentials.apiKey, SECURE_KEYS.apiKey);
}

// Forgets the sign in. The server URL is kept to make signing in again easier.
export function clearCredentials(): void {
  Application.setSecureState("", SECURE_KEYS.username);
  Application.setSecureState("", SECURE_KEYS.apiKey);
}

export function purgeRetiredSecrets(): void {
  for (const key of RETIRED_SECURE_KEYS) {
    if (Application.getSecureState(key)) {
      Application.setSecureState("", key);
    }
  }
}

export function getOptions(): KavitaOptions {
  const read = <K extends keyof KavitaOptions>(key: K): KavitaOptions[K] =>
    (Application.getState(STATE_KEYS[key]) as KavitaOptions[K] | undefined) ?? DEFAULT_OPTIONS[key];

  return {
    pageSize: Math.min(read("pageSize"), MAX_PAGE_SIZE),
    showOnDeck: read("showOnDeck"),
    showRecentlyUpdated: read("showRecentlyUpdated"),
    showNewlyAdded: read("showNewlyAdded"),
    excludeUnsupportedLibrary: read("excludeUnsupportedLibrary"),
    enableRecursiveSearch: read("enableRecursiveSearch"),
  };
}

export function setOption<K extends keyof KavitaOptions>(key: K, value: KavitaOptions[K]): void {
  Application.setState(value, STATE_KEYS[key]);
}

// True while signed in.
export function isConfigured(): boolean {
  const { serverUrl, apiKey } = getCredentials();
  return serverUrl !== "" && apiKey !== "";
}
