/**
 * Network & registry lookup helpers: IPv4 CIDR subnet calculator, Unix file
 * permission (chmod) calculator, and a searchable HTTP status-code reference.
 * Pure JS, no DOM, no network.
 */

/* ------------------------------------------------------------------ */
/* IPv4 subnet calculator                                              */
/* ------------------------------------------------------------------ */

export interface SubnetResult {
  input: string;
  ip: string;
  cidr: number;
  network: string;
  broadcast: string;
  netmask: string;
  wildcard: string;
  firstHost: string;
  lastHost: string;
  totalAddresses: number;
  usableHosts: number;
  ipClass: "A" | "B" | "C" | "D" | "E";
  scope: "private" | "loopback" | "link-local" | "multicast" | "reserved" | "public";
  binaryIp: string;
  binaryMask: string;
  networkBinary: string;
  error: string | null;
}

/** Parse a dotted-quad IPv4 address into 4 bytes. */
export function parseIpv4(text: string): { bytes: [number, number, number, number] | null; error: string | null } {
  const parts = text.trim().split(".");
  if (parts.length !== 4) return { bytes: null, error: "An IPv4 address needs four numbers separated by dots, e.g. 192.168.1.10." };
  const numbers: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return { bytes: null, error: `"${part}" isn't an IPv4 number (0–255).` };
    const value = Number(part);
    if (value < 0 || value > 255) return { bytes: null, error: `"${part}" is outside the IPv4 range 0–255.` };
    if (part.length > 1 && part.startsWith("0")) return { bytes: null, error: `"${part}" has a leading zero — write it without the zero (e.g. ${value}).` };
    numbers.push(value);
  }
  return { bytes: [numbers[0]!, numbers[1]!, numbers[2]!, numbers[3]!], error: null };
}

export function formatIpv4(value: number): string {
  const unsigned = value >>> 0;
  return `${(unsigned >>> 24) & 255}.${(unsigned >>> 16) & 255}.${(unsigned >>> 8) & 255}.${unsigned & 255}`;
}

function ipToNumber(bytes: [number, number, number, number]): number {
  return (((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0);
}

function binaryOctets(value: number): string {
  const unsigned = value >>> 0;
  return [24, 16, 8, 0].map((shift) => ((unsigned >>> shift) & 255).toString(2).padStart(8, "0")).join(".");
}

function ipScope(bytes: [number, number, number, number], firstOctet: number): SubnetResult["scope"] {
  if (firstOctet === 10) return "private";
  if (firstOctet === 172 && bytes[1] >= 16 && bytes[1] <= 31) return "private";
  if (firstOctet === 192 && bytes[1] === 168) return "private";
  if (firstOctet === 127) return "loopback";
  if (firstOctet === 169 && bytes[1] === 254) return "link-local";
  if (firstOctet >= 224 && firstOctet <= 239) return "multicast";
  if (firstOctet >= 240) return "reserved";
  return "public";
}

function ipClass(firstOctet: number): SubnetResult["ipClass"] {
  if (firstOctet < 128) return "A";
  if (firstOctet < 192) return "B";
  if (firstOctet < 224) return "C";
  if (firstOctet < 240) return "D";
  return "E";
}

/** Parse "ip/prefix" (prefix optional, default 24) and compute every subnet figure. */
export function subnetCalc(input: string, defaultPrefix = 24): SubnetResult {
  const text = input.trim();
  const blank = (error: string): SubnetResult => ({
    input: text, ip: "", cidr: 0, network: "", broadcast: "", netmask: "", wildcard: "", firstHost: "", lastHost: "",
    totalAddresses: 0, usableHosts: 0, ipClass: "A", scope: "public", binaryIp: "", binaryMask: "", networkBinary: "", error,
  });
  if (text.length === 0) return blank("Type an IPv4 address or CIDR block, e.g. 192.168.1.10/24.");
  const [addressPart, prefixPart, extra] = text.split("/");
  if (extra !== undefined) return blank("Use a single / between the address and the prefix length, e.g. 10.0.0.1/8.");
  const address = parseIpv4(addressPart ?? "");
  if (address.error || !address.bytes) return blank(address.error ?? "Couldn't read that IPv4 address.");
  let cidr = defaultPrefix;
  if (prefixPart !== undefined) {
    if (/^\d{1,2}$/.test(prefixPart) === false) {
      // Dotted netmask form (255.255.255.0) is a convenient extra.
      if (prefixPart.includes(".")) {
        const mask = parseIpv4(prefixPart);
        if (mask.error || !mask.bytes) return blank("The prefix after / must be 0–32 or a dotted netmask like 255.255.255.0.");
        const maskNumber = ipToNumber(mask.bytes);
        let ones = 0;
        for (let bit = 31; bit >= 0; bit -= 1) {
          if ((maskNumber >>> bit) & 1) ones += 1;
          else break;
        }
        const expected = ones === 0 ? 0 : (0xffffffff << (32 - ones)) >>> 0;
        if (expected !== maskNumber) return blank("That dotted netmask isn't contiguous (ones must come before zeros).");
        cidr = ones;
      } else {
        return blank("The prefix after / must be a number from 0 to 32 (or a dotted netmask).");
      }
    } else {
      cidr = Number(prefixPart);
      if (cidr < 0 || cidr > 32) return blank("The prefix length must be between 0 and 32.");
    }
  }
  const ipNumber = ipToNumber(address.bytes);
  const maskNumber = cidr === 0 ? 0 : (0xffffffff << (32 - cidr)) >>> 0;
  const wildcardNumber = (~maskNumber) >>> 0;
  const networkNumber = (ipNumber & maskNumber) >>> 0;
  const broadcastNumber = (networkNumber | wildcardNumber) >>> 0;
  const totalAddresses = 2 ** (32 - cidr);
  let usableHosts: number;
  if (cidr === 32) usableHosts = 1;
  else if (cidr === 31) usableHosts = 2;
  else usableHosts = Math.max(0, totalAddresses - 2);
  const firstHost = totalAddresses <= 2 ? formatIpv4(networkNumber) : formatIpv4((networkNumber + 1) >>> 0);
  const lastHost = totalAddresses <= 2 ? formatIpv4(broadcastNumber) : formatIpv4((broadcastNumber - 1) >>> 0);
  return {
    input: text,
    ip: address.bytes.join("."),
    cidr,
    network: formatIpv4(networkNumber),
    broadcast: formatIpv4(broadcastNumber),
    netmask: formatIpv4(maskNumber),
    wildcard: formatIpv4(wildcardNumber),
    firstHost,
    lastHost,
    totalAddresses,
    usableHosts,
    ipClass: ipClass(address.bytes[0]),
    scope: ipScope(address.bytes, address.bytes[0]),
    binaryIp: binaryOctets(ipNumber),
    binaryMask: binaryOctets(maskNumber),
    networkBinary: binaryOctets(networkNumber),
    error: null,
  };
}

/** Check whether an IPv4 address falls inside a CIDR block. */
export function ipInSubnet(ipText: string, cidrText: string): { inside: boolean; error: string | null } {
  const parsedIp = parseIpv4(ipText);
  if (parsedIp.error || !parsedIp.bytes) return { inside: false, error: parsedIp.error };
  const subnet = subnetCalc(cidrText.includes("/") ? cidrText : `${cidrText}/32`);
  if (subnet.error) return { inside: false, error: subnet.error };
  const ipNumber = ipToNumber(parsedIp.bytes);
  const maskNumber = subnet.cidr === 0 ? 0 : (0xffffffff << (32 - subnet.cidr)) >>> 0;
  const network = ipToNumber(parseIpv4(subnet.network).bytes!);
  return { inside: (ipNumber & maskNumber) >>> 0 === network, error: null };
}

/* ------------------------------------------------------------------ */
/* chmod calculator                                                    */
/* ------------------------------------------------------------------ */

export interface ChmodPermissions {
  read: boolean;
  write: boolean;
  execute: boolean;
}

export interface ChmodState {
  special: { setuid: boolean; setgid: boolean; sticky: boolean };
  owner: ChmodPermissions;
  group: ChmodPermissions;
  others: ChmodPermissions;
}

export const EMPTY_CHMOD: ChmodState = {
  special: { setuid: false, setgid: false, sticky: false },
  owner: { read: false, write: false, execute: false },
  group: { read: false, write: false, execute: false },
  others: { read: false, write: false, execute: false },
};

function digitOf(permissions: ChmodPermissions): number {
  return (permissions.read ? 4 : 0) + (permissions.write ? 2 : 0) + (permissions.execute ? 1 : 0);
}

function symbolOf(permissions: ChmodPermissions): string {
  return `${permissions.read ? "r" : "-"}${permissions.write ? "w" : "-"}${permissions.execute ? "x" : "-"}`;
}

export interface ChmodResult {
  octal: string;
  symbolic: string;
  command: string;
  explanations: Array<{ digit: string; text: string }>;
  error: string | null;
}

/** Turn the checkbox state into an octal code, a symbolic string, a chmod command and plain-English notes. */
export function chmodFromState(state: ChmodState): ChmodResult {
  const specialBits = (state.special.setuid ? 4 : 0) + (state.special.setgid ? 2 : 0) + (state.special.sticky ? 1 : 0);
  const ownerDigit = digitOf(state.owner);
  const groupDigit = digitOf(state.group);
  const othersDigit = digitOf(state.others);
  const octal = `${specialBits > 0 ? specialBits : ""}${ownerDigit}${groupDigit}${othersDigit}`;
  // Symbolic: user/group/other rwx triplets, with s/S and t/T replacing x when special bits are set.
  const specialSymbol = (execute: boolean, lower: string, upper: string): string => (execute ? lower : upper);
  const ownerTriplet = `${symbolOf(state.owner)}`;
  const groupTriplet = `${symbolOf(state.group)}`;
  const othersTriplet = `${symbolOf(state.others)}`;
  const ownerSymbol = state.special.setuid ? `${ownerTriplet.slice(0, 2)}${specialSymbol(state.owner.execute, "s", "S")}` : ownerTriplet;
  const groupSymbol = state.special.setgid ? `${groupTriplet.slice(0, 2)}${specialSymbol(state.group.execute, "s", "S")}` : groupTriplet;
  const othersSymbol = state.special.sticky ? `${othersTriplet.slice(0, 2)}${specialSymbol(state.others.execute, "t", "T")}` : othersTriplet;
  const symbolic = `${ownerSymbol}${groupSymbol}${othersSymbol}`;
  const explanations: Array<{ digit: string; text: string }> = [
    {
      digit: `${ownerDigit}`,
      text:
        ownerDigit === 0 ? "Owner: no access" : ownerDigit === 7 ? "Owner: read, write and execute" : `Owner: ${[state.owner.read ? "read" : "", state.owner.write ? "write" : "", state.owner.execute ? "execute" : ""].filter(Boolean).join(", ")}`,
    },
    {
      digit: `${groupDigit}`,
      text:
        groupDigit === 0 ? "Group: no access" : groupDigit === 7 ? "Group: read, write and execute" : `Group: ${[state.group.read ? "read" : "", state.group.write ? "write" : "", state.group.execute ? "execute" : ""].filter(Boolean).join(", ")}`,
    },
    {
      digit: `${othersDigit}`,
      text:
        othersDigit === 0 ? "Others: no access" : othersDigit === 7 ? "Others: read, write and execute" : `Others: ${[state.others.read ? "read" : "", state.others.write ? "write" : "", state.others.execute ? "execute" : ""].filter(Boolean).join(", ")}`,
    },
  ];
  if (specialBits > 0) {
    const labels = [state.special.setuid ? "setuid (run as owner)" : "", state.special.setgid ? "setgid (run as group)" : "", state.special.sticky ? "sticky (only owners delete files)" : ""].filter(Boolean);
    explanations.unshift({ digit: `${specialBits}`, text: `Special bits: ${labels.join(", ")}` });
  }
  return {
    octal,
    symbolic,
    command: `chmod ${octal} file`,
    explanations,
    error: null,
  };
}

/** Parse an octal chmod string like "755", "0644" or "4755" into checkbox state. */
export function chmodFromOctal(raw: string): { state: ChmodState | null; error: string | null } {
  const text = raw.trim();
  if (!/^[0-7]{3,4}$/.test(text)) {
    return { state: null, error: "Enter 3 or 4 octal digits (each 0–7), e.g. 755 or 0644." };
  }
  const padded = text.padStart(4, "0");
  const special = Number(padded[0]);
  const digits = [Number(padded[1]), Number(padded[2]), Number(padded[3])];
  const toPermissions = (digit: number): ChmodPermissions => ({ read: (digit & 4) !== 0, write: (digit & 2) !== 0, execute: (digit & 1) !== 0 });
  return {
    state: {
      special: { setuid: (special & 4) !== 0, setgid: (special & 2) !== 0, sticky: (special & 1) !== 0 },
      owner: toPermissions(digits[0]!),
      group: toPermissions(digits[1]!),
      others: toPermissions(digits[2]!),
    },
    error: null,
  };
}

/** Parse a symbolic chmod string like "rwxr-xr-x" or "rw-r--r--" into checkbox state. */
export function chmodFromSymbolic(raw: string): { state: ChmodState | null; error: string | null } {
  const text = raw.trim();
  if (!/^[r-][w-][xsS-][r-][w-][xsS-][r-][w-][xtT-]$/.test(text)) {
    return { state: null, error: "Use three triplets like rwxr-xr-x (r/w/x, - for off; s/S/t/T for special bits)." };
  }
  const triple = (chunk: string, specialLower: "s" | "t", specialUpper: "S" | "T"): { permissions: ChmodPermissions; special: boolean } => {
    const read = chunk[0] === "r";
    const write = chunk[1] === "w";
    const xChar = chunk[2] ?? "-";
    return {
      permissions: { read, write, execute: xChar === "x" || xChar === specialLower },
      special: xChar === specialLower || xChar === specialUpper,
    };
  };
  const owner = triple(text.slice(0, 3), "s", "S");
  const group = triple(text.slice(3, 6), "s", "S");
  const others = triple(text.slice(6, 9), "t", "T");
  return {
    state: {
      special: { setuid: owner.special, setgid: group.special, sticky: others.special },
      owner: owner.permissions,
      group: group.permissions,
      others: others.permissions,
    },
    error: null,
  };
}

/** Common chmod presets for quick selection. */
export const CHMOD_PRESETS: Array<{ octal: string; label: string; description: string }> = [
  { octal: "644", label: "644", description: "Files: owner read/write, everyone read" },
  { octal: "664", label: "664", description: "Shared files: owner & group write" },
  { octal: "755", label: "755", description: "Scripts & folders: owner write, everyone read/execute" },
  { octal: "775", label: "775", description: "Shared folders: owner & group write, everyone execute" },
  { octal: "700", label: "700", description: "Private folder: owner only" },
  { octal: "600", label: "600", description: "Private file (SSH keys): owner read/write only" },
  { octal: "777", label: "777", description: "Everyone read/write/execute — rarely safe" },
  { octal: "4755", label: "4755", description: "setuid executable (e.g. sudo-style binaries)" },
  { octal: "1777", label: "1777", description: "Sticky shared folder (like /tmp)" },
];

/* ------------------------------------------------------------------ */
/* HTTP status lookup                                                  */
/* ------------------------------------------------------------------ */

export interface HttpStatusInfo {
  code: number;
  name: string;
  className: string;
  summary: string;
  commonCauses: string;
  category: "1xx" | "2xx" | "3xx" | "4xx" | "5xx";
}

export const HTTP_STATUSES: HttpStatusInfo[] = [
  { code: 100, name: "Continue", className: "Informational", summary: "The interim response sent when the client should continue sending the rest of the request.", commonCauses: "Client sent Expect: 100-continue with a large request body.", category: "1xx" },
  { code: 101, name: "Switching Protocols", className: "Informational", summary: "The server is switching to another protocol as requested by the client (usually WebSocket upgrade).", commonCauses: "Connection: Upgrade header with a protocol the server supports.", category: "1xx" },
  { code: 102, name: "Processing", className: "Informational", summary: "The server has received and is processing the request, but no response is available yet (WebDAV).", commonCauses: "Long-running WebDAV operations.", category: "1xx" },
  { code: 103, name: "Early Hints", className: "Informational", summary: "The server sends hint headers (often Link: preload) before the final response.", commonCauses: "Performance optimization while the server renders the page.", category: "1xx" },
  { code: 200, name: "OK", className: "Success", summary: "The request succeeded and the response body contains the result.", commonCauses: "Nominal GET, POST or PUT response.", category: "2xx" },
  { code: 201, name: "Created", className: "Success", summary: "The request succeeded and a new resource was created.", commonCauses: "POST that creates a record; the resource URL is in the Location header.", category: "2xx" },
  { code: 202, name: "Accepted", className: "Success", summary: "The request was accepted for processing, but processing hasn't finished yet.", commonCauses: "Async jobs, queues and webhooks.", category: "2xx" },
  { code: 203, name: "Non-Authoritative Information", className: "Success", summary: "The response comes from a proxy that modified the original server's response.", commonCauses: "Transforming proxies.", category: "2xx" },
  { code: 204, name: "No Content", className: "Success", summary: "The request succeeded but there is no body to return.", commonCauses: "DELETE or PUT requests; form submissions with no follow-up page.", category: "2xx" },
  { code: 205, name: "Reset Content", className: "Success", summary: "The client should reset its document view (for example clear a form).", commonCauses: "Form submissions.", category: "2xx" },
  { code: 206, name: "Partial Content", className: "Success", summary: "The server is returning part of the resource as requested by a Range header.", commonCauses: "Video streaming, resumable downloads, parallel fetches.", category: "2xx" },
  { code: 300, name: "Multiple Choices", className: "Redirection", summary: "There are multiple representations of the resource; the client or user should choose one.", commonCauses: "A resource with several formats or languages.", category: "3xx" },
  { code: 301, name: "Moved Permanently", className: "Redirection", summary: "The resource has permanently moved to a new URL (given in Location).", commonCauses: "Domain changes, renamed slugs, HTTP→HTTPS migrations.", category: "3xx" },
  { code: 302, name: "Found", className: "Redirection", summary: "The resource is temporarily at a different URL; clients should keep using the original URL.", commonCauses: "Login redirects, POST→GET redirects.", category: "3xx" },
  { code: 303, name: "See Other", className: "Redirection", summary: "The response to the request can be found at another URL using a GET request.", commonCauses: "POST-redirect-GET form submissions.", category: "3xx" },
  { code: 304, name: "Not Modified", className: "Redirection", summary: "The cached copy is still valid, so the client doesn't need to download it again.", commonCauses: "Conditional GET with If-None-Match or If-Modified-Since.", category: "3xx" },
  { code: 307, name: "Temporary Redirect", className: "Redirection", summary: "Temporary redirect that preserves the original request method and body.", commonCauses: "Maintenance redirects, load balancing.", category: "3xx" },
  { code: 308, name: "Permanent Redirect", className: "Redirection", summary: "Permanent redirect that preserves the original method and body.", commonCauses: "Permanent API endpoint migrations.", category: "3xx" },
  { code: 400, name: "Bad Request", className: "Client Error", summary: "The server can't understand the request because of malformed syntax or invalid parameters.", commonCauses: "Invalid JSON, missing required fields, malformed headers, bad cookies.", category: "4xx" },
  { code: 401, name: "Unauthorized", className: "Client Error", summary: "Authentication is required and missing or invalid — the client needs to prove who it is.", commonCauses: "Missing or expired token, wrong credentials, wrong WWW-Authenticate header.", category: "4xx" },
  { code: 403, name: "Forbidden", className: "Client Error", summary: "The server understands the request but refuses to authorize it, even with valid credentials.", commonCauses: "Missing permissions, IP allow-lists, directory listing disabled, CSRF failures.", category: "4xx" },
  { code: 404, name: "Not Found", className: "Client Error", summary: "The server can't find the requested resource.", commonCauses: "Wrong URL, deleted page, broken link, routing mismatch or reverse-proxy misconfiguration.", category: "4xx" },
  { code: 405, name: "Method Not Allowed", className: "Client Error", summary: "The URL exists but doesn't support the HTTP method used.", commonCauses: "Sending POST to a GET-only endpoint, missing CORS preflight methods.", category: "4xx" },
  { code: 406, name: "Not Acceptable", className: "Client Error", summary: "The server can't produce a response matching the Accept headers.", commonCauses: "Strict Accept or Accept-Language negotiation.", category: "4xx" },
  { code: 407, name: "Proxy Authentication Required", className: "Client Error", summary: "The client must authenticate with the proxy first.", commonCauses: "Corporate proxy, missing Proxy-Authorization header.", category: "4xx" },
  { code: 408, name: "Request Timeout", className: "Client Error", summary: "The server timed out waiting for the client to finish sending the request.", commonCauses: "Slow or interrupted connection, request body stalled.", category: "4xx" },
  { code: 409, name: "Conflict", className: "Client Error", summary: "The request conflicts with the current state of the target resource.", commonCauses: "Duplicate create, version conflicts, merge conflicts, concurrent edits.", category: "4xx" },
  { code: 410, name: "Gone", className: "Client Error", summary: "The resource is permanently gone and no forwarding address is known.", commonCauses: "Deleted endpoints and intentionally retired content.", category: "4xx" },
  { code: 411, name: "Length Required", className: "Client Error", summary: "The server requires a Content-Length header on the request.", commonCauses: "Chunked or bodyless POST/PUT without Content-Length.", category: "4xx" },
  { code: 412, name: "Precondition Failed", className: "Client Error", summary: "A request condition such as If-Match wasn't met.", commonCauses: "Optimistic locking with ETags.", category: "4xx" },
  { code: 413, name: "Content Too Large", className: "Client Error", summary: "The request body is larger than the server is willing to process.", commonCauses: "Upload limits in nginx/client_max_body_size, Express json limit, proxies.", category: "4xx" },
  { code: 414, name: "URI Too Long", className: "Client Error", summary: "The request URL is longer than the server can accept.", commonCauses: "Too many query parameters, huge GET forms, redirect loops adding parameters.", category: "4xx" },
  { code: 415, name: "Unsupported Media Type", className: "Client Error", summary: "The request body format isn't supported by the server.", commonCauses: "Missing or wrong Content-Type header for JSON, XML or form data.", category: "4xx" },
  { code: 416, name: "Range Not Satisfiable", className: "Client Error", summary: "The Range header asks for bytes outside the resource.", commonCauses: "Broken resumable download, stale file size.", category: "4xx" },
  { code: 417, name: "Expectation Failed", className: "Client Error", summary: "The server can't meet the expectations given in the Expect header.", commonCauses: "Rare Expect header values other than 100-continue.", category: "4xx" },
  { code: 418, name: "I'm a Teapot", className: "Client Error", summary: "An April Fools' status from RFC 2324, now also used playfully for refused automated requests.", commonCauses: "Easter eggs, bot-blocking with humour.", category: "4xx" },
  { code: 421, name: "Misdirected Request", className: "Client Error", summary: "The request was sent to a server that can't produce a response for the target URI.", commonCauses: "Connection reuse across hostnames, SNI mismatches.", category: "4xx" },
  { code: 422, name: "Unprocessable Content", className: "Client Error", summary: "The request was well-formed but had semantic errors — common in WebDAV and REST validation.", commonCauses: "Validation failures in Rails and FastAPI; JSON Schema errors.", category: "4xx" },
  { code: 425, name: "Too Early", className: "Client Error", summary: "The server won't risk processing a request that might be replayed (TLS early data).", commonCauses: "TLS 1.3 0-RTT replays.", category: "4xx" },
  { code: 426, name: "Upgrade Required", className: "Client Error", summary: "The client should switch to a different protocol such as TLS or HTTP/2.", commonCauses: "Plain HTTP to an HTTPS-only endpoint.", category: "4xx" },
  { code: 428, name: "Precondition Required", className: "Client Error", summary: "The origin server requires the request to be conditional.", commonCauses: "APIs guarding against lost updates.", category: "4xx" },
  { code: 429, name: "Too Many Requests", className: "Client Error", summary: "The client has sent too many requests in a given amount of time (rate limited).", commonCauses: "API rate limits, login throttling, bot protection; check Retry-After.", category: "4xx" },
  { code: 431, name: "Request Header Fields Too Large", className: "Client Error", summary: "The request headers are too big for the server to process.", commonCauses: "Oversized cookies or Authorization headers; nginx large_client_header_buffers.", category: "4xx" },
  { code: 451, name: "Unavailable For Legal Reasons", className: "Client Error", summary: "The resource is unavailable because of legal or censorship demands.", commonCauses: "Geo-blocking, court orders, takedown requests.", category: "4xx" },
  { code: 500, name: "Internal Server Error", className: "Server Error", summary: "The server hit an unexpected condition and couldn't complete the request.", commonCauses: "Unhandled exceptions, misconfiguration, failed dependencies; check server logs.", category: "5xx" },
  { code: 501, name: "Not Implemented", className: "Server Error", summary: "The server doesn't support the functionality required to fulfil the request.", commonCauses: "Unknown HTTP method, disabled feature.", category: "5xx" },
  { code: 502, name: "Bad Gateway", className: "Server Error", summary: "A proxy or gateway got an invalid response from an upstream server.", commonCauses: "Upstream app crashed or restarted, wrong upstream port, oversized headers, TLS error between proxy and app.", category: "5xx" },
  { code: 503, name: "Service Unavailable", className: "Server Error", summary: "The server is temporarily unable to handle the request, often due to overload or maintenance.", commonCauses: "Deploy in progress, health check failing, no upstream workers, Retry-After header.", category: "5xx" },
  { code: 504, name: "Gateway Timeout", className: "Server Error", summary: "The gateway or proxy didn't get a timely response from an upstream server.", commonCauses: "Slow app or database, proxy_read_timeout too short, long-running requests.", category: "5xx" },
  { code: 505, name: "HTTP Version Not Supported", className: "Server Error", summary: "The server doesn't support the HTTP version used in the request.", commonCauses: "Old clients or unusual protocol versions.", category: "5xx" },
  { code: 506, name: "Variant Also Negotiates", className: "Server Error", summary: "Transparent content negotiation resulted in a circular reference.", commonCauses: "Misconfigured content negotiation.", category: "5xx" },
  { code: 507, name: "Insufficient Storage", className: "Server Error", summary: "The server can't store the representation needed to complete the request (WebDAV).", commonCauses: "Disk full, quota exceeded.", category: "5xx" },
  { code: 508, name: "Loop Detected", className: "Server Error", summary: "The server detected an infinite loop while processing the request (WebDAV).", commonCauses: "Circular symlinks or mounts.", category: "5xx" },
  { code: 510, name: "Not Extended", className: "Server Error", summary: "Further extensions to the request are required for the server to fulfil it.", commonCauses: "Legacy extension negotiation.", category: "5xx" },
  { code: 511, name: "Network Authentication Required", className: "Server Error", summary: "The client needs to authenticate to gain network access (captive portals).", commonCauses: "Hotel, airport and café Wi-Fi portals.", category: "5xx" },
];

export interface HttpStatusFilter {
  query: string;
  category: "all" | HttpStatusInfo["category"];
}

/** Search the HTTP status table by code, name, summary or cause; filter by class. */
export function searchHttpStatuses(filter: HttpStatusFilter): HttpStatusInfo[] {
  const query = filter.query.trim().toLowerCase();
  return HTTP_STATUSES.filter((entry) => {
    if (filter.category !== "all" && entry.category !== filter.category) return false;
    if (query.length === 0) return true;
    if (/^\d+$/.test(query) && String(entry.code).startsWith(query)) return true;
    return entry.name.toLowerCase().includes(query) || entry.summary.toLowerCase().includes(query) || entry.commonCauses.toLowerCase().includes(query);
  });
}
