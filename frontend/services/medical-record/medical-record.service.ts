import * as anchor from "@coral-xyz/anchor";
import { type AnchorProvider, type Program } from "@coral-xyz/anchor";
import type { PublicKey } from "@solana/web3.js";
import { connection, getMedicalRecordPDA, getProgram } from "@/lib/anchor";
import { logVitalsInputSchema, type LogVitalsInput } from "./schema";
import type {
  ActorKeypairs,
  AuditProofResult,
  LogVitalsResult,
  MedicalRecordAccount,
  MedicalRecordView,
  OperationResult,
} from "./types";

// ===================================================================
// Constantes del dominio
// ===================================================================

/** Segundos que el contrato exige entre dosis (rate limit). */
export const RATE_LIMIT_SECS = 300;

/** Parámetros por defecto para inicializar un expediente. */
export const DEFAULT_INIT_PARAMS = {
  maxDose: 30,
  minGlucose: 20,
  maxGlucose: 180,
} as const;

// ===================================================================
// Provider builder
// ===================================================================

/**
 * Construye un AnchorProvider a partir de la wallet del navegador.
 * Lanza si la wallet no está conectada.
 */
export function buildProvider(
  anchorWallet: anchor.Wallet | undefined
): AnchorProvider {
  if (!anchorWallet) {
    throw new Error("Wallet no conectada");
  }
  return new anchor.AnchorProvider(connection, anchorWallet, {
    commitment: "confirmed",
  });
}

// ===================================================================
// Lectores (queries puras)
// ===================================================================

/**
 * Lee la cuenta MedicalRecord on-chain.
 * Devuelve null si la cuenta no existe (expediente no inicializado).
 */
export async function fetchMedicalRecord(
  program: Program,
  recordPda: PublicKey
): Promise<MedicalRecordAccount | null> {
  try {
    const account = await (
      program.account as unknown as {
        medicalRecord: { fetch: (p: PublicKey) => Promise<MedicalRecordAccount> };
      }
    ).medicalRecord.fetch(recordPda);
    return account;
  } catch {
    // Cuenta no existe o no se pudo deserializar.
    return null;
  }
}

/**
 * Convierte la cuenta cruda en una vista amigable para la UI:
 *  - BN → number
 *  - Buffer → hex string
 */
export function toMedicalRecordView(
  account: MedicalRecordAccount
): MedicalRecordView {
  const hashHex =
    typeof account.lastEventHash === "string"
      ? account.lastEventHash
      : Buffer.from(account.lastEventHash).toString("hex");

  return {
    totalLogs: account.totalLogs.toNumber(),
    lastEventHashHex: hashHex,
    lastGlucose: account.lastGlucose,
    lastInsulin: account.lastInsulin,
    isActive: account.isActive,
  };
}

// ===================================================================
// Escritores (mutations)
// ===================================================================

/**
 * Inicializa la cuenta MedicalRecord para un paciente.
 * Solo debe llamarse una vez por paciente.
 *
 * Usa los keypairs efímeros como patient/doctor/imdDevice y la wallet
 * conectada como aseguradora (paga la cuenta).
 */
export async function initializeRecord(
  provider: AnchorProvider,
  actors: ActorKeypairs
): Promise<OperationResult> {
  const program = getProgram(provider);
  const recordPda = getMedicalRecordPDA(actors.patient.publicKey);

  const tx = await program.methods
    .initializeRecord(
      DEFAULT_INIT_PARAMS.maxDose,
      DEFAULT_INIT_PARAMS.minGlucose,
      DEFAULT_INIT_PARAMS.maxGlucose,
      actors.imdDevice.publicKey
    )
    .accounts({
      medicalRecord: recordPda,
      aseguradora: provider.wallet.publicKey,
      patient: actors.patient.publicKey,
      doctor: actors.doctor.publicKey,
      systemProgram: anchor.web3.SystemProgram.programId,
    })
    .signers([actors.doctor, actors.patient])
    .rpc({ skipPreflight: true });

  return { txHash: tx, pda: recordPda };
}

/**
 * Registra un par (glucosa, insulina) en el expediente.
 * Lanza si el contrato detecta una violación clínica/seguridad.
 */
export async function logVitals(
  provider: AnchorProvider,
  pda: PublicKey,
  actors: ActorKeypairs,
  input: LogVitalsInput
): Promise<LogVitalsResult> {
  const validated = logVitalsInputSchema.parse(input);
  const program = getProgram(provider);

  const tx = await program.methods
    .logVitals(validated.glucose, validated.insulin)
    .accounts({
      medicalRecord: pda,
      patient: actors.patient.publicKey,
      imdDevice: actors.imdDevice.publicKey,
    })
    .signers([actors.imdDevice])
    .rpc({ skipPreflight: true });

  return {
    txHash: tx,
    pda,
    glucose: validated.glucose,
    insulin: validated.insulin,
    attackLabel: validated.attackLabel,
  };
}

/**
 * Activa el Kill-Switch médico: pausa el dispositivo on-chain.
 * Solo el doctor autorizado puede pausarlo.
 */
export async function activateKillSwitch(
  provider: AnchorProvider,
  pda: PublicKey,
  actors: ActorKeypairs
): Promise<OperationResult> {
  const program = getProgram(provider);

  const tx = await program.methods
    .emergencyPause()
    .accounts({
      medicalRecord: pda,
      doctor: actors.doctor.publicKey,
    })
    .signers([actors.doctor])
    .rpc({ skipPreflight: true });

  return { txHash: tx, pda };
}

/**
 * Genera la prueba criptográfica de auditoría (audit proof) on-chain.
 * Lee primero la cuenta para conocer totalLogs, luego invoca el contrato.
 */
export async function generateAuditProof(
  provider: AnchorProvider,
  pda: PublicKey,
  actors: ActorKeypairs
): Promise<AuditProofResult> {
  const program = getProgram(provider);
  const account = await fetchMedicalRecord(program, pda);

  if (!account) {
    throw new Error("Expediente no inicializado");
  }

  const view = toMedicalRecordView(account);

  const tx = await program.methods
    .generateAuditProof(new anchor.BN(0), account.totalLogs)
    .accounts({
      medicalRecord: pda,
      auditor: actors.auditor.publicKey,
    })
    .signers([actors.auditor])
    .rpc({ skipPreflight: true });

  return { txHash: tx, pda, view };
}

// ===================================================================
// Atajos de simulación (para demos / pruebas de penetración)
// ===================================================================

/**
 * Simula un ataque de hipoglucemia (glucosa baja + dosis alta).
 * Espera que el contrato lo bloquee con CLN-003.
 */
export function simulateHypoglycemiaAttack(
  provider: AnchorProvider,
  pda: PublicKey,
  actors: ActorKeypairs
): Promise<LogVitalsResult> {
  return logVitals(provider, pda, actors, {
    glucose: 50,
    insulin: 30,
    attackLabel: "Sobredosis en hipoglucemia",
  });
}

/**
 * Simula un ataque de manipulación biométrica (delta de glucosa imposible).
 * Espera que el contrato lo bloquee con SEC-004.
 */
export function simulateBiometricAnomaly(
  provider: AnchorProvider,
  pda: PublicKey,
  actors: ActorKeypairs
): Promise<LogVitalsResult> {
  return logVitals(provider, pda, actors, {
    glucose: 175,
    insulin: 10,
    attackLabel: "Sensor manipulado",
  });
}
