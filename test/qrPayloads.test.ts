import { describe, expect, it } from "vitest";
import {
  buildQrPayload,
  buildWifiPayload,
  escapeWifiField,
  normaliseLink,
  payloadByteLength,
} from "../src/lib/qrPayloads";

describe("Wi-Fi payloads", () => {
  it("builds the standard ZXing Wi-Fi string", () => {
    expect(
      buildWifiPayload({ ssid: "Cafe Guest", password: "secret", security: "WPA", hidden: false }),
    ).toBe("WIFI:T:WPA;S:Cafe Guest;P:secret;;");
  });

  it("omits the password for open networks", () => {
    expect(buildWifiPayload({ ssid: "Library", password: "ignored", security: "nopass", hidden: false })).toBe(
      "WIFI:T:nopass;S:Library;;",
    );
  });

  it("marks hidden networks", () => {
    expect(buildWifiPayload({ ssid: "Hidden", password: "pw", security: "WEP", hidden: true })).toBe(
      "WIFI:T:WEP;S:Hidden;P:pw;H:true;;",
    );
  });

  it("escapes special characters in SSID and password", () => {
    expect(escapeWifiField("My;Net,2:home\\x \"q\"")).toBe('My\\;Net\\,2\\:home\\\\x \\"q\\"');
    expect(
      buildWifiPayload({ ssid: "My;Net", password: "pa:ss\\word", security: "WPA", hidden: false }),
    ).toBe("WIFI:T:WPA;S:My\\;Net;P:pa\\:ss\\\\word;;");
  });
});

describe("links and payloads", () => {
  it("adds https:// to bare domains", () => {
    expect(normaliseLink("example.com/page")).toBe("https://example.com/page");
    expect(normaliseLink("  example.com  ")).toBe("https://example.com");
    expect(normaliseLink("/local/path")).toBe("https://local/path");
  });

  it("leaves explicit schemes alone", () => {
    expect(normaliseLink("http://example.com")).toBe("http://example.com");
    expect(normaliseLink("https://example.com")).toBe("https://example.com");
    expect(normaliseLink("mailto:hi@example.com")).toBe("mailto:hi@example.com");
    expect(normaliseLink("tel:+15551234")).toBe("tel:+15551234");
    expect(normaliseLink("")).toBe("");
  });

  it("builds payloads for each kind", () => {
    const wifi = { ssid: "Home", password: "pw", security: "WPA" as const, hidden: false };
    expect(buildQrPayload({ kind: "text", text: "hello", link: "", wifi })).toBe("hello");
    expect(buildQrPayload({ kind: "link", text: "", link: "example.com", wifi })).toBe("https://example.com");
    expect(buildQrPayload({ kind: "wifi", text: "", link: "", wifi })).toBe("WIFI:T:WPA;S:Home;P:pw;;");
    expect(buildQrPayload({ kind: "wifi", text: "", link: "", wifi: { ...wifi, ssid: "  " } })).toBe("");
  });

  it("counts UTF-8 bytes", () => {
    expect(payloadByteLength("abc")).toBe(3);
    expect(payloadByteLength("café")).toBe(5);
    expect(payloadByteLength("東京")).toBe(6);
  });
});
