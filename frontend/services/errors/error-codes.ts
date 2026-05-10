/**
 * Catálogo de errores del programa BlackBox M1 en Solana.
 * Sincronizado con el IDL del contrato Anchor.
 *
 * Convención de códigos:
 *  - CLN-xxx → errores clínicos (valores fuera de rango, contraindicaciones)
 *  - SEC-xxx → errores de seguridad (rate limit, kill-switch, firma, biométrica)
 *  - CFG-xxx → errores de configuración (rangos inválidos en init)
 *  - REJECT  → transacción rechazada por el usuario en Phantom
 *  - ERROR   → fallback genérico (no clasificable)
 */

export type ErrorCode =
  | "CLN-001"
  | "CLN-002"
  | "CLN-003"
  | "SEC-001"
  | "SEC-002"
  | "SEC-003"
  | "SEC-004"
  | "CFG-001"
  | "CFG-002"
  | "CFG-003"
  | "REJECT"
  | "ERROR";

export interface ErrorInfo {
  code: ErrorCode;
  detail: string;
}

/**
 * Mapeo: nombre del error en el IDL de Anchor → código + detalle legible.
 */
export const ANCHOR_ERROR_MAP: Record<string, ErrorInfo> = {
  HypoglycemiaContraindication: {
    code: "CLN-003",
    detail: "Insulina bloqueada: glucosa < 70 mg/dL (hipoglucemia activa)",
  },
  ExceedsPatientMaxDose: {
    code: "CLN-002",
    detail: "Dosis excede el límite prescrito por el médico",
  },
  GlucoseOutOfRange: {
    code: "CLN-001",
    detail: "Glucosa fuera del rango clínico del paciente (20–180 mg/dL)",
  },
  BiometricAnomaly: {
    code: "SEC-004",
    detail: "Anomalía biométrica: delta de glucosa fisiológicamente imposible",
  },
  DevicePaused: {
    code: "SEC-002",
    detail: "Dispositivo pausado por Kill-Switch médico",
  },
  UnauthorizedDoctor: {
    code: "SEC-003",
    detail: "Firma médica no autorizada para este expediente",
  },
  RateLimitExceeded: {
    code: "SEC-001",
    detail: "Rate Limit: deben pasar 5 minutos entre registros de dosis",
  },
  InvalidDoseRange: {
    code: "CFG-001",
    detail: "Dosis máxima inválida: debe estar entre 1 y 100 U",
  },
  InvalidGlucoseRange: {
    code: "CFG-002",
    detail: "Rango de glucosa inválido",
  },
  InvalidAuditRange: {
    code: "CFG-003",
    detail: "Rango de auditoría inválido",
  },
};

/**
 * Mapeo: código numérico custom de Anchor → ErrorInfo.
 * Los custom errors de Anchor empiezan en 6000 y siguen el orden del IDL.
 */
export const ANCHOR_NUM_MAP: Record<number, ErrorInfo> = {
  6000: ANCHOR_ERROR_MAP.GlucoseOutOfRange,
  6001: ANCHOR_ERROR_MAP.ExceedsPatientMaxDose,
  6002: ANCHOR_ERROR_MAP.HypoglycemiaContraindication,
  6003: ANCHOR_ERROR_MAP.RateLimitExceeded,
  6004: ANCHOR_ERROR_MAP.DevicePaused,
  6005: ANCHOR_ERROR_MAP.UnauthorizedDoctor,
  6006: ANCHOR_ERROR_MAP.BiometricAnomaly,
  6007: ANCHOR_ERROR_MAP.InvalidDoseRange,
  6008: ANCHOR_ERROR_MAP.InvalidGlucoseRange,
  6009: ANCHOR_ERROR_MAP.InvalidAuditRange,
};

/**
 * Catálogo plano para mostrar la leyenda completa de códigos en la UI.
 * (Reemplaza el bloque hardcoded que estaba en page.tsx).
 */
export const ERROR_CODE_LEGEND: ReadonlyArray<{ code: ErrorCode; label: string }> = [
  { code: "CLN-001", label: "Glucosa fuera de rango clínico" },
  { code: "CLN-002", label: "Dosis excede máximo prescrito" },
  { code: "CLN-003", label: "Hipoglucemia activa (<70 mg/dL)" },
  { code: "SEC-001", label: "Rate Limit (5 min entre dosis)" },
  { code: "SEC-002", label: "Dispositivo pausado por Kill-Switch" },
  { code: "SEC-003", label: "Firma médica no autorizada" },
  { code: "SEC-004", label: "Anomalía biométrica detectada" },
  { code: "CFG-001", label: "Dosis máxima inválida" },
  { code: "CFG-002", label: "Rango de glucosa inválido" },
  { code: "CFG-003", label: "Rango de auditoría inválido" },
];
