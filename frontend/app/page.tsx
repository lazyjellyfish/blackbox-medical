"use client";

import { useEffect, useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import {
  useActivateKillSwitch,
  useGenerateAuditProof,
  useInitializeRecord,
  useLogVitals,
  useMedicalRecord,
  useSimulateBiometricAnomaly,
  useSimulateHypoglycemiaAttack,
} from "@/hooks/use-medical-record";
import { BlackboxError, ERROR_CODE_LEGEND } from "@/services/errors";
import { RATE_LIMIT_SECS, type LogEntry } from "@/services/medical-record";

// ===================================================================
// Tipos locales (UI-only, no on-chain)
// ===================================================================

type LastResult = {
  type: "success" | "blocked" | "paused" | null;
  message: string;
  detail?: string;
  txHash?: string;
  errorCode?: string;
};

const EMPTY_RESULT: LastResult = { type: null, message: "" };

// ===================================================================
// Componente
// ===================================================================

export default function Home() {
  // -----------------------------------------------------------------
  // Wallet + capa de servicios
  // -----------------------------------------------------------------
  const { connected } = useWallet();
  const { data: record } = useMedicalRecord();

  const initializeMutation = useInitializeRecord();
  const logVitalsMutation = useLogVitals();
  const killSwitchMutation = useActivateKillSwitch();
  const auditProofMutation = useGenerateAuditProof();
  const hypoAttackMutation = useSimulateHypoglycemiaAttack();
  const biometricAttackMutation = useSimulateBiometricAnomaly();

  const isInitialized = !!record;
  const loading =
    initializeMutation.isPending ||
    logVitalsMutation.isPending ||
    killSwitchMutation.isPending ||
    auditProofMutation.isPending ||
    hypoAttackMutation.isPending ||
    biometricAttackMutation.isPending;

  // -----------------------------------------------------------------
  // Estado de UI
  // -----------------------------------------------------------------
  const [glucoseInput, setGlucoseInput] = useState("120");
  const [insulinInput, setInsulinInput] = useState("15");
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [lastResult, setLastResult] = useState<LastResult>(EMPTY_RESULT);
  const [auditHash, setAuditHash] = useState<string | null>(null);
  const [auditTxHash, setAuditTxHash] = useState<string | null>(null);
  const [tamperSimulated, setTamperSimulated] = useState(false);
  const [rateLimitCountdown, setRateLimitCountdown] = useState(0);
  const countdownRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    return () => {
      if (countdownRef.current) clearInterval(countdownRef.current);
    };
  }, []);

  function startRateLimitCountdown(seconds: number) {
    setRateLimitCountdown(seconds);
    if (countdownRef.current) clearInterval(countdownRef.current);
    countdownRef.current = setInterval(() => {
      setRateLimitCountdown((prev) => {
        if (prev <= 1) {
          if (countdownRef.current) clearInterval(countdownRef.current);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  }

  // -----------------------------------------------------------------
  // Helpers
  // -----------------------------------------------------------------
  function pushLog(entry: LogEntry) {
    setLogs((prev) => [entry, ...prev]);
  }

  function nowStamp() {
    return new Date().toLocaleTimeString();
  }

  function infoFrom(err: unknown) {
    return err instanceof BlackboxError
      ? err.info
      : { code: "ERROR" as const, detail: String(err) };
  }

  // -----------------------------------------------------------------
  // Handlers de acciones
  // -----------------------------------------------------------------
  function handleInitialize() {
    initializeMutation.mutate(undefined, {
      onSuccess: () => {
        setLastResult({
          type: "success",
          message: "✅ BlackBox M1 inicializada correctamente.",
        });
      },
      onError: (err) => {
        setLastResult({
          type: "blocked",
          message: "❌ Error: " + infoFrom(err).detail,
        });
      },
    });
  }

  function handleLogVitals(input: {
    glucose: number;
    insulin: number;
    attackLabel?: string;
  }) {
    if (!isInitialized) return;
    logVitalsMutation.mutate(input, {
      onSuccess: (result) => {
        pushLog({
          type: "success",
          glucose: result.glucose,
          insulin: result.insulin,
          txHash: result.txHash,
          timestamp: nowStamp(),
        });
        setLastResult({
          type: "success",
          message: "✅ Dosis autorizada y registrada",
          txHash: result.txHash,
        });
        setTamperSimulated(false);
        startRateLimitCountdown(RATE_LIMIT_SECS);
      },
      onError: (err) => {
        const info = infoFrom(err);

        if (info.code === "SEC-001") {
          const remaining =
            rateLimitCountdown > 0 ? rateLimitCountdown : RATE_LIMIT_SECS;
          setLastResult({
            type: "blocked",
            message: "🛡️ BLOQUEADO — Rate Limit activo",
            errorCode: "SEC-001",
            detail:
              "Deben pasar 5 minutos entre registros de dosis. Protección contra ataques de repetición.",
          });
          pushLog({
            type: "blocked",
            glucose: input.glucose,
            insulin: input.insulin,
            errorCode: "SEC-001",
            errorDetail: `Rate Limit — espera ${remaining}s`,
            timestamp: nowStamp(),
          });
          return;
        }

        pushLog({
          type: "blocked",
          glucose: input.glucose,
          insulin: input.insulin,
          errorCode: info.code,
          errorDetail: info.detail,
          timestamp: nowStamp(),
        });
        setLastResult({
          type: "blocked",
          message: input.attackLabel
            ? `🛡️ ${input.attackLabel} — BLOQUEADO`
            : "🛡️ ATAQUE BLOQUEADO",
          errorCode: info.code,
          detail: info.detail,
        });
      },
    });
  }

  function handleNormalDose() {
    handleLogVitals({
      glucose: parseInt(glucoseInput) || 120,
      insulin: parseInt(insulinInput) || 15,
    });
  }

  function handleHypoAttack() {
    hypoAttackMutation.mutate(undefined, {
      onSuccess: (result) => {
        pushLog({
          type: "success",
          glucose: result.glucose,
          insulin: result.insulin,
          txHash: result.txHash,
          timestamp: nowStamp(),
        });
      },
      onError: (err) => {
        const info = infoFrom(err);
        pushLog({
          type: "blocked",
          glucose: 50,
          insulin: 30,
          errorCode: info.code,
          errorDetail: info.detail,
          timestamp: nowStamp(),
        });
        setLastResult({
          type: "blocked",
          message: "🛡️ Sobredosis en hipoglucemia — BLOQUEADO",
          errorCode: info.code,
          detail: info.detail,
        });
      },
    });
  }

  function handleBiometricAttack() {
    biometricAttackMutation.mutate(undefined, {
      onSuccess: (result) => {
        pushLog({
          type: "success",
          glucose: result.glucose,
          insulin: result.insulin,
          txHash: result.txHash,
          timestamp: nowStamp(),
        });
      },
      onError: (err) => {
        const info = infoFrom(err);
        pushLog({
          type: "blocked",
          glucose: 175,
          insulin: 10,
          errorCode: info.code,
          errorDetail: info.detail,
          timestamp: nowStamp(),
        });
        setLastResult({
          type: "blocked",
          message: "🛡️ Sensor manipulado — BLOQUEADO",
          errorCode: info.code,
          detail: info.detail,
        });
      },
    });
  }

  function handleKillSwitch() {
    killSwitchMutation.mutate(undefined, {
      onSuccess: (result) => {
        pushLog({
          type: "paused",
          glucose: 0,
          insulin: 0,
          txHash: result.txHash,
          timestamp: nowStamp(),
        });
        setLastResult({
          type: "paused",
          message: "🛑 Kill-Switch activado. Dispositivo pausado.",
          txHash: result.txHash,
        });
      },
      onError: (err) => {
        const info = infoFrom(err);
        setLastResult({
          type: "blocked",
          message: "❌ Error Kill-Switch",
          errorCode: info.code,
          detail: info.detail,
        });
      },
    });
  }

  function handleAuditProof() {
    auditProofMutation.mutate(undefined, {
      onSuccess: (result) => {
        setAuditHash(result.view.lastEventHashHex);
        setAuditTxHash(result.txHash);
        setTamperSimulated(false);
      },
      onError: (err) => {
        setLastResult({
          type: "blocked",
          message: "Error generando prueba: " + infoFrom(err).detail,
        });
      },
    });
  }

  // ===================================================================
  // Render
  // ===================================================================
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
          <p className="text-slate-400 text-lg mb-4">
            Conecta tu wallet Phantom para activar BlackBox M1
          </p>
          <WalletMultiButton />
        </div>
      )}

      {connected && !isInitialized && (
        <div className="max-w-md mx-auto text-center py-20">
          <p className="text-slate-300 text-lg mb-6">
            Wallet conectada. Inicializa el expediente en Solana Devnet.
          </p>
          <button
            onClick={handleInitialize}
            disabled={loading}
            className="bg-green-600 hover:bg-green-700 text-white font-extrabold py-4 px-10 rounded-xl text-xl transition disabled:opacity-50 shadow-lg shadow-green-500/20"
          >
            {loading ? "⏳ Inicializando en Solana..." : "🚀 Inicializar BlackBox M1"}
          </button>
          {lastResult.type === "blocked" && (
            <p className="text-red-400 text-sm mt-4">{lastResult.message}</p>
          )}
        </div>
      )}

      {connected && isInitialized && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* ========== PANEL IZQUIERDO — SHIELD ========== */}
          <div className="bg-[#0F2040] rounded-xl p-5 border border-slate-700">
            <h2 className="text-[#00BCD4] font-bold text-lg mb-4">
              🛡️ SHIELD — Simulador IMD
            </h2>

            {rateLimitCountdown > 0 && (
              <div className="mb-4 p-3 bg-yellow-900/30 border border-yellow-700 rounded-lg">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-yellow-400 text-sm font-bold">
                      ⏳ Rate Limit: {rateLimitCountdown}s restantes
                    </p>
                    <p className="text-yellow-600 text-xs mt-1">
                      Protección contra ataques de repetición activa.
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      if (countdownRef.current) clearInterval(countdownRef.current);
                      setRateLimitCountdown(0);
                    }}
                    className="ml-3 bg-yellow-500/20 hover:bg-yellow-500/40 text-yellow-300 border border-yellow-600 text-xs font-bold px-3 py-1 rounded transition"
                  >
                    ⚠ Skip (demo)
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-3 mb-5">
              <div>
                <label className="text-slate-400 text-sm">Glucosa (mg/dL)</label>
                <input
                  type="number"
                  value={glucoseInput}
                  onChange={(e) => setGlucoseInput(e.target.value)}
                  onFocus={(e) => e.target.select()}
                  className="w-full bg-[#0A1628] border border-slate-600 rounded px-3 py-2 mt-1 text-white"
                  min="20"
                  max="600"
                />
              </div>
              <div>
                <label className="text-slate-400 text-sm">Insulina (U)</label>
                <input
                  type="number"
                  value={insulinInput}
                  onChange={(e) => setInsulinInput(e.target.value)}
                  onFocus={(e) => e.target.select()}
                  className="w-full bg-[#0A1628] border border-slate-600 rounded px-3 py-2 mt-1 text-white"
                  min="1"
                  max="100"
                />
              </div>
            </div>

            <div className="space-y-2">
              <button
                onClick={handleNormalDose}
                disabled={loading || rateLimitCountdown > 0}
                className="w-full bg-[#00BCD4] hover:bg-[#00838F] text-white font-bold py-2 px-4 rounded transition disabled:opacity-50"
              >
                {loading
                  ? "Procesando..."
                  : rateLimitCountdown > 0
                  ? `⏳ Espera ${rateLimitCountdown}s`
                  : "✅ Registrar dosis normal"}
              </button>
              <button
                onClick={handleHypoAttack}
                disabled={loading}
                className="w-full bg-red-700 hover:bg-red-800 text-white font-bold py-2 px-4 rounded transition disabled:opacity-50"
              >
                💀 Ataque: Sobredosis en hipoglucemia
              </button>
              <button
                onClick={handleBiometricAttack}
                disabled={loading}
                className="w-full bg-purple-700 hover:bg-purple-800 text-white font-bold py-2 px-4 rounded transition disabled:opacity-50"
              >
                🧬 Ataque: Sensor manipulado
              </button>
              <button
                onClick={handleKillSwitch}
                disabled={loading}
                className="w-full bg-orange-700 hover:bg-orange-800 text-white font-bold py-2 px-4 rounded transition disabled:opacity-50"
              >
                🛑 Activar Kill-Switch médico
              </button>
            </div>

            {lastResult.type && (
              <div
                className={`mt-4 p-3 rounded-lg border ${
                  lastResult.type === "success"
                    ? "bg-green-900/30 border-green-600"
                    : lastResult.type === "paused"
                    ? "bg-orange-900/30 border-orange-600"
                    : "bg-red-900/30 border-red-600"
                }`}
              >
                <p className="font-bold text-sm">{lastResult.message}</p>
                {lastResult.errorCode && (
                  <p className="text-xs font-mono mt-1 text-red-400">
                    [{lastResult.errorCode}]
                  </p>
                )}
                {lastResult.detail && (
                  <p className="text-xs mt-1 text-slate-300">{lastResult.detail}</p>
                )}
                {lastResult.txHash && (
                  <a
                    href={`https://explorer.solana.com/tx/${lastResult.txHash}?cluster=devnet`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-[#00BCD4] hover:underline mt-1 block font-mono"
                  >
                    {lastResult.txHash.slice(0, 20)}... ↗
                  </a>
                )}
              </div>
            )}

            <div className="mt-4 p-3 rounded-lg bg-[#0A1628] border border-slate-800">
              <p className="text-slate-500 text-xs font-bold mb-2">
                Códigos de error del contrato:
              </p>
              {ERROR_CODE_LEGEND.map(({ code, label }) => (
                <p key={code} className="text-slate-600 text-xs font-mono">
                  {code} → {label}
                </p>
              ))}
            </div>
          </div>

          {/* ========== PANEL CENTRAL — AUDIT ========== */}
          <div className="bg-[#0F2040] rounded-xl p-5 border-2 border-yellow-500">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-yellow-400 font-bold text-xl">
                🔍 AUDIT — Prueba de Integridad
              </h2>
              <span className="bg-yellow-500/20 text-yellow-400 text-xs font-bold px-2 py-1 rounded-full border border-yellow-500">
                PRODUCTO PRINCIPAL
              </span>
            </div>
            <p className="text-slate-300 text-sm mb-5">
              Genera una prueba criptográfica de que el historial clínico es{" "}
              <span className="text-yellow-400 font-semibold">
                completo e inalterable
              </span>{" "}
              — sin exponer datos del paciente.
            </p>

            {record && (
              <div className="bg-[#0A1628] rounded-lg p-3 border border-slate-700 mb-5">
                <p className="text-slate-400 text-xs font-bold uppercase mb-2">
                  Estado del expediente
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <div className="text-center bg-[#0F2040] rounded p-2">
                    <p className="text-2xl font-bold text-white">
                      {record.totalLogs}
                    </p>
                    <p className="text-slate-400 text-xs">Registros totales</p>
                  </div>
                  <div className="text-center bg-[#0F2040] rounded p-2">
                    <p
                      className={`text-2xl font-bold ${
                        record.isActive ? "text-green-400" : "text-red-400"
                      }`}
                    >
                      {record.isActive ? "🟢" : "🛑"}
                    </p>
                    <p className="text-slate-400 text-xs">
                      {record.isActive ? "Activo" : "Pausado"}
                    </p>
                  </div>
                  <div className="text-center bg-[#0F2040] rounded p-2">
                    <p className="text-xl font-bold text-[#00BCD4]">
                      {record.lastGlucose}
                    </p>
                    <p className="text-slate-400 text-xs">Última glucosa (mg/dL)</p>
                  </div>
                  <div className="text-center bg-[#0F2040] rounded p-2">
                    <p className="text-xl font-bold text-purple-400">
                      {record.lastInsulin}
                    </p>
                    <p className="text-slate-400 text-xs">Última insulina (U)</p>
                  </div>
                </div>
              </div>
            )}

            <button
              onClick={handleAuditProof}
              disabled={loading || logs.length === 0}
              className="w-full bg-yellow-500 hover:bg-yellow-400 text-black font-extrabold py-4 px-4 rounded-lg transition disabled:opacity-50 text-lg shadow-lg shadow-yellow-500/20"
            >
              {loading ? "Generando prueba..." : "🔍 Generar Audit Proof"}
            </button>

            {logs.length === 0 && (
              <p className="text-slate-500 text-xs text-center mt-2">
                Registra al menos una dosis en SHIELD para generar la prueba
              </p>
            )}

            {auditHash && (
              <div className="mt-5 space-y-3">
                <div
                  className={`p-4 rounded-lg border-2 ${
                    tamperSimulated
                      ? "bg-red-900/40 border-red-500"
                      : "bg-green-900/30 border-green-500"
                  }`}
                >
                  <p className="font-extrabold text-lg">
                    {tamperSimulated
                      ? "🚨 MANIPULACIÓN DETECTADA"
                      : "✅ Historial íntegro y verificable"}
                  </p>
                  <p className="text-slate-300 text-sm mt-1">
                    {tamperSimulated
                      ? "El hash no coincide. El registro fue alterado."
                      : `${record?.totalLogs ?? 0} registro${
                          record?.totalLogs !== 1 ? "s" : ""
                        } auditados · Cobertura completa desde génesis`}
                  </p>
                </div>

                <div className="bg-[#0A1628] rounded-lg p-3 border border-slate-600">
                  <p className="text-slate-400 text-xs font-bold uppercase mb-2">
                    Hash forense SHA-256
                  </p>
                  <p className="font-mono text-[#00BCD4] text-xs break-all leading-relaxed">
                    {tamperSimulated
                      ? auditHash
                          .split("")
                          .map((c, i) => (i % 8 === 0 ? "x" : c))
                          .join("") + " ⚠"
                      : auditHash}
                  </p>
                </div>

                {auditTxHash && !tamperSimulated && (
                  <a
                    href={`https://explorer.solana.com/tx/${auditTxHash}?cluster=devnet`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between w-full bg-[#0A1628] hover:bg-[#0F2040] rounded-lg p-3 border border-slate-600 transition group"
                  >
                    <span className="text-slate-400 text-xs">
                      Ver en Solana Explorer
                    </span>
                    <span className="text-[#00BCD4] font-mono text-xs group-hover:underline">
                      {auditTxHash.slice(0, 20)}... ↗
                    </span>
                  </a>
                )}

                <div className="p-3 bg-yellow-900/10 border border-yellow-800/40 rounded-lg">
                  <p className="text-yellow-500/80 text-xs">
                    🔐 Este hash verifica la integridad del historial sin exponer
                    glucosa, insulina ni identidad del paciente. Cumplimiento HIPAA.
                  </p>
                </div>

                {!tamperSimulated ? (
                  <button
                    onClick={() => setTamperSimulated(true)}
                    className="w-full bg-transparent hover:bg-red-900/20 text-red-500 border border-red-700 font-bold py-2 px-4 rounded-lg transition text-sm"
                  >
                    ⚠ Simular intento de manipulación del historial
                  </button>
                ) : (
                  <button
                    onClick={() => setTamperSimulated(false)}
                    className="w-full bg-transparent hover:bg-green-900/20 text-green-500 border border-green-700 font-bold py-2 px-4 rounded-lg transition text-sm"
                  >
                    ↻ Restaurar historial verificado
                  </button>
                )}
              </div>
            )}
          </div>

          {/* ========== PANEL DERECHO — BLACKBOX ========== */}
          <div className="bg-[#0F2040] rounded-xl p-5 border border-slate-700">
            <h2 className="text-purple-400 font-bold text-lg mb-4">
              📦 BLACKBOX — Registro Forense
            </h2>
            {logs.length === 0 ? (
              <p className="text-slate-500 text-sm text-center py-8">
                Sin eventos registrados todavía
              </p>
            ) : (
              <div className="space-y-2 max-h-[600px] overflow-y-auto">
                {logs.map((log, i) => (
                  <div
                    key={i}
                    className={`p-3 rounded-lg text-xs border ${
                      log.type === "success"
                        ? "bg-green-900/20 border-green-800"
                        : log.type === "paused"
                        ? "bg-orange-900/20 border-orange-800"
                        : "bg-red-900/20 border-red-800"
                    }`}
                  >
                    <div className="flex justify-between items-center mb-1">
                      <span className="font-bold">
                        {log.type === "success"
                          ? "✅ AUTORIZADO"
                          : log.type === "paused"
                          ? "🛑 PAUSADO"
                          : "🛡️ BLOQUEADO"}
                      </span>
                      <span className="text-slate-400">{log.timestamp}</span>
                    </div>
                    {log.type !== "paused" && (
                      <p className="text-slate-300">
                        Glucosa: {log.glucose} mg/dL · Insulina: {log.insulin} U
                      </p>
                    )}
                    {log.txHash && (
                      <a
                        href={`https://explorer.solana.com/tx/${log.txHash}?cluster=devnet`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#00BCD4] hover:underline font-mono"
                      >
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
