import { useEffect, useMemo, useState } from "react";
import { Download, KeyRound, LoaderCircle, ScanLine, ShieldCheck, Sparkles, Trash2 } from "lucide-react";
import CopyButton from "../../components/CopyButton";
import Notice from "../../components/Notice";
import ToolFrame from "../../components/ToolFrame";
import { downloadText } from "../../lib/files";
import {
  DEMO_JWT_SECRET,
  createSampleJwt,
  decodeJwt,
  summariseJwt,
  verifyJwtHmac,
  type JwtVerification,
} from "../../lib/jwt";
import { isRunCancelled, startToolRun } from "../../lib/toolRuntime";
import { getTool } from "../registry";

const meta = getTool("jwt-decoder")!;

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Couldn't read that token.";
}

const TONE_CLASS: Record<string, string> = {
  mint: "tag-mint",
  flame: "tag-flame",
  amber: "tag-amber",
  mute: "tag-dark",
};

export default function JwtTool() {
  const [tokenInput, setTokenInput] = useState("");
  const [secret, setSecret] = useState("");
  const [verification, setVerification] = useState<JwtVerification | null>(null);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const parsed = useMemo(() => {
    if (tokenInput.trim().length === 0) return { kind: "empty" as const };
    try {
      const decoded = decodeJwt(tokenInput);
      return { kind: "ok" as const, decoded, summary: summariseJwt(decoded.payload, nowMs) };
    } catch (caught) {
      return { kind: "error" as const, message: errorMessage(caught) };
    }
  }, [tokenInput, nowMs]);

  const headerJson = parsed.kind === "ok" ? JSON.stringify(parsed.decoded.header, null, 2) : "";
  const payloadJson = parsed.kind === "ok" ? JSON.stringify(parsed.decoded.payload, null, 2) : "";
  const claimsText =
    parsed.kind === "ok"
      ? `${parsed.summary.claims.map((claim) => `${claim.label}: ${claim.value}${claim.raw ? ` (${claim.raw})` : ""}`).join("\n")}\n`
      : "";
  const headerAlgorithm =
    parsed.kind === "ok" && typeof parsed.decoded.header.alg === "string" ? parsed.decoded.header.alg : "not stated";

  const updateToken = (value: string) => {
    setTokenInput(value);
    setVerification(null);
  };

  const updateSecret = (value: string) => {
    setSecret(value);
    setVerification(null);
  };

  const handleSample = async () => {
    if (sampleBusy) return;
    const run = startToolRun(meta.slug, "creating a sample token");
    setSampleBusy(true);
    try {
      const token = await createSampleJwt();
      run.guard();
      setTokenInput(token);
      setSecret(DEMO_JWT_SECRET);
      setVerification(null);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setVerification({ ok: false, algorithm: "sample", message: errorMessage(caught) });
    } finally {
      run.finish();
      if (!run.cancelled) setSampleBusy(false);
    }
  };

  const clearAll = () => {
    setTokenInput("");
    setSecret("");
    setVerification(null);
  };

  const verify = async () => {
    if (parsed.kind !== "ok" || verifyBusy) return;
    const run = startToolRun(meta.slug, "verifying a JWT signature");
    setVerifyBusy(true);
    setVerification(null);
    try {
      const outcome = await verifyJwtHmac(parsed.decoded, secret);
      run.guard();
      setVerification(outcome);
    } catch (caught) {
      if (isRunCancelled(caught) || run.cancelled) return;
      setVerification({ ok: false, algorithm: headerAlgorithm, message: errorMessage(caught) });
    } finally {
      run.finish();
      if (!run.cancelled) setVerifyBusy(false);
    }
  };

  return (
    <ToolFrame meta={meta}>
      <div className="flex flex-col gap-5">
        <section className="panel overflow-hidden" aria-label="JWT input">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-soft px-4 py-3">
            <div className="flex items-center gap-2">
              <ScanLine size={15} className="text-flame" aria-hidden="true" />
              <label htmlFor="jwt-input" className="field-label">
                Paste a JWT
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="btn btn-secondary px-3 py-1.5 text-[12px]"
                onClick={() => void handleSample()}
                disabled={sampleBusy}
              >
                {sampleBusy ? (
                  <LoaderCircle size={13} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles size={13} strokeWidth={2.2} aria-hidden="true" />
                )}
                {sampleBusy ? "Signing sample…" : "Try a sample token"}
              </button>
              <button
                type="button"
                className="btn btn-ghost px-2.5 py-1.5 text-[12px]"
                onClick={clearAll}
                disabled={tokenInput.length === 0 && secret.length === 0}
              >
                <Trash2 size={13} aria-hidden="true" />
                Clear
              </button>
            </div>
          </div>
          <div className="p-4 sm:p-5">
            <textarea
              id="jwt-input"
              value={tokenInput}
              onChange={(event) => updateToken(event.target.value)}
              rows={4}
              spellCheck={false}
              autoComplete="off"
              placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0In0.signature"
              className="textarea-dark font-mono text-[12.5px] leading-relaxed"
            />
            <p className="hint">
              Header, payload and signature are decoded in this tab. A leading <code>Bearer </code> is ignored. If you
              paste a real token, remember anyone with this page open could read it — nothing is sent anywhere.
            </p>
          </div>
        </section>

        {parsed.kind === "empty" && (
          <section className="panel flex min-h-[220px] flex-col items-center justify-center gap-3 px-6 py-10 text-center">
            <span className="grid h-11 w-11 place-items-center rounded-full border border-rule bg-ink text-flame">
              <ShieldCheck size={19} aria-hidden="true" />
            </span>
            <p className="font-display text-[1.25rem] font-bold tracking-[-0.02em] text-paper">
              Paste a JWT above to inspect it
            </p>
            <p className="max-w-lg text-[13px] leading-relaxed text-paper-dim">
              You&apos;ll see the decoded header and payload, a plain-English claims table with expiry status, and an
              optional HS256 / HS384 / HS512 signature check. No account, no key storage, no network.
            </p>
          </section>
        )}

        {parsed.kind === "error" && (
          <Notice tone="error">
            <p className="font-medium">That token couldn&apos;t be decoded</p>
            <p className="mt-1 text-paper-dim">{parsed.message}</p>
          </Notice>
        )}

        {parsed.kind === "ok" && (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(300px,0.95fr)]">
            <div className="flex flex-col gap-4">
              <section className="panel overflow-hidden" aria-label="Decoded JWT header">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-soft px-4 py-3">
                  <div className="flex items-center gap-2">
                    <KeyRound size={14} className="text-flame" aria-hidden="true" />
                    <p className="field-label">Header</p>
                  </div>
                  <CopyButton text={headerJson} label="Copy header" className="btn btn-secondary px-2.5 py-1.5 text-[12px]" />
                </div>
                <pre className="max-h-[260px] overflow-auto bg-[#070a09] px-4 py-3 font-mono text-[12px] leading-relaxed text-paper">
                  {headerJson}
                </pre>
              </section>

              <section className="panel overflow-hidden" aria-label="Decoded JWT payload">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-soft px-4 py-3">
                  <p className="field-label">Payload</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className="btn btn-ghost px-2.5 py-1.5 text-[12px]"
                      onClick={() => downloadText(`${payloadJson}\n`, "allforone-jwt-payload.json", "application/json")}
                    >
                      <Download size={13} aria-hidden="true" />
                      Save .json
                    </button>
                    <CopyButton text={payloadJson} label="Copy payload" className="btn btn-secondary px-2.5 py-1.5 text-[12px]" />
                  </div>
                </div>
                <pre className="max-h-[320px] overflow-auto bg-[#070a09] px-4 py-3 font-mono text-[12px] leading-relaxed text-paper">
                  {payloadJson}
                </pre>
              </section>

              <section className="panel overflow-hidden" aria-label="JWT signature">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-soft px-4 py-3">
                  <p className="field-label">Signature</p>
                  <span className="tag tag-dark font-mono">{headerAlgorithm}</span>
                </div>
                <div className="px-4 py-3">
                  <p className="break-all font-mono text-[11.5px] leading-relaxed text-paper-dim">
                    {parsed.decoded.signature || "(empty signature)"}
                  </p>
                  <p className="hint">
                    {parsed.decoded.signatureBytes.length} bytes · the signature proves integrity only when you verify
                    it with the issuer&apos;s key. Decoding alone does not verify anything.
                  </p>
                </div>
              </section>
            </div>

            <div className="flex flex-col gap-4">
              <section className="panel overflow-hidden" aria-label="JWT claims and expiry">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-soft px-4 py-3">
                  <p className="field-label">Claims &amp; expiry</p>
                  <CopyButton
                    text={claimsText}
                    label="Copy claims"
                    className="btn btn-secondary px-2.5 py-1.5 text-[12px]"
                  />
                </div>
                <div className="border-b border-rule-soft px-4 py-3">
                  <span className={`tag ${TONE_CLASS[parsed.summary.time.tone] ?? "tag-dark"}`}>
                    {parsed.summary.time.label}
                  </span>
                </div>
                {parsed.summary.claims.length === 0 ? (
                  <p className="px-4 py-4 text-[13px] text-mute">This payload has no claims.</p>
                ) : (
                  <ul className="divide-y divide-rule-soft">
                    {parsed.summary.claims.map((claim) => (
                      <li key={claim.key} className="px-4 py-2.5">
                        <div className="flex items-baseline justify-between gap-3">
                          <p className="text-[12.5px] font-medium text-paper">{claim.label}</p>
                          <code className="shrink-0 font-mono text-[10px] uppercase tracking-[0.08em] text-mute">
                            {claim.key}
                          </code>
                        </div>
                        <p className="mt-0.5 break-all font-mono text-[12px] leading-relaxed text-paper-dim">
                          {claim.value}
                          {claim.raw ? <span className="text-mute"> · {claim.raw} s</span> : null}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="hint border-t border-rule-soft px-4 py-3">
                  Times are shown in UTC. Expiry status is recalculated every 30 seconds from your device clock — a
                  token that says &ldquo;valid&rdquo; here can still be rejected by its issuer for other reasons.
                </p>
              </section>

              <section className="panel p-4 sm:p-5" aria-label="Verify HMAC signature">
                <p className="field-label">Verify HMAC signature</p>
                <p className="hint">
                  Paste the shared secret to check an HS256, HS384 or HS512 token. The secret stays in this tab&apos;s
                  memory and is never saved.
                </p>
                <label htmlFor="jwt-secret" className="mt-3 block text-[12px] text-paper-dim">
                  Shared secret
                </label>
                <input
                  id="jwt-secret"
                  type="password"
                  value={secret}
                  onChange={(event) => updateSecret(event.target.value)}
                  placeholder="HMAC secret"
                  autoComplete="off"
                  spellCheck={false}
                  className="input-dark mt-1.5 font-mono text-[13px]"
                />
                <button
                  type="button"
                  className="btn btn-primary mt-3 w-full"
                  onClick={() => void verify()}
                  disabled={verifyBusy || parsed.kind !== "ok"}
                >
                  {verifyBusy ? (
                    <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <ShieldCheck size={15} strokeWidth={2.3} aria-hidden="true" />
                  )}
                  {verifyBusy ? "Checking the signature…" : `Verify ${headerAlgorithm} signature`}
                </button>
                {verification && (
                  <Notice tone={verification.ok ? "success" : "error"} className="mt-3">
                    <p className="font-medium">{verification.ok ? "Signature matches" : "Signature not verified"}</p>
                    <p className="mt-1 text-paper-dim">{verification.message}</p>
                  </Notice>
                )}
                {parsed.kind === "ok" && parsed.decoded.signatureBytes.length === 0 && (
                  <Notice tone="warn" className="mt-3">
                    <p>This token has an empty signature (alg &ldquo;none&rdquo;), so there is nothing to verify.</p>
                  </Notice>
                )}
              </section>

              <Notice tone="info">
                <p className="font-medium">What this decoder does not do</p>
                <p className="mt-1 text-paper-dim">
                  It doesn&apos;t validate tokens against an issuer, fetch JWKS keys, check RS/ES/PS/EdDSA signatures, or
                  judge whether a token is trustworthy. JWT claims are only as honest as the key that signed them.
                </p>
              </Notice>
            </div>
          </div>
        )}

        {parsed.kind === "empty" && verification && !verification.ok && (
          <Notice tone="error">
            <p className="font-medium">Sample token failed</p>
            <p className="mt-1 text-paper-dim">{verification.message}</p>
          </Notice>
        )}

        {parsed.kind === "empty" && verification && verification.ok && (
          <Notice tone="success">{verification.message}</Notice>
        )}
      </div>
    </ToolFrame>
  );
}
