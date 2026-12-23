/** Pure payload builders for the QR code generator. */

export type QrKind = "text" | "link" | "wifi";
export type WifiSecurity = "WPA" | "WEP" | "nopass";

export interface WifiConfig {
  ssid: string;
  password: string;
  security: WifiSecurity;
  hidden: boolean;
}

/** Escape the characters that separate fields in the ZXing Wi-Fi QR format. */
export function escapeWifiField(value: string): string {
  return value.replace(/([\\;,":])/g, "\\$1");
}

/**
 * "WIFI:T:WPA;S:Network;P:secret;H:true;;" — the format Android, iOS and most
 * scanner apps understand. Open networks use T:nopass and no P field.
 */
export function buildWifiPayload(config: WifiConfig): string {
  const ssid = escapeWifiField(config.ssid);
  const type = `T:${config.security};`;
  const password = config.security === "nopass" ? "" : `P:${escapeWifiField(config.password)};`;
  const hidden = config.hidden ? "H:true;" : "";
  return `WIFI:${type}S:${ssid};${password}${hidden};`;
}

/** Add https:// to a bare domain; leave other schemes (mailto:, tel:, etc.) alone. */
export function normaliseLink(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return "";
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return trimmed;
  return `https://${trimmed.replace(/^\/+/, "")}`;
}

export interface QrPayloadInput {
  kind: QrKind;
  text: string;
  link: string;
  wifi: WifiConfig;
}

/** Build the final string encoded in the QR code, or "" when the form is incomplete. */
export function buildQrPayload(input: QrPayloadInput): string {
  if (input.kind === "wifi") {
    if (input.wifi.ssid.trim().length === 0) return "";
    return buildWifiPayload({
      ssid: input.wifi.ssid,
      password: input.wifi.security === "nopass" ? "" : input.wifi.password,
      security: input.wifi.security,
      hidden: input.wifi.hidden,
    });
  }
  if (input.kind === "link") return normaliseLink(input.link);
  return input.text;
}

/** Rough capacity check so we can warn before the encoder rejects very long text. */
export function payloadByteLength(payload: string): number {
  return new TextEncoder().encode(payload).length;
}
