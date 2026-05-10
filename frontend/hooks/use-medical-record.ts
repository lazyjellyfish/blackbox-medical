"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BlackboxError } from "@/services/errors";
import {
  activateKillSwitch,
  fetchMedicalRecord,
  generateAuditProof,
  initializeRecord,
  logVitals,
  simulateBiometricAnomaly,
  simulateHypoglycemiaAttack,
  toMedicalRecordView,
  type LogVitalsInput,
} from "@/services/medical-record";
import { useAnchorProgram } from "./use-anchor-program";

const RECORD_QUERY_KEY = ["medical-record"] as const;

/**
 * Wrapper común para todas las mutations: convierte cualquier error
 * (Anchor, red, etc.) en un BlackboxError tipado.
 *
 * Sin esto, los components tendrían que llamar parseAnchorError ellos mismos.
 */
async function withBlackboxError<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    throw BlackboxError.from(err);
  }
}

// ===================================================================
// Query: lectura del expediente
// ===================================================================

/**
 * Lee la cuenta on-chain MedicalRecord para el paciente actual.
 * Devuelve la "view" amigable (totalLogs como number, hash como hex).
 *
 * - data: MedicalRecordView | null (null si el expediente aún no existe)
 * - isLoading: true mientras carga la primera vez
 * - refetch(): re-leer manualmente (también se llama solo tras cada mutation)
 */
export function useMedicalRecord() {
  const { program, pda, isReady } = useAnchorProgram();

  return useQuery({
    queryKey: [...RECORD_QUERY_KEY, pda.toBase58()],
    queryFn: async () => {
      if (!program) return null;
      const account = await fetchMedicalRecord(program, pda);
      return account ? toMedicalRecordView(account) : null;
    },
    enabled: isReady,
    staleTime: 1000 * 5, // 5s: la cadena es lenta, no la spammees.
  });
}

// ===================================================================
// Mutations
// ===================================================================

/** Inicializa el expediente del paciente (solo una vez). */
export function useInitializeRecord() {
  const { provider, actors } = useAnchorProgram();
  const qc = useQueryClient();

  return useMutation({
    mutationFn: () =>
      withBlackboxError(() => {
        if (!provider) throw new Error("Wallet no conectada");
        return initializeRecord(provider, actors);
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: RECORD_QUERY_KEY });
    },
  });
}

/** Registra un par (glucosa, insulina) en el expediente. */
export function useLogVitals() {
  const { provider, pda, actors } = useAnchorProgram();
  const qc = useQueryClient();

  return useMutation({
    mutationFn: (input: LogVitalsInput) =>
      withBlackboxError(() => {
        if (!provider) throw new Error("Wallet no conectada");
        return logVitals(provider, pda, actors, input);
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: RECORD_QUERY_KEY });
    },
  });
}

/** Activa el Kill-Switch médico (pausa el dispositivo on-chain). */
export function useActivateKillSwitch() {
  const { provider, pda, actors } = useAnchorProgram();
  const qc = useQueryClient();

  return useMutation({
    mutationFn: () =>
      withBlackboxError(() => {
        if (!provider) throw new Error("Wallet no conectada");
        return activateKillSwitch(provider, pda, actors);
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: RECORD_QUERY_KEY });
    },
  });
}

/** Genera la prueba criptográfica de auditoría (audit proof) on-chain. */
export function useGenerateAuditProof() {
  const { provider, pda, actors } = useAnchorProgram();

  return useMutation({
    mutationFn: () =>
      withBlackboxError(() => {
        if (!provider) throw new Error("Wallet no conectada");
        return generateAuditProof(provider, pda, actors);
      }),
  });
}

/** Atajo: simula un ataque de hipoglucemia (espera bloqueo CLN-003). */
export function useSimulateHypoglycemiaAttack() {
  const { provider, pda, actors } = useAnchorProgram();
  const qc = useQueryClient();

  return useMutation({
    mutationFn: () =>
      withBlackboxError(() => {
        if (!provider) throw new Error("Wallet no conectada");
        return simulateHypoglycemiaAttack(provider, pda, actors);
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: RECORD_QUERY_KEY }),
  });
}

/** Atajo: simula manipulación biométrica (espera bloqueo SEC-004). */
export function useSimulateBiometricAnomaly() {
  const { provider, pda, actors } = useAnchorProgram();
  const qc = useQueryClient();

  return useMutation({
    mutationFn: () =>
      withBlackboxError(() => {
        if (!provider) throw new Error("Wallet no conectada");
        return simulateBiometricAnomaly(provider, pda, actors);
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: RECORD_QUERY_KEY }),
  });
}
