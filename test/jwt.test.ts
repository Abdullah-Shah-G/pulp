import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  DEMO_JWT_SECRET,
  createSampleJwt,
  decodeBase64Url,
  decodeJwt,
  encodeBase64Url,
  formatDuration,
  summariseJwt,
  verifyJwtHmac,
} from "../src/lib/jwt";

function b64url(value: string): string {
  return encodeBase64Url(new TextEncoder().encode(value));
}

function signHs256(header: object, payload: object, secret: string): string {
  const input = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const signature = createHmac("sha256", secret).update(input).digest("base64url");
  return `${input}.${signature}`;
}

describe("decodeJwt", () => {
  it("decodes header and payload and strips an optional Bearer prefix", () => {
    const token = signHs256({ alg: "HS256", typ: "JWT" }, { sub: "42", name: "Ada" }, "secret");
    const decoded = decodeJwt(`Bearer ${token}`);
    expect(decoded.header).toEqual({ alg: "HS256", typ: "JWT" });
    expect(decoded.payload).toEqual({ sub: "42", name: "Ada" });
    expect(decoded.signatureBytes.length).toBe(32);
  });

  it("rejects malformed tokens with plain messages", () => {
    expect(() => decodeJwt("   ")).toThrow(/Paste a JWT/);
    expect(() => decodeJwt("abc.def")).toThrow(/three dot-separated parts/);
    expect(() => decodeJwt(".payload.sig")).toThrow(/header or payload is empty/);
    expect(() => decodeJwt(`${b64url("not json")}.${b64url("{}")}.sig`)).toThrow(/header isn't valid JSON/);
    expect(() => decodeJwt(`${b64url("[]")}.${b64url("{}")}.sig`)).toThrow(/must be a JSON object/);
    expect(() => decodeJwt(`${b64url("{}")}.${b64url("not json")}.sig`)).toThrow(/payload isn't valid JSON/);
    expect(() => decodeJwt(`${b64url("{}")}.${b64url("{}")}.not*base64`)).toThrow(/signature isn't valid Base64URL/);
  });

  it("round-trips Base64URL bytes", () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255]);
    expect([...decodeBase64Url(encodeBase64Url(bytes))]).toEqual([...bytes]);
    expect(encodeBase64Url(bytes)).not.toMatch(/[+/=]/);
    expect(() => decodeBase64Url("a+b")).toThrow(/Base64URL/);
  });
});

describe("claim summaries", () => {
  const now = Date.UTC(2026, 0, 1, 12, 0, 0);

  it("formats time claims and reports a valid token", () => {
    const summary = summariseJwt(
      { iss: "allforone", sub: "user-1", iat: now / 1000 - 60, exp: now / 1000 + 3600, role: "admin" },
      now,
    );
    expect(summary.time.state).toBe("valid");
    expect(summary.time.label).toBe("Not expired — valid for 1 hour.");
    expect(summary.claims.find((row) => row.key === "exp")?.value).toBe("2026-01-01T13:00:00.000Z");
    expect(summary.claims.find((row) => row.key === "role")?.value).toBe("admin");
  });

  it("reports expired, not-yet-valid, missing and malformed time claims", () => {
    expect(summariseJwt({ exp: now / 1000 - 120 }, now).time).toMatchObject({
      state: "expired",
      label: "Expired 2 minutes ago.",
    });
    expect(summariseJwt({ nbf: now / 1000 + 3600, exp: now / 1000 + 7200 }, now).time).toMatchObject({
      state: "not-yet-valid",
      label: "Not valid yet — starts in 1 hour.",
    });
    expect(summariseJwt({ sub: "1" }, now).time.state).toBe("no-expiry");
    expect(summariseJwt({ exp: "soon" }, now).time.state).toBe("invalid");
    expect(summariseJwt({ nbf: null }, now).time.state).toBe("invalid");
  });

  it("formats durations across units", () => {
    expect(formatDuration(500)).toBe("less than a second");
    expect(formatDuration(1000)).toBe("1 second");
    expect(formatDuration(120_000)).toBe("2 minutes");
    expect(formatDuration(3 * 3_600_000)).toBe("3 hours");
    expect(formatDuration(5 * 86_400_000)).toBe("5 days");
    expect(formatDuration(75 * 86_400_000)).toBe("2 months");
    expect(formatDuration(900 * 86_400_000)).toBe("2 years");
  });
});

describe("verifyJwtHmac", () => {
  const secret = "allforone-demo-secret";
  const payload = { sub: "42", exp: Math.floor(Date.UTC(2030, 0, 1) / 1000) };

  it("accepts a matching HS256 token and rejects the wrong secret", async () => {
    const token = signHs256({ alg: "HS256", typ: "JWT" }, payload, secret);
    const decoded = decodeJwt(token);
    await expect(verifyJwtHmac(decoded, secret)).resolves.toMatchObject({
      ok: true,
      algorithm: "HS256",
      message: "Valid HS256 signature for this secret.",
    });
    await expect(verifyJwtHmac(decoded, "wrong")).resolves.toMatchObject({
      ok: false,
      message: "Signature doesn't match this secret (HS256).",
    });
  });

  it("verifies HS384 and HS512 tokens", async () => {
    for (const [alg, digest] of [
      ["HS384", "sha384"],
      ["HS512", "sha512"],
    ] as const) {
      const input = `${b64url(JSON.stringify({ alg }))}.${b64url(JSON.stringify(payload))}`;
      const signature = createHmac(digest, secret).update(input).digest("base64url");
      const result = await verifyJwtHmac(decodeJwt(`${input}.${signature}`), secret);
      expect(result.ok).toBe(true);
      expect(result.algorithm).toBe(alg);
    }
  });

  it("explains unsupported algorithms and missing secrets", async () => {
    const rs = `${b64url(JSON.stringify({ alg: "RS256" }))}.${b64url(JSON.stringify(payload))}.abc`;
    await expect(verifyJwtHmac(decodeJwt(rs), secret)).resolves.toMatchObject({
      ok: false,
      message: expect.stringContaining("Only HS256, HS384 and HS512"),
    });
    const hs = signHs256({ alg: "HS256" }, payload, secret);
    await expect(verifyJwtHmac(decodeJwt(hs), "")).resolves.toMatchObject({
      ok: false,
      message: "Enter the shared secret first.",
    });
  });
});

describe("createSampleJwt", () => {
  it("signs a demo HS256 token that decodes and verifies with the demo secret", async () => {
    const token = await createSampleJwt(1700000000000);
    const decoded = decodeJwt(token);
    expect(decoded.header).toEqual({ alg: "HS256", typ: "JWT" });
    expect(decoded.payload).toMatchObject({
      sub: "sample-user",
      name: "All For One",
      iat: 1700000000,
      exp: 1700003600,
    });
    await expect(verifyJwtHmac(decoded, DEMO_JWT_SECRET)).resolves.toMatchObject({ ok: true, algorithm: "HS256" });
    await expect(verifyJwtHmac(decoded, "wrong-secret")).resolves.toMatchObject({ ok: false });
  });
});
