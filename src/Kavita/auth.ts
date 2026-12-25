/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Copyright © 2026 Kavita Extension Contributors */

import type { KavitaUserDto } from "./models";
import { apiRequest, KavitaError } from "./requests";
import {
  apiUrl,
  hasHttpScheme,
  normalizeServerUrl,
  purgeRetiredSecrets,
  setCredentials,
} from "./settings";

// The first release that accepts an auth key in the x-api-key header.
const MINIMUM_VERSION = [0, 8, 9];

function isSupportedVersion(version: string): boolean {
  const parts = version.split(".").map((part) => parseInt(part, 10) || 0);
  for (const [i, minimum] of MINIMUM_VERSION.entries()) {
    const part = parts[i] ?? 0;
    if (part !== minimum) return part > minimum;
  }
  return true;
}

// Signs in once with a username and password to fetch the account's auth key.
// Only the server URL, username and key are stored.
export async function login(
  serverUrl: string,
  username: string,
  password: string,
): Promise<KavitaUserDto> {
  const base = normalizeServerUrl(serverUrl);
  if (!hasHttpScheme(base)) {
    throw new KavitaError("Start the server URL with http:// or https://.");
  }

  let user: KavitaUserDto;
  try {
    user = await apiRequest<KavitaUserDto>(
      {
        url: `${apiUrl(base)}/Account/login`,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      },
      "",
    );
  } catch (error) {
    if (error instanceof KavitaError && (error.status === 401 || error.status === 400)) {
      throw new KavitaError("Invalid username or password.", error.status);
    }
    throw error;
  }

  if (user.kavitaVersion && !isSupportedVersion(user.kavitaVersion)) {
    throw new KavitaError(
      `This server runs Kavita ${user.kavitaVersion}. The extension needs 0.8.9 or newer.`,
    );
  }
  const apiKey = user.apiKey || user.authKeys?.find((k) => k.name === "opds")?.key;
  if (!apiKey) {
    throw new KavitaError("Login succeeded but no API key was returned by the server.");
  }

  setCredentials({ serverUrl: base, username: user.username ?? username, apiKey });
  purgeRetiredSecrets();
  return user;
}
