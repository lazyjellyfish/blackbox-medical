import type { BN } from "@coral-xyz/anchor";
import type { PublicKey } from "@solana/web3.js";

/**
 * Forma cruda de la cuenta MedicalRecord on-chain, tal como la deserializa Anchor.
 * Sincronizada con el IDL del programa BlackBox M1.
 */
export interface MedicalRecordAccount {
  totalLogs: BN;
  lastEventHash: string | Buffer;
  lastGlucose: number;
  lastInsulin: number;
  isActive: boolean;
}

/**
 * Versión "amigable" de MedicalRecordAccount: BN ya convertido a number,
 * hash a hex string. Esto es lo que la UI debe consumir, no el raw account.
 */
export interface MedicalRecordView {
  totalLogs: number;
  lastEventHashHex: string;
  lastGlucose: number;
  lastInsulin: number;
  isActive: boolean;
}

/**
 * Resultado base de cualquier operación de escritura contra el contrato.
 */
export interface OperationResult {
  txHash: string;
  pda: PublicKey;
}

/**
 * Resultado específico de logVitals: incluye los valores que se registraron
 * y el attackLabel (si fue una simulación).
 */
export interface LogVitalsResult extends OperationResult {
  glucose: number;
  insulin: number;
  attackLabel?: string;
}

/**
 * Resultado de generateAuditProof: incluye la "vista" del expediente
 * en el momento de la prueba.
 */
export interface AuditProofResult extends OperationResult {
  view: MedicalRecordView;
}
