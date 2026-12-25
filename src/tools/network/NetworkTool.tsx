import { useMemo, useState } from "react";
import { FileLock2, Globe, Search, ShieldCheck, Sparkles } from "lucide-react";
import CopyButton from "../../components/CopyButton";
import Notice from "../../components/Notice";
import ToolFrame from "../../components/ToolFrame";
import {
  CHMOD_PRESETS,
  EMPTY_CHMOD,
  HTTP_STATUSES,
  chmodFromOctal,
  chmodFromState,
  chmodFromSymbolic,
  ipInSubnet,
  searchHttpStatuses,
  subnetCalc,
  type ChmodPermissions,
  type ChmodState,
  type HttpStatusInfo,
} from "../../lib/networkTools";
import { getTool } from "../registry";

const meta = getTool("network-tools")!;

type Tab = "subnet" | "chmod" | "http";

const STATUS_CLASSES: Array<{ id: "all" | HttpStatusInfo["category"]; label: string }> = [
  { id: "all", label: "All" },
  { id: "1xx", label: "1xx" },
  { id: "2xx", label: "2xx" },
  { id: "3xx", label: "3xx" },
  { id: "4xx", label: "4xx" },
  { id: "5xx", label: "5xx" },
];

function ScopeBadge({ scope }: { scope: string }) {
  const tone = scope === "public" ? "border-mint/40 bg-mint/10 text-mint" : scope === "private" ? "border-sky-400/40 bg-sky-400/10 text-sky-300" : scope === "multicast" || scope === "reserved" ? "border-flame/40 bg-flame/10 text-flame" : "border-amber/40 bg-amber/10 text-amber";
  return <span className={`rounded-[2px] border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] ${tone}`}>{scope}</span>;
}

function PermissionRow({ label, value, onChange, special }: { label: string; value: ChmodPermissions; onChange: (next: ChmodPermissions) => void; special?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-[3px] border border-rule bg-ink-2/40 px-3 py-2.5">
      <span className="w-16 text-[12.5px] font-semibold text-paper">{label}</span>
      <div className="flex flex-wrap items-center gap-3">
        {(["read", "write", "execute"] as const).map((key) => (
          <label key={key} className="flex cursor-pointer items-center gap-1.5 font-mono text-[11.5px] text-paper-dim">
            <input
              type="checkbox"
              className="checkbox"
              checked={value[key]}
              onChange={(event) => onChange({ ...value, [key]: event.target.checked })}
              data-testid={`chmod-${label.toLowerCase()}-${key}`}
            />
            {key === "execute" ? "execute" : key}
          </label>
        ))}
        {special}
      </div>
    </div>
  );
}

export default function NetworkTool() {
  const [tab, setTab] = useState<Tab>("subnet");

  // Subnet
  const [cidrInput, setCidrInput] = useState("192.168.1.10/24");
  const [memberIp, setMemberIp] = useState("192.168.1.50");
  const subnet = useMemo(() => subnetCalc(cidrInput), [cidrInput]);
  const membership = useMemo(() => (subnet.error ? null : ipInSubnet(memberIp, cidrInput)), [cidrInput, memberIp, subnet.error]);

  // chmod
  const [chmod, setChmod] = useState<ChmodState>(() => chmodFromOctal("755").state ?? EMPTY_CHMOD);
  const [octalSync, setOctalSync] = useState("755");
  const chmodOut = useMemo(() => chmodFromState(chmod), [chmod]);

  const applyOctal = (value: string) => {
    setOctalSync(value);
    const parsed = chmodFromOctal(value);
    if (parsed.state) setChmod(parsed.state);
  };
  const applySymbolic = (value: string) => {
    const parsed = chmodFromSymbolic(value);
    if (parsed.state) {
      setChmod(parsed.state);
      setOctalSync(chmodFromState(parsed.state).octal);
    } else {
      setOctalSync(value);
    }
  };
  const togglePermission = (group: "owner" | "group" | "others", next: ChmodPermissions) => {
    setChmod((current) => {
      const updated = { ...current, [group]: next };
      setOctalSync(chmodFromState(updated).octal);
      return updated;
    });
  };
  const toggleSpecial = (key: keyof ChmodState["special"], value: boolean) => {
    setChmod((current) => {
      const updated = { ...current, special: { ...current.special, [key]: value } };
      setOctalSync(chmodFromState(updated).octal);
      return updated;
    });
  };

  // HTTP status
  const [statusQuery, setStatusQuery] = useState("");
  const [statusClass, setStatusClass] = useState<"all" | HttpStatusInfo["category"]>("all");
  const statuses = useMemo(() => searchHttpStatuses({ query: statusQuery, category: statusClass }), [statusClass, statusQuery]);

  const subnetCopy = subnet.error
    ? ""
    : [
        `Address: ${subnet.ip}/${subnet.cidr}`,
        `Network: ${subnet.network}/${subnet.cidr}`,
        `Broadcast: ${subnet.broadcast}`,
        `Netmask: ${subnet.netmask}`,
        `Wildcard: ${subnet.wildcard}`,
        `Host range: ${subnet.firstHost} – ${subnet.lastHost}`,
        `Total addresses: ${subnet.totalAddresses.toLocaleString("en-GB")}`,
        `Usable hosts: ${subnet.usableHosts.toLocaleString("en-GB")}`,
        `Class ${subnet.ipClass} · ${subnet.scope}`,
      ].join("\n");

  return (
    <ToolFrame meta={meta}>
      <div className="flex flex-col gap-5">
        <section className="panel p-3 sm:p-4" aria-label="Lookup type">
          <div className="seg grid-cols-3" role="group" aria-label="Lookup">
            <button type="button" className="seg-btn px-2 py-2.5" aria-pressed={tab === "subnet"} onClick={() => setTab("subnet")} data-testid="network-tab-subnet">
              <Globe size={13} className="mr-1 inline" aria-hidden="true" /> IPv4 subnet
            </button>
            <button type="button" className="seg-btn px-2 py-2.5" aria-pressed={tab === "chmod"} onClick={() => setTab("chmod")} data-testid="network-tab-chmod">
              <FileLock2 size={13} className="mr-1 inline" aria-hidden="true" /> chmod
            </button>
            <button type="button" className="seg-btn px-2 py-2.5" aria-pressed={tab === "http"} onClick={() => setTab("http")} data-testid="network-tab-http">
              <ShieldCheck size={13} className="mr-1 inline" aria-hidden="true" /> HTTP status
            </button>
          </div>
        </section>

        {tab === "subnet" && (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(310px,0.95fr)]">
            <div className="flex flex-col gap-4">
              <section className="panel p-4 sm:p-5" aria-label="Subnet calculator">
                <div className="flex items-center gap-2">
                  <Globe size={15} className="text-flame" aria-hidden="true" />
                  <p className="field-label">IPv4 subnet calculator</p>
                </div>
                <label htmlFor="subnet-input" className="field-label mt-4 block">
                  Address or CIDR block
                </label>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  <input
                    id="subnet-input"
                    type="text"
                    value={cidrInput}
                    onChange={(event) => setCidrInput(event.target.value)}
                    spellCheck={false}
                    autoComplete="off"
                    placeholder="192.168.1.10/24"
                    className={`input-dark min-w-0 flex-1 font-mono text-[15px] ${subnet.error ? "border-flame" : ""}`}
                    data-testid="subnet-input"
                  />
                  <button type="button" className="btn btn-ghost px-2.5 py-2 text-[12px]" onClick={() => setCidrInput("192.168.1.10/24")} data-testid="subnet-sample">
                    Sample
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {["10.0.0.0/8", "172.16.0.0/12", "192.168.1.0/24", "10.10.0.0/16", "203.0.113.0/26", "192.168.1.10/32", "100.64.0.0/10"].map((sample) => (
                    <button key={sample} type="button" className="rounded-[3px] border border-rule bg-ink-2/50 px-2 py-1 font-mono text-[10.5px] text-paper-dim hover:border-mute" onClick={() => setCidrInput(sample)}>
                      {sample}
                    </button>
                  ))}
                </div>
                {subnet.error ? (
                  <p className="mt-3 text-[12px] text-flame" data-testid="subnet-error">
                    {subnet.error}
                  </p>
                ) : (
                  <>
                    <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3" data-testid="subnet-results">
                      {[
                        ["Network", `${subnet.network}/${subnet.cidr}`, "subnet-network"],
                        ["Broadcast", subnet.broadcast, "subnet-broadcast"],
                        ["Netmask", subnet.netmask, "subnet-netmask"],
                        ["Wildcard", subnet.wildcard, "subnet-wildcard"],
                        ["First host", subnet.firstHost, "subnet-first"],
                        ["Last host", subnet.lastHost, "subnet-last"],
                      ].map(([label, value, testId]) => (
                        <div key={label} className="rounded-[3px] border border-rule bg-ink-2/45 px-3 py-2.5">
                          <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-mute">{label}</p>
                          <div className="mt-1 flex items-center justify-between gap-2">
                            <p className="break-all font-mono text-[13px] text-paper" data-testid={testId}>
                              {value}
                            </p>
                            <CopyButton text={value} label="" className="btn btn-ghost shrink-0 px-1.5 py-0.5 text-[10px]" />
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <div className="rounded-[3px] border border-rule bg-ink-2/45 px-3 py-2.5">
                        <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-mute">Total addresses</p>
                        <p className="mt-1 font-mono text-[14px] text-paper" data-testid="subnet-total">
                          {subnet.totalAddresses.toLocaleString("en-GB")}
                        </p>
                      </div>
                      <div className="rounded-[3px] border border-mint/35 bg-mint/5 px-3 py-2.5">
                        <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-mute">Usable hosts</p>
                        <p className="mt-1 font-mono text-[14px] text-mint" data-testid="subnet-usable">
                          {subnet.usableHosts.toLocaleString("en-GB")}
                        </p>
                      </div>
                      <div className="rounded-[3px] border border-rule bg-ink-2/45 px-3 py-2.5">
                        <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-mute">Class</p>
                        <p className="mt-1 font-mono text-[14px] text-paper" data-testid="subnet-class">
                          {subnet.ipClass}
                        </p>
                      </div>
                      <div className="rounded-[3px] border border-rule bg-ink-2/45 px-3 py-2.5">
                        <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-mute">Scope</p>
                        <p className="mt-1" data-testid="subnet-scope">
                          <ScopeBadge scope={subnet.scope} />
                        </p>
                      </div>
                    </div>

                    <div className="mt-4 overflow-hidden rounded-[3px] border border-rule">
                      <table className="w-full border-collapse text-left text-[11px]">
                        <tbody>
                          {[
                            ["IP (binary)", subnet.binaryIp],
                            ["Mask (binary)", subnet.binaryMask],
                            ["Network (binary)", subnet.networkBinary],
                          ].map(([label, value]) => (
                            <tr key={label} className="border-b border-rule-soft last:border-0">
                              <th className="w-36 px-2.5 py-1.5 font-mono text-[9.5px] font-medium uppercase tracking-[0.08em] text-mute">{label}</th>
                              <td className="break-all px-2.5 py-1.5 font-mono text-[11px] text-paper-dim">{value}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="mt-3">
                      <CopyButton text={subnetCopy} label="Copy subnet summary" className="btn btn-secondary px-2.5 py-1.5 text-[12px]" />
                    </div>
                  </>
                )}
              </section>

              <section className="panel p-4 sm:p-5" aria-label="Check if an IP is in the subnet">
                <p className="field-label">Is an IP inside this block?</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={memberIp}
                    onChange={(event) => setMemberIp(event.target.value)}
                    spellCheck={false}
                    aria-label="IPv4 address to test"
                    placeholder="192.168.1.50"
                    className="input-dark w-52 font-mono text-[13px]"
                    data-testid="subnet-member"
                  />
                  {membership?.error ? (
                    <span className="text-[12px] text-flame" data-testid="subnet-member-error">
                      {membership.error}
                    </span>
                  ) : membership ? (
                    <span
                      className={`rounded-[2px] border px-2 py-1 font-mono text-[11px] uppercase tracking-[0.08em] ${membership.inside ? "border-mint/40 bg-mint/10 text-mint" : "border-flame/40 bg-flame/10 text-flame"}`}
                      data-testid="subnet-member-result"
                    >
                      {membership.inside ? "Inside" : "Outside"} {subnet.network}/{subnet.cidr}
                    </span>
                  ) : null}
                </div>
                <p className="hint mt-2">Uses the CIDR block above (the network address plus its prefix length).</p>
              </section>

              <Notice tone="info">
                <p className="font-medium">How the subnet maths works</p>
                <p className="mt-1 text-paper-dim">
                  An IPv4 address is a 32-bit number. The prefix length (0–32) gives the netmask — the first{" "}
                  <code className="font-mono text-[11.5px] text-paper">n</code> bits set to 1 — and the network address is the IP AND the mask. The
                  broadcast is the network with all host bits set. Hosts are everything between them, except for /31 (two usable addresses, RFC 3021)
                  and /32 (one). A dotted netmask like <code className="font-mono text-[11.5px] text-paper">/255.255.255.0</code> is accepted and must be
                  contiguous. Private ranges are 10/8, 172.16/12 and 192.168/16.
                </p>
              </Notice>
            </div>

            <aside className="flex flex-col gap-4">
              <section className="panel p-4 sm:p-5" aria-label="Subnet quick reference">
                <p className="field-label">Common prefixes</p>
                <table className="mt-3 w-full border-collapse text-left text-[12px]">
                  <thead>
                    <tr className="border-b border-rule font-mono text-[9.5px] uppercase tracking-[0.08em] text-mute">
                      <th className="py-1.5 pr-2 font-medium">CIDR</th>
                      <th className="py-1.5 pr-2 font-medium">Mask</th>
                      <th className="py-1.5 font-medium">Hosts</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[8, 16, 20, 22, 24, 25, 26, 27, 28, 29, 30, 31, 32].map((prefix) => {
                      const sample = subnetCalc(`10.0.0.0/${prefix}`);
                      return (
                        <tr key={prefix} className="border-b border-rule-soft last:border-0">
                          <td className="py-1.5 pr-2 font-mono text-[11.5px] text-mint">/{prefix}</td>
                          <td className="py-1.5 pr-2 font-mono text-[11px] text-paper-dim">{sample.netmask}</td>
                          <td className="py-1.5 font-mono text-[11px] text-paper">{sample.usableHosts.toLocaleString("en-GB")}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </section>
            </aside>
          </div>
        )}

        {tab === "chmod" && (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(310px,0.95fr)]">
            <div className="flex flex-col gap-4">
              <section className="panel p-4 sm:p-5" aria-label="chmod calculator">
                <div className="flex items-center gap-2">
                  <FileLock2 size={15} className="text-flame" aria-hidden="true" />
                  <p className="field-label">Unix permissions (chmod)</p>
                </div>

                <div className="mt-4 rounded-[3px] border border-mint/35 bg-mint/5 px-3 py-3" data-testid="chmod-summary">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                      <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-mute">Octal</p>
                      <p className="mt-0.5 font-mono text-[32px] leading-none tracking-[0.04em] text-paper" data-testid="chmod-octal">
                        {chmodOut.octal}
                      </p>
                    </div>
                    <div>
                      <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-mute">Symbolic</p>
                      <p className="mt-0.5 font-mono text-[24px] leading-none tracking-[0.06em] text-mint" data-testid="chmod-symbolic">
                        {chmodOut.symbolic}
                      </p>
                    </div>
                    <CopyButton text={chmodOut.command} label="Copy command" className="btn btn-secondary px-2.5 py-1.5 text-[12px]" />
                  </div>
                  <code className="mt-3 block rounded-[3px] border border-rule bg-[#050807] px-3 py-2 font-mono text-[12.5px] text-paper" data-testid="chmod-command">
                    {chmodOut.command}
                  </code>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="chmod-octal-input" className="field-label block">
                      Type an octal code
                    </label>
                    <input
                      id="chmod-octal-input"
                      type="text"
                      value={octalSync}
                      onChange={(event) => applyOctal(event.target.value)}
                      spellCheck={false}
                      placeholder="755 or 0644"
                      className="input-dark mt-1.5 w-full font-mono text-[14px]"
                      data-testid="chmod-octal-input"
                    />
                  </div>
                  <div>
                    <label htmlFor="chmod-symbolic-input" className="field-label block">
                      Type a symbolic string
                    </label>
                    <input
                      id="chmod-symbolic-input"
                      type="text"
                      value={chmodOut.symbolic}
                      onChange={(event) => applySymbolic(event.target.value)}
                      spellCheck={false}
                      placeholder="rwxr-xr-x"
                      className="input-dark mt-1.5 w-full font-mono text-[14px]"
                      data-testid="chmod-symbolic-input"
                    />
                  </div>
                </div>

                <div className="mt-4 flex flex-col gap-2">
                  <PermissionRow label="Owner" value={chmod.owner} onChange={(next) => togglePermission("owner", next)} special={
                    <label className="flex cursor-pointer items-center gap-1.5 font-mono text-[11px] text-amber">
                      <input type="checkbox" className="checkbox" checked={chmod.special.setuid} onChange={(event) => toggleSpecial("setuid", event.target.checked)} data-testid="chmod-special-setuid" />
                      setuid (s)
                    </label>
                  } />
                  <PermissionRow label="Group" value={chmod.group} onChange={(next) => togglePermission("group", next)} special={
                    <label className="flex cursor-pointer items-center gap-1.5 font-mono text-[11px] text-amber">
                      <input type="checkbox" className="checkbox" checked={chmod.special.setgid} onChange={(event) => toggleSpecial("setgid", event.target.checked)} data-testid="chmod-special-setgid" />
                      setgid (s)
                    </label>
                  } />
                  <PermissionRow label="Others" value={chmod.others} onChange={(next) => togglePermission("others", next)} special={
                    <label className="flex cursor-pointer items-center gap-1.5 font-mono text-[11px] text-amber">
                      <input type="checkbox" className="checkbox" checked={chmod.special.sticky} onChange={(event) => toggleSpecial("sticky", event.target.checked)} data-testid="chmod-special-sticky" />
                      sticky (t)
                    </label>
                  } />
                </div>

                <div className="mt-4">
                  <p className="field-label">Presets</p>
                  <div className="mt-2 grid gap-1.5 sm:grid-cols-2" role="group" aria-label="chmod presets">
                    {CHMOD_PRESETS.map((preset) => (
                      <button
                        key={preset.octal}
                        type="button"
                        aria-pressed={chmodOut.octal === preset.octal}
                        onClick={() => applyOctal(preset.octal)}
                        data-testid={`chmod-preset-${preset.octal}`}
                        className={`flex items-baseline gap-2 rounded-[3px] border px-2.5 py-1.5 text-left transition ${
                          chmodOut.octal === preset.octal ? "border-flame bg-flame/10" : "border-rule bg-ink-2/50 hover:border-mute"
                        }`}
                      >
                        <span className="font-mono text-[12px] font-semibold text-paper">{preset.label}</span>
                        <span className="text-[11px] leading-snug text-paper-dim">{preset.description}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </section>
            </div>

            <aside className="flex flex-col gap-4">
              <section className="panel p-4 sm:p-5" aria-label="chmod explanation">
                <p className="field-label">What it means</p>
                <ul className="mt-3 flex flex-col gap-2" data-testid="chmod-explanations">
                  {chmodOut.explanations.map((entry) => (
                    <li key={entry.digit} className="flex items-start gap-2.5 rounded-[3px] border border-rule bg-ink-2/40 px-3 py-2">
                      <code className="mt-0.5 shrink-0 rounded-[2px] border border-rule bg-[#050807] px-1.5 py-0.5 font-mono text-[11.5px] text-mint">{entry.digit}</code>
                      <span className="text-[12px] leading-relaxed text-paper-dim">{entry.text}</span>
                    </li>
                  ))}
                </ul>
              </section>
              <Notice tone="info">
                <p className="font-medium">Reading octal permissions</p>
                <p className="mt-1 text-paper-dim">
                  Each digit is a sum of read (4), write (2) and execute (1): 7 = rwx, 6 = rw-, 5 = r-x, 4 = r--, 0 = ---. The digits are owner, group, then
                  everyone else. A leading fourth digit adds setuid (4), setgid (2) and sticky (1); in symbolic form an <code className="font-mono text-[11.5px] text-paper">s</code>/
                  <code className="font-mono text-[11.5px] text-paper">t</code> replaces x when execute is also set, and <code className="font-mono text-[11.5px] text-paper">S</code>/
                  <code className="font-mono text-[11.5px] text-paper">T</code> appears when it isn&apos;t. <code className="font-mono text-[11.5px] text-paper">chmod 644</code> is the normal
                  file mode; <code className="font-mono text-[11.5px] text-paper">755</code> for folders and executables.
                </p>
              </Notice>
            </aside>
          </div>
        )}

        {tab === "http" && (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(300px,0.85fr)]">
            <div className="flex flex-col gap-4">
              <section className="panel p-4 sm:p-5" aria-label="HTTP status search">
                <div className="flex items-center gap-2">
                  <ShieldCheck size={15} className="text-flame" aria-hidden="true" />
                  <p className="field-label">HTTP status code lookup</p>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <div className="relative min-w-[12rem] flex-1">
                    <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-mute" aria-hidden="true" />
                    <input
                      type="text"
                      value={statusQuery}
                      onChange={(event) => setStatusQuery(event.target.value)}
                      spellCheck={false}
                      aria-label="Search HTTP status codes"
                      placeholder="Search 404, teapot, rate limit, timeout…"
                      className="input-dark w-full pl-8 font-mono text-[13px]"
                      data-testid="http-search"
                    />
                  </div>
                  <div className="seg grid-cols-6" role="group" aria-label="Status class">
                    {STATUS_CLASSES.map((entry) => (
                      <button key={entry.id} type="button" className="seg-btn px-2.5 py-1.5 text-[11.5px]" aria-pressed={statusClass === entry.id} onClick={() => setStatusClass(entry.id)} data-testid={`http-class-${entry.id}`}>
                        {entry.label}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.1em] text-mute" data-testid="http-count">
                  {statuses.length} of {HTTP_STATUSES.length} codes shown
                </p>
              </section>

              <section className="flex flex-col gap-2.5" aria-label="HTTP status results" data-testid="http-results">
                {statuses.length === 0 ? (
                  <div className="panel px-4 py-8 text-center text-[12.5px] text-mute" data-testid="http-empty">
                    No status codes match &quot;{statusQuery}&quot;{statusClass !== "all" ? ` in class ${statusClass}` : ""}. Try a code, name or phrase like &quot;gateway&quot;.
                  </div>
                ) : (
                  statuses.map((entry) => (
                    <article key={entry.code} className="panel p-3.5" data-testid={`http-status-${entry.code}`}>
                      <div className="flex flex-wrap items-baseline gap-2">
                        <code className={`rounded-[2px] border px-1.5 py-0.5 font-mono text-[13px] font-semibold ${entry.code < 200 ? "border-sky-400/40 bg-sky-400/10 text-sky-300" : entry.code < 300 ? "border-mint/40 bg-mint/10 text-mint" : entry.code < 400 ? "border-amber/40 bg-amber/10 text-amber" : entry.code < 500 ? "border-flame/40 bg-flame/10 text-flame" : "border-fuchsia-400/40 bg-fuchsia-400/10 text-fuchsia-300"}`}>
                          {entry.code}
                        </code>
                        <h2 className="text-[14px] font-semibold text-paper">{entry.name}</h2>
                        <span className="ml-auto font-mono text-[9.5px] uppercase tracking-[0.1em] text-mute">{entry.className}</span>
                      </div>
                      <p className="mt-1.5 text-[12.5px] leading-relaxed text-paper-dim">{entry.summary}</p>
                      <p className="mt-1 text-[12px] leading-relaxed text-mute">
                        <span className="font-mono text-[9.5px] uppercase tracking-[0.1em]">Often caused by: </span>
                        {entry.commonCauses}
                      </p>
                    </article>
                  ))
                )}
              </section>
            </div>

            <aside className="flex flex-col gap-4">
              <section className="panel p-4 sm:p-5" aria-label="Status classes">
                <p className="field-label">Classes at a glance</p>
                <dl className="mt-3 grid gap-2 text-[12px]">
                  {[
                    ["1xx", "Informational — interim responses (keep going, switching protocols)."],
                    ["2xx", "Success — the request was received, understood and accepted."],
                    ["3xx", "Redirection — the client must take further action to reach the resource."],
                    ["4xx", "Client error — the request is malformed, unauthorised, missing or rate-limited."],
                    ["5xx", "Server error — the server failed to fulfil an otherwise valid request."],
                  ].map(([cls, description]) => (
                    <div key={cls} className="flex gap-2.5 rounded-[3px] border border-rule bg-ink-2/40 px-3 py-2">
                      <dt className="w-8 shrink-0 font-mono text-[11.5px] text-mint">{cls}</dt>
                      <dd className="leading-snug text-paper-dim">{description}</dd>
                    </div>
                  ))}
                </dl>
              </section>
              <Notice tone="info">
                <p className="font-medium">Debugging a 4xx or 5xx</p>
                <p className="mt-1 text-paper-dim">
                  Check the response body and headers first (they often name the missing field or the failing upstream). A 401 means credentials are missing or wrong;
                  403 means they&apos;re recognised but not allowed. 502/503/504 point at a proxy or upstream service rather than the client. This table is a local reference —
                  nothing is requested from the network.
                </p>
              </Notice>
            </aside>
          </div>
        )}

        <div className="flex items-center justify-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-mute">
          <Sparkles size={12} aria-hidden="true" />
          Computed and looked up on this device · no network requests
        </div>
      </div>
    </ToolFrame>
  );
}
