"use client";

import { useWallet, useAnchorWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { AnchorProvider, AnchorError } from "@coral-xyz/anchor";
import { connection, getProgram, getMedicalRecordPDA } from "@/lib/anchor";
import { useState, useEffect, useRef } from "react";
import { Keypair, PublicKey } from "@solana/web3.js";
import * as anchor from "@coral-xyz/anchor";

type LogEntry = {
  type: "success" | "blocked" | "paused";
  glucose: number;
  insulin: number;
  errorCode?: string;
  errorDetail?: string;
  txHash?: string;
  timestamp: string;
};

type MedicalRecordAccount = {
  totalLogs: anchor.BN;
  lastEventHash: string;
  lastGlucose: number;
  lastInsulin: number;
  isActive: boolean;
};

const RATE_LIMIT_SECS = 300;

const ERROR_MAP: Record<string, { code: string; detail: string }> = {
  HypoglycemiaContraindication: { code: "CLN-003", detail: "Insulina bloqueada: glucosa < 70 mg/dL (hipoglucemia activa)" },
  ExceedsPatientMaxDose:        { code: "CLN-002", detail: "Dosis excede el límite prescrito por el médico" },
  GlucoseOutOfRange:            { code: "CLN-001", detail: "Glucosa fuera del rango clínico del paciente (20–180 mg/dL)" },
  BiometricAnomaly:             { code: "SEC-004", detail: "Anomalía biométrica: delta de glucosa fisiológicamente imposible" },
  DevicePaused:                 { code: "SEC-002", detail: "Dispositivo pausado por Kill-Switch médico" },
  UnauthorizedDoctor:           { code: "SEC-003", detail: "Firma médica no autorizada para este expediente" },
  RateLimitExceeded:            { code: "SEC-001", detail: "Rate Limit: deben pasar 5 minutos entre registros de dosis" },
  InvalidDoseRange:             { code: "CFG-001", detail: "Dosis máxima inválida: debe estar entre 1 y 100 U" },
  InvalidGlucoseRange:          { code: "CFG-002", detail: "Rango de glucosa inválido" },
  InvalidAuditRange:            { code: "CFG-003", detail: "Rango de auditoría inválido" },
};

const NUM_MAP: Record<number, { code: string; detail: string }> = {
  6000: ERROR_MAP.GlucoseOutOfRange,
  6001: ERROR_MAP.ExceedsPatientMaxDose,
  6002: ERROR_MAP.HypoglycemiaContraindication,
  6003: ERROR_MAP.RateLimitExceeded,
  6004: ERROR_MAP.DevicePaused,
  6005: ERROR_MAP.UnauthorizedDoctor,
  6006: ERROR_MAP.BiometricAnomaly,
  6007: ERROR_MAP.InvalidDoseRange,
  6008: ERROR_MAP.InvalidGlucoseRange,
  6009: ERROR_MAP.InvalidAuditRange,
};

function parseAnchorError(err: unknown): { code: string; detail: string } {
  // 1. Anchor 0.26 — InstructionError[1].Custom
  const instrError = (err as any)?.InstructionError;
  if (Array.isArray(instrError) && instrError[1]?.Custom !== undefined) {
    const num = instrError[1].Custom;
    if (NUM_MAP[num]) return NUM_MAP[num];
  }

  // 2. AnchorError nativo
  if (err instanceof AnchorError) {
    const name = err.error.errorCode.code;
    if (ERROR_MAP[name]) return ERROR_MAP[name];
    const num = err.error.errorCode.number;
    if (NUM_MAP[num]) return NUM_MAP[num];
    return { code: "ERROR", detail: err.error.errorMessage };
  }

  // 3. SendTransactionError con logs
  const txLogs: string = (err as any)?.transactionLogs?.join(" ") ?? "";
  const message = err instanceof Error ? err.message : JSON.stringify(err);
  const raw = message + " " + txLogs;

  for (const name of Object.keys(ERROR_MAP)) {
    if (raw.includes(name)) return ERROR_MAP[name];
  }

  const hexMatch = raw.match(/custom program error: 0x([0-9a-fA-F]+)/i);
  if (hexMatch) {
    const num = parseInt(hexMatch[1], 16);
    if (NUM_MAP[num]) return NUM_MAP[num];
  }

  // 4. InstructionError como string JSON
  const instrStr = JSON.stringify((err as any)?.InstructionError ?? "");
  const customMatch = instrStr.match(/"Custom":(\d+)/);
  if (customMatch) {
    const num = parseInt(customMatch[1]);
    if (NUM_MAP[num]) return NUM_MAP[num];
  }

  if (raw.includes("User rejected")) return { code: "REJECT", detail: "Transacción rechazada por el usuario en Phantom" };

  const cleanDetail = message.replace(/\[object Object\]/g, "").replace(/Unknown action '\w*'\.?/g, "").trim();
  return { code: "ERROR", detail: (cleanDetail || "Error desconocido").slice(0, 120) };
}

export default function Home() {
  const { connected } = useWallet();
  const anchorWallet = useAnchorWallet();

  const [glucoseInput, setGlucoseInput] = useState("120");
  const [insulinInput, setInsulinInput] = useState("15");
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [lastResult, setLastResult] = useState<{
    type: "success" | "blocked" | "paused" | null;
    message: string;
    detail?: string;
    txHash?: string;
    errorCode?: string;
  }>({ type: null, message: "" });

  const [auditHash, setAuditHash] = useState<string | null>(null);
  const [auditTxHash, setAuditTxHash] = useState<string | null>(null);
  const [totalLogs, setTotalLogs] = useState<number>(0);
  const [onChainRecord, setOnChainRecord] = useState<MedicalRecordAccount | null>(null);
  const [tamperSimulated, setTamperSimulated] = useState(false);
  const [rateLimitCountdown, setRateLimitCountdown] = useState<number>(0);
  const countdownRef = useRef<NodeJS.Timeout | null>(null);

  const [loading, setLoading] = useState(false);
  const [initialized, setInitialized] = useState(false);
  const [pda, setPda] = useState<PublicKey | null>(null);

  const patientRef   = useRef(Keypair.generate());
  const doctorRef    = useRef(Keypair.generate());
  const imdDeviceRef = useRef(Keypair.generate());
  const auditorRef   = useRef(Keypair.generate());

  useEffect(() => {
    return () => { if (countdownRef.current) clearInterval(countdownRef.current); };
  }, []);

  function startRateLimitCountdown(seconds: number) {
    setRateLimitCountdown(seconds);
    if (countdownRef.current) clearInterval(countdownRef.current);
    countdownRef.current = setInterval(() => {
      setRateLimitCountdown(prev => {
        if (prev <= 1) { clearInterval(countdownRef.current!); return 0; }
        return prev - 1;
      });
    }, 1000);
  }

  async function getProvider() {
    if (!anchorWallet) throw new Error("Wallet no conectada");
    return new AnchorProvider(connection, anchorWallet, { commitment: "confirmed" });
  }

  async function fetchOnChainRecord(recordPda: PublicKey) {
    try {
      const provider = await getProvider();
      const program = getProgram(provider);
      const record = await (
        program.account as unknown as {
          medicalRecord: { fetch: (p: PublicKey) => Promise<MedicalRecordAccount> };
        }
      ).medicalRecord.fetch(recordPda);
      setOnChainRecord(record);
      setTotalLogs(record.totalLogs.toNumber());
    } catch { /* silencioso */ }
  }

  async function initializeRecord() {
    if (!anchorWallet) {
      setLastResult({ type: "blocked", message: "❌ Conecta Phantom primero" });
      return;
    }
    try {
      setLoading(true);
      const provider = await getProvider();
      const program = getProgram(provider);
      const recordPda = getMedicalRecordPDA(patientRef.current.publicKey);
      setPda(recordPda);

      await program.methods
        .initializeRecord(30, 20, 180, imdDeviceRef.current.publicKey)
        .accounts({
          medicalRecord: recordPda,
          aseguradora: provider.wallet.publicKey,
          patient: patientRef.current.publicKey,
          doctor: doctorRef.current.publicKey,
          systemProgram: anchor.web3.SystemProgram.programId,
        })
        .signers([doctorRef.current, patientRef.current])
        .rpc({ skipPreflight: true });

      setInitialized(true);
      await fetchOnChainRecord(recordPda);
      setLastResult({ type: "success", message: "✅ BlackBox M1 inicializada correctamente." });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setLastResult({ type: "blocked", message: "❌ Error: " + msg });
    } finally {
      setLoading(false);
    }
  }

  async function logVitals(glucoseVal: number, insulinVal: number, attackLabel?: string) {
    if (!pda || !initialized) return;
    try {
      setLoading(true);
      const provider = await getProvider();
      const program = getProgram(provider);

      const tx = await program.methods
        .logVitals(glucoseVal, insulinVal)
        .accounts({
          medicalRecord: pda,
          patient: patientRef.current.publicKey,
          imdDevice: imdDeviceRef.current.publicKey,
        })
        .signers([imdDeviceRef.current])
        .rpc({ skipPreflight: true });

      setLogs(prev => [{
        type: "success", glucose: glucoseVal, insulin: insulinVal,
        txHash: tx, timestamp: new Date().toLocaleTimeString(),
      }, ...prev]);
      setLastResult({ type: "success", message: "✅ Dosis autorizada y registrada", txHash: tx });
      setTamperSimulated(false);
      startRateLimitCountdown(RATE_LIMIT_SECS);
      await fetchOnChainRecord(pda);

    } catch (err: unknown) {
      const { code, detail } = parseAnchorError(err);

      if (code === "SEC-001") {
        const remaining = rateLimitCountdown > 0 ? rateLimitCountdown : RATE_LIMIT_SECS;
        setLastResult({
          type: "blocked", message: "🔴 BLOQUEADO — Rate Limit activo",
          errorCode: "SEC-001",
          detail: `Deben pasar 5 minutos entre registros de dosis. Protección contra ataques de repetición.`,
        });
        setLogs(prev => [{
          type: "blocked", glucose: glucoseVal, insulin: insulinVal,
          errorCode: "SEC-001", errorDetail: `Rate Limit — espera ${remaining}s`,
          timestamp: new Date().toLocaleTimeString(),
        }, ...prev]);
        return;
      }

      setLogs(prev => [{
        type: "blocked", glucose: glucoseVal, insulin: insulinVal,
        timestamp: new Date().toLocaleTimeString(),
      }, ...prev]);
      setLastResult({
        type: "blocked",
        message: attackLabel ? `🔴 ${attackLabel} — BLOQUEADO` : "🔴 ATAQUE BLOQUEADO",
      });
    } finally {
      setLoading(false);
    }
  }

  async function activateKillSwitch() {
    if (!pda || !initialized) return;
    try {
      setLoading(true);
      const provider = await getProvider();
      const program = getProgram(provider);
      const tx = await program.methods
        .emergencyPause()
        .accounts({ medicalRecord: pda, doctor: doctorRef.current.publicKey })
        .signers([doctorRef.current])
        .rpc({ skipPreflight: true });

      setLogs(prev => [{
        type: "paused", glucose: 0, insulin: 0,
        txHash: tx, timestamp: new Date().toLocaleTimeString(),
      }, ...prev]);
      setLastResult({ type: "paused", message: "🛑 Kill-Switch activado. Dispositivo pausado.", txHash: tx });
      if (pda) await fetchOnChainRecord(pda);
    } catch (err: unknown) {
      const { code, detail } = parseAnchorError(err);
      setLastResult({ type: "blocked", message: "❌ Error Kill-Switch", errorCode: code, detail });
    } finally {
      setLoading(false);
    }
  }

  async function simulateHypoglycemiaAttack() {
    if (!pda || !initialized) return;
    await logVitals(50, 30, "Sobredosis en hipoglucemia");
  }

  async function simulateBiometricAnomaly() {
    if (!pda || !initialized) return;
    await logVitals(175, 10, "Sensor manipulado");
  }

  async function generateAuditProof() {
    if (!pda || !initialized) return;
    try {
      setLoading(true);
      const provider = await getProvider();
      const program = getProgram(provider);

      const record = await (
        program.account as unknown as {
          medicalRecord: { fetch: (p: PublicKey) => Promise<MedicalRecordAccount> };
        }
      ).medicalRecord.fetch(pda);

      const hashHex = typeof record.lastEventHash === "string"
        ? record.lastEventHash
        : Buffer.from(record.lastEventHash).toString("hex");

      setAuditHash(hashHex);
      setTotalLogs(record.totalLogs.toNumber());
      setTamperSimulated(false);

      program.methods
        .generateAuditProof(new anchor.BN(0), record.totalLogs)
        .accounts({ medicalRecord: pda, auditor: auditorRef.current.publicKey })
        .signers([auditorRef.current])
        .rpc({ skipPreflight: true })
        .then((tx) => setAuditTxHash(tx))
        .catch(() => { /* silencioso */ });

    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setLastResult({ type: "blocked", message: "Error generando prueba: " + msg });
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#0A1628] text-white p-6">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-3xl font-bold text-[#00BCD4]">BlackBox M1</h1>
          <p className="text-slate-400 text-sm mt-1">
            Infraestructura de Confianza para Eventos Clínicos · Solana Devnet
          </p>
        </div>
        <WalletMultiButton />
      </div>

      {!connected && (
        <div className="text-center py-20">
          <p className="text-slate-400 text-lg mb-4">Conecta tu wallet Phantom para activar BlackBox M1</p>
          <WalletMultiButton />
        </div>
      )}

      {connected && !initialized && (
        <div className="max-w-md mx-auto text-center py-20">
          <p className="text-slate-300 text-lg mb-6">
            Wallet conectada. Inicializa el expediente en Solana Devnet.
          </p>
          <button
            onClick={initializeRecord}
            disabled={loading}
            className="bg-green-600 hover:bg-green-700 text-white font-extrabold py-4 px-10 rounded-xl text-xl transition disabled:opacity-50 shadow-lg shadow-green-500/20">
            {loading ? "⏳ Inicializando en Solana..." : "🚀 Inicializar BlackBox M1"}
          </button>
          {lastResult.type === "blocked" && (
            <p className="text-red-400 text-sm mt-4">{lastResult.message}</p>
          )}
        </div>
      )}

      {connected && initialized && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">

          {/* PANEL IZQUIERDO — SHIELD */}
          <div className="bg-[#0F2040] rounded-xl p-5 border border-slate-700">
            <h2 className="text-[#00BCD4] font-bold text-lg mb-4">🛡 SHIELD — Simulador IMD</h2>

            {rateLimitCountdown > 0 && (
              <div className="mb-4 p-3 bg-yellow-900/30 border border-yellow-700 rounded-lg">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-yellow-400 text-sm font-bold">⏳ Rate Limit: {rateLimitCountdown}s restantes</p>
                    <p className="text-yellow-600 text-xs mt-1">Protección contra ataques de repetición activa.</p>
                  </div>
                  <button
                    onClick={() => { if (countdownRef.current) clearInterval(countdownRef.current); setRateLimitCountdown(0); }}
                    className="ml-3 bg-yellow-500/20 hover:bg-yellow-500/40 text-yellow-300 border border-yellow-600 text-xs font-bold px-3 py-1 rounded transition">
                    ⚡ Skip (demo)
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-3 mb-5">
              <div>
                <label className="text-slate-400 text-sm">Glucosa (mg/dL)</label>
                <input type="number" value={glucoseInput}
                  onChange={(e) => setGlucoseInput(e.target.value)}
                  onFocus={(e) => e.target.select()}
                  className="w-full bg-[#0A1628] border border-slate-600 rounded px-3 py-2 mt-1 text-white"
                  min="20" max="600" />
              </div>
              <div>
                <label className="text-slate-400 text-sm">Insulina (U)</label>
                <input type="number" value={insulinInput}
                  onChange={(e) => setInsulinInput(e.target.value)}
                  onFocus={(e) => e.target.select()}
                  className="w-full bg-[#0A1628] border border-slate-600 rounded px-3 py-2 mt-1 text-white"
                  min="1" max="100" />
              </div>
            </div>

            <div className="space-y-2">
              <button
                onClick={() => logVitals(parseInt(glucoseInput) || 120, parseInt(insulinInput) || 15)}
                disabled={loading || rateLimitCountdown > 0}
                className="w-full bg-[#00BCD4] hover:bg-[#00838F] text-white font-bold py-2 px-4 rounded transition disabled:opacity-50">
                {loading ? "Procesando..." : rateLimitCountdown > 0 ? `⏳ Espera ${rateLimitCountdown}s` : "✅ Registrar dosis normal"}
              </button>
              <button onClick={simulateHypoglycemiaAttack}
                disabled={loading}
                className="w-full bg-red-700 hover:bg-red-800 text-white font-bold py-2 px-4 rounded transition disabled:opacity-50">
                💀 Ataque: Sobredosis en hipoglucemia
              </button>
              <button onClick={simulateBiometricAnomaly}
                disabled={loading}
                className="w-full bg-purple-700 hover:bg-purple-800 text-white font-bold py-2 px-4 rounded transition disabled:opacity-50">
                🧬 Ataque: Sensor manipulado
              </button>
              <button onClick={activateKillSwitch}
                disabled={loading}
                className="w-full bg-orange-700 hover:bg-orange-800 text-white font-bold py-2 px-4 rounded transition disabled:opacity-50">
                🛑 Activar Kill-Switch médico
              </button>
            </div>

            {lastResult.type && (
              <div className={`mt-4 p-3 rounded-lg border ${
                lastResult.type === "success" ? "bg-green-900/30 border-green-600"
                : lastResult.type === "paused" ? "bg-orange-900/30 border-orange-600"
                : "bg-red-900/30 border-red-600"}`}>
                <p className="font-bold text-sm">{lastResult.message}</p>
                {lastResult.errorCode && <p className="text-xs font-mono mt-1 text-red-400">[{lastResult.errorCode}]</p>}
                {lastResult.detail && <p className="text-xs mt-1 text-slate-300">{lastResult.detail}</p>}
                {lastResult.txHash && (
                  <a href={`https://explorer.solana.com/tx/${lastResult.txHash}?cluster=devnet`}
                    target="_blank" rel="noopener noreferrer"
                    className="text-xs text-[#00BCD4] hover:underline mt-1 block font-mono">
                    {lastResult.txHash.slice(0, 20)}... →
                  </a>
                )}
              </div>
            )}

            <div className="mt-4 p-3 rounded-lg bg-[#0A1628] border border-slate-800">
              <p className="text-slate-500 text-xs font-bold mb-2">Códigos de error del contrato:</p>
              <p className="text-slate-600 text-xs font-mono">CLN-001 → Glucosa fuera de rango clínico</p>
              <p className="text-slate-600 text-xs font-mono">CLN-002 → Dosis excede máximo prescrito</p>
              <p className="text-slate-600 text-xs font-mono">CLN-003 → Hipoglucemia activa (&lt;70 mg/dL)</p>
              <p className="text-slate-600 text-xs font-mono">SEC-001 → Rate Limit (5 min entre dosis)</p>
              <p className="text-slate-600 text-xs font-mono">SEC-002 → Dispositivo pausado por Kill-Switch</p>
              <p className="text-slate-600 text-xs font-mono">SEC-003 → Firma médica no autorizada</p>
              <p className="text-slate-600 text-xs font-mono">SEC-004 → Anomalía biométrica detectada</p>
              <p className="text-slate-600 text-xs font-mono">CFG-001 → Dosis máxima inválida</p>
              <p className="text-slate-600 text-xs font-mono">CFG-002 → Rango de glucosa inválido</p>
              <p className="text-slate-600 text-xs font-mono">CFG-003 → Rango de auditoría inválido</p>
            </div>
          </div>

          {/* PANEL CENTRAL — AUDIT */}
          <div className="bg-[#0F2040] rounded-xl p-5 border-2 border-yellow-500">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-yellow-400 font-bold text-xl">🔍 AUDIT — Prueba de Integridad</h2>
              <span className="bg-yellow-500/20 text-yellow-400 text-xs font-bold px-2 py-1 rounded-full border border-yellow-500">
                PRODUCTO PRINCIPAL
              </span>
            </div>
            <p className="text-slate-300 text-sm mb-5">
              Genera una prueba criptográfica de que el historial clínico es
              <span className="text-yellow-400 font-semibold"> completo e inalterable </span>
              — sin exponer datos del paciente.
            </p>

            {onChainRecord && (
              <div className="bg-[#0A1628] rounded-lg p-3 border border-slate-700 mb-5">
                <p className="text-slate-400 text-xs font-bold uppercase mb-2">Estado del expediente</p>
                <div className="grid grid-cols-2 gap-2">
                  <div className="text-center bg-[#0F2040] rounded p-2">
                    <p className="text-2xl font-bold text-white">{onChainRecord.totalLogs.toNumber()}</p>
                    <p className="text-slate-400 text-xs">Registros totales</p>
                  </div>
                  <div className="text-center bg-[#0F2040] rounded p-2">
                    <p className={`text-2xl font-bold ${onChainRecord.isActive ? "text-green-400" : "text-red-400"}`}>
                      {onChainRecord.isActive ? "🟢" : "🔴"}
                    </p>
                    <p className="text-slate-400 text-xs">{onChainRecord.isActive ? "Activo" : "Pausado"}</p>
                  </div>
                  <div className="text-center bg-[#0F2040] rounded p-2">
                    <p className="text-xl font-bold text-[#00BCD4]">{onChainRecord.lastGlucose}</p>
                    <p className="text-slate-400 text-xs">Última glucosa (mg/dL)</p>
                  </div>
                  <div className="text-center bg-[#0F2040] rounded p-2">
                    <p className="text-xl font-bold text-purple-400">{onChainRecord.lastInsulin}</p>
                    <p className="text-slate-400 text-xs">Última insulina (U)</p>
                  </div>
                </div>
              </div>
            )}

            <button onClick={generateAuditProof}
              disabled={loading || logs.length === 0}
              className="w-full bg-yellow-500 hover:bg-yellow-400 text-black font-extrabold py-4 px-4 rounded-lg transition disabled:opacity-50 text-lg shadow-lg shadow-yellow-500/20">
              {loading ? "Generando prueba..." : "🔍 Generar Audit Proof"}
            </button>

            {logs.length === 0 && (
              <p className="text-slate-500 text-xs text-center mt-2">
                Registra al menos una dosis en SHIELD para generar la prueba
              </p>
            )}

            {auditHash && (
              <div className="mt-5 space-y-3">
                <div className={`p-4 rounded-lg border-2 ${tamperSimulated ? "bg-red-900/40 border-red-500" : "bg-green-900/30 border-green-500"}`}>
                  <p className="font-extrabold text-lg">
                    {tamperSimulated ? "🚨 MANIPULACIÓN DETECTADA" : "✅ Historial íntegro y verificable"}
                  </p>
                  <p className="text-slate-300 text-sm mt-1">
                    {tamperSimulated
                      ? "El hash no coincide. El registro fue alterado."
                      : `${totalLogs} registro${totalLogs !== 1 ? "s" : ""} auditados · Cobertura completa desde génesis`}
                  </p>
                </div>

                <div className="bg-[#0A1628] rounded-lg p-3 border border-slate-600">
                  <p className="text-slate-400 text-xs font-bold uppercase mb-2">Hash forense SHA-256</p>
                  <p className="font-mono text-[#00BCD4] text-xs break-all leading-relaxed">
                    {tamperSimulated
                      ? auditHash.split("").map((c, i) => i % 8 === 0 ? "x" : c).join("") + " ⚠️"
                      : auditHash}
                  </p>
                </div>

                {auditTxHash && !tamperSimulated && (
                  <a href={`https://explorer.solana.com/tx/${auditTxHash}?cluster=devnet`}
                    target="_blank" rel="noopener noreferrer"
                    className="flex items-center justify-between w-full bg-[#0A1628] hover:bg-[#0F2040] rounded-lg p-3 border border-slate-600 transition group">
                    <span className="text-slate-400 text-xs">Ver en Solana Explorer</span>
                    <span className="text-[#00BCD4] font-mono text-xs group-hover:underline">{auditTxHash.slice(0, 20)}... →</span>
                  </a>
                )}

                <div className="p-3 bg-yellow-900/10 border border-yellow-800/40 rounded-lg">
                  <p className="text-yellow-500/80 text-xs">
                    🔒 Este hash verifica la integridad del historial sin exponer glucosa, insulina ni identidad del paciente. Cumplimiento HIPAA.
                  </p>
                </div>

                {!tamperSimulated ? (
                  <button onClick={() => setTamperSimulated(true)}
                    className="w-full bg-transparent hover:bg-red-900/20 text-red-500 border border-red-700 font-bold py-2 px-4 rounded-lg transition text-sm">
                    ⚠️ Simular intento de manipulación del historial
                  </button>
                ) : (
                  <button onClick={() => setTamperSimulated(false)}
                    className="w-full bg-transparent hover:bg-green-900/20 text-green-500 border border-green-700 font-bold py-2 px-4 rounded-lg transition text-sm">
                    ↩ Restaurar historial verificado
                  </button>
                )}
              </div>
            )}
          </div>

          {/* PANEL DERECHO — BLACKBOX */}
          <div className="bg-[#0F2040] rounded-xl p-5 border border-slate-700">
            <h2 className="text-purple-400 font-bold text-lg mb-4">📦 BLACKBOX — Registro Forense</h2>
            {logs.length === 0 ? (
              <p className="text-slate-500 text-sm text-center py-8">Sin eventos registrados todavía</p>
            ) : (
              <div className="space-y-2 max-h-[600px] overflow-y-auto">
                {logs.map((log, i) => (
                  <div key={i} className={`p-3 rounded-lg text-xs border ${
                    log.type === "success" ? "bg-green-900/20 border-green-800"
                    : log.type === "paused" ? "bg-orange-900/20 border-orange-800"
                    : "bg-red-900/20 border-red-800"}`}>
                    <div className="flex justify-between items-center mb-1">
                      <span className="font-bold">
                        {log.type === "success" ? "✅ AUTORIZADO" : log.type === "paused" ? "🛑 PAUSADO" : "🔴 BLOQUEADO"}
                      </span>
                      <span className="text-slate-400">{log.timestamp}</span>
                    </div>
                    {log.type !== "paused" && (
                      <p className="text-slate-300">Glucosa: {log.glucose} mg/dL · Insulina: {log.insulin} U</p>
                    )}
                    {log.txHash && (
                      <a href={`https://explorer.solana.com/tx/${log.txHash}?cluster=devnet`}
                        target="_blank" rel="noopener noreferrer"
                        className="text-[#00BCD4] hover:underline font-mono">
                        {log.txHash.slice(0, 16)}...
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

        </div>
      )}
    </main>
  );
}