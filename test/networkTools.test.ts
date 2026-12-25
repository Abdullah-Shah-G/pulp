import { describe, expect, it } from "vitest";
import {
  CHMOD_PRESETS,
  EMPTY_CHMOD,
  HTTP_STATUSES,
  chmodFromOctal,
  chmodFromState,
  chmodFromSymbolic,
  formatIpv4,
  ipInSubnet,
  parseIpv4,
  searchHttpStatuses,
  subnetCalc,
} from "../src/lib/networkTools";

describe("IPv4 parsing and subnet calculator", () => {
  it("parses valid dotted quads and rejects malformed addresses", () => {
    expect(parseIpv4("192.168.1.10")).toEqual({ bytes: [192, 168, 1, 10], error: null });
    expect(parseIpv4("0.0.0.0").bytes).toEqual([0, 0, 0, 0]);
    expect(parseIpv4("192.168.1").error).toMatch(/four numbers/i);
    expect(parseIpv4("192.168.1.256").error).toMatch(/outside the IPv4 range/i);
    expect(parseIpv4("192.168.1.a").error).toMatch(/isn't an IPv4 number/i);
    expect(parseIpv4("192.168.01.1").error).toMatch(/leading zero/i);
    expect(formatIpv4(0xffffffff)).toBe("255.255.255.255");
    expect(formatIpv4(0xc0a8010a)).toBe("192.168.1.10");
  });

  it("computes network, broadcast, hosts, mask and class for a /24", () => {
    const result = subnetCalc("192.168.1.10/24");
    expect(result.error).toBeNull();
    expect(result.ip).toBe("192.168.1.10");
    expect(result.cidr).toBe(24);
    expect(result.network).toBe("192.168.1.0");
    expect(result.broadcast).toBe("192.168.1.255");
    expect(result.netmask).toBe("255.255.255.0");
    expect(result.wildcard).toBe("0.0.0.255");
    expect(result.firstHost).toBe("192.168.1.1");
    expect(result.lastHost).toBe("192.168.1.254");
    expect(result.totalAddresses).toBe(256);
    expect(result.usableHosts).toBe(254);
    expect(result.ipClass).toBe("C");
    expect(result.scope).toBe("private");
    expect(result.binaryIp).toBe("11000000.10101000.00000001.00001010");
    expect(result.binaryMask).toBe("11111111.11111111.11111111.00000000");
    expect(result.networkBinary).toBe("11000000.10101000.00000001.00000000");
  });

  it("handles point-to-point /31, host /32, default /24, dotted netmasks and /0", () => {
    const p2p = subnetCalc("10.0.0.1/31");
    expect(p2p.firstHost).toBe("10.0.0.0");
    expect(p2p.lastHost).toBe("10.0.0.1");
    expect(p2p.usableHosts).toBe(2);
    const host = subnetCalc("10.0.0.7/32");
    expect(host.network).toBe("10.0.0.7");
    expect(host.broadcast).toBe("10.0.0.7");
    expect(host.usableHosts).toBe(1);
    expect(host.firstHost).toBe("10.0.0.7");
    const defaulted = subnetCalc("172.16.5.9");
    expect(defaulted.cidr).toBe(24);
    expect(defaulted.network).toBe("172.16.5.0");
    const dotted = subnetCalc("192.168.1.10/255.255.255.0");
    expect(dotted.error).toBeNull();
    expect(dotted.cidr).toBe(24);
    const all = subnetCalc("203.0.113.5/0");
    expect(all.network).toBe("0.0.0.0");
    expect(all.broadcast).toBe("255.255.255.255");
    expect(all.totalAddresses).toBe(4294967296);
    expect(all.usableHosts).toBe(4294967294);
  });

  it("classifies scopes and classes", () => {
    expect(subnetCalc("10.1.2.3/8").scope).toBe("private");
    expect(subnetCalc("172.16.0.1/16").scope).toBe("private");
    expect(subnetCalc("172.31.255.1/16").scope).toBe("private");
    expect(subnetCalc("172.32.0.1/16").scope).toBe("public");
    expect(subnetCalc("192.168.0.1/16").scope).toBe("private");
    expect(subnetCalc("127.0.0.1/8").scope).toBe("loopback");
    expect(subnetCalc("169.254.1.1/16").scope).toBe("link-local");
    expect(subnetCalc("224.0.0.1/4").scope).toBe("multicast");
    expect(subnetCalc("240.0.0.1/4").scope).toBe("reserved");
    expect(subnetCalc("8.8.8.8/24").ipClass).toBe("A");
    expect(subnetCalc("172.16.0.1/16").ipClass).toBe("B");
    expect(subnetCalc("224.0.0.1/4").ipClass).toBe("D");
    expect(subnetCalc("250.0.0.1/8").ipClass).toBe("E");
  });

  it("reports friendly errors for bad prefixes and non-contiguous masks", () => {
    expect(subnetCalc("").error).toMatch(/Type an IPv4 address/i);
    expect(subnetCalc("10.0.0.1/33").error).toMatch(/between 0 and 32/i);
    expect(subnetCalc("10.0.0.1/abc").error).toMatch(/0 to 32|dotted netmask/i);
    expect(subnetCalc("10.0.0.1/255.0.255.0").error).toMatch(/isn't contiguous/i);
    expect(subnetCalc("10.0.0.1/8/9").error).toMatch(/single \//i);
  });

  it("checks whether an IP is inside a CIDR block", () => {
    expect(ipInSubnet("192.168.1.50", "192.168.1.0/24")).toEqual({ inside: true, error: null });
    expect(ipInSubnet("192.168.2.1", "192.168.1.0/24").inside).toBe(false);
    expect(ipInSubnet("10.5.5.5", "10.0.0.0/8").inside).toBe(true);
    expect(ipInSubnet("10.5.5.5", "10.5.5.5").inside).toBe(true);
    expect(ipInSubnet("not-an-ip", "10.0.0.0/8").error).toBeTruthy();
  });
});

describe("chmod calculator", () => {
  it("turns checkbox state into octal, symbolic, command and explanations", () => {
    const state = chmodFromOctal("755").state!;
    const result = chmodFromState(state);
    expect(result.octal).toBe("755");
    expect(result.symbolic).toBe("rwxr-xr-x");
    expect(result.command).toBe("chmod 755 file");
    expect(result.explanations).toHaveLength(3);
    expect(result.explanations[0]!.text).toMatch(/read, write and execute/);
    expect(chmodFromState(EMPTY_CHMOD).octal).toBe("000");
    expect(chmodFromState(EMPTY_CHMOD).symbolic).toBe("---------");
  });

  it("round-trips octal values with and without a leading zero", () => {
    for (const value of ["644", "600", "700", "777", "000", "0644", "0755"]) {
      const parsed = chmodFromOctal(value);
      expect(parsed.error, value).toBeNull();
      expect(chmodFromState(parsed.state!).octal).toBe(value.replace(/^0(?=\d{3}$)/, ""));
    }
    expect(chmodFromOctal("0755").state!.owner).toEqual({ read: true, write: true, execute: true });
  });

  it("handles setuid, setgid and sticky bits with s/S and t/T in symbolic form", () => {
    const setuid = chmodFromOctal("4755");
    expect(chmodFromState(setuid.state!).octal).toBe("4755");
    expect(chmodFromState(setuid.state!).symbolic).toBe("rwsr-xr-x");
    expect(chmodFromState(setuid.state!).explanations[0]!.text).toMatch(/setuid/i);
    const setuidNoExec = chmodFromOctal("4644");
    expect(chmodFromState(setuidNoExec.state!).symbolic).toBe("rwSr--r--");
    expect(chmodFromState(setuidNoExec.state!).octal).toBe("4644");
    const sticky = chmodFromOctal("1777");
    expect(chmodFromState(sticky.state!).symbolic).toBe("rwxrwxrwt");
    expect(chmodFromState(sticky.state!).explanations[0]!.text).toMatch(/sticky/i);
    const stickyNoExec = chmodFromOctal("1666");
    expect(chmodFromState(stickyNoExec.state!).symbolic).toBe("rw-rw-rwT");
    const allSpecial = chmodFromOctal("7755");
    expect(chmodFromState(allSpecial.state!).symbolic).toBe("rwsr-sr-t");
    expect(chmodFromState(allSpecial.state!).octal).toBe("7755");
  });

  it("parses symbolic strings back into the same state", () => {
    const fromSymbolic = chmodFromSymbolic("rwxr-xr-x").state!;
    expect(chmodFromState(fromSymbolic).octal).toBe("755");
    const special = chmodFromSymbolic("rwsr-sr-t").state!;
    expect(special.special).toEqual({ setuid: true, setgid: true, sticky: true });
    expect(chmodFromState(special).octal).toBe("7755");
    expect(chmodFromSymbolic("rwSr--r--").state!.special.setuid).toBe(true);
    expect(chmodFromSymbolic("---------").state!.owner.read).toBe(false);
  });

  it("rejects bad octal and symbolic input", () => {
    expect(chmodFromOctal("75").error).toMatch(/3 or 4 octal digits/i);
    expect(chmodFromOctal("789").error).toMatch(/0–7/i);
    expect(chmodFromSymbolic("rwxr-x").error).toMatch(/three triplets/i);
    expect(chmodFromSymbolic("abcdefghi").error).toBeTruthy();
  });

  it("offers presets that all parse and round-trip", () => {
    expect(CHMOD_PRESETS.length).toBeGreaterThanOrEqual(8);
    for (const preset of CHMOD_PRESETS) {
      const parsed = chmodFromOctal(preset.octal);
      expect(parsed.error, preset.octal).toBeNull();
      expect(chmodFromState(parsed.state!).octal, preset.octal).toBe(preset.octal);
    }
  });
});

describe("HTTP status lookup", () => {
  it("includes standard codes across every class with unique codes and names", () => {
    const codes = HTTP_STATUSES.map((entry) => entry.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(HTTP_STATUSES.length).toBeGreaterThan(45);
    for (const category of ["1xx", "2xx", "3xx", "4xx", "5xx"] as const) {
      expect(HTTP_STATUSES.some((entry) => entry.category === category), category).toBe(true);
    }
    const byCode = (code: number) => HTTP_STATUSES.find((entry) => entry.code === code)!;
    expect(byCode(200).name).toBe("OK");
    expect(byCode(404).name).toBe("Not Found");
    expect(byCode(418).name).toBe("I'm a Teapot");
    expect(byCode(503).commonCauses).toMatch(/overload|maintenance|deploy/i);
  });

  it("searches by code prefix, name, summary and cause, and filters by class", () => {
    expect(searchHttpStatuses({ query: "404", category: "all" }).map((entry) => entry.code)).toEqual([404]);
    expect(searchHttpStatuses({ query: "40", category: "all" }).map((entry) => entry.code)).toEqual([400, 401, 403, 404, 405, 406, 407, 408, 409]);
    expect(searchHttpStatuses({ query: "teapot", category: "all" }).map((entry) => entry.code)).toEqual([418]);
    expect(searchHttpStatuses({ query: "rate limit", category: "all" }).some((entry) => entry.code === 429)).toBe(true);
    expect(searchHttpStatuses({ query: "retry-after", category: "all" }).some((entry) => entry.code === 503)).toBe(true);
    expect(searchHttpStatuses({ query: "", category: "5xx" }).every((entry) => entry.code >= 500)).toBe(true);
    expect(searchHttpStatuses({ query: "", category: "3xx" }).length).toBeGreaterThanOrEqual(7);
    expect(searchHttpStatuses({ query: "zzzz-no-match", category: "all" })).toEqual([]);
    expect(searchHttpStatuses({ query: "", category: "all" }).length).toBe(HTTP_STATUSES.length);
  });
});
