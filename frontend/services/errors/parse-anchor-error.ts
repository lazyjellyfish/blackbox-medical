import { AnchorError } from "@coral-xyz/anchor";
import { ANCHOR_ERROR_MAP, ANCHOR_NUM_MAP, type ErrorInfo } from "./error-codes";

/**
 * Convierte un error desconocido (Anchor, Solana, fetch, etc.) en un
 * ErrorInfo tipado que la UI puede consumir sin pensar.
 *
 * Cubre 4 fuentes que Anchor devuelve en distintas formas:
 *   1. InstructionError[1].Custom         (forma cruda del runtime)
 *   2. AnchorError nativo                 (instancia de la clase)
 *   3. SendTransactionError con logs      (parseo por nombre y por hex)
 *   4. InstructionError serializado JSON  (string)
 *
 * + casos especiales (rechazo del usuario en Phantom).
 */
export function parseAnchorError(err: unknown): ErrorInfo {
  // --- 1. InstructionError[1].Custom ---
  // Forma: { InstructionError: [0, { Custom: 6003 }] }
  const instrError = (err as { InstructionError?: unknown[] })?.InstructionError;
  if (Array.isArray(instrError)) {
    const inner = instrError[1] as { Custom?: number } | undefined;
    if (inner?.Custom !== undefined && ANCHOR_NUM_MAP[inner.Custom]) {
      return ANCHOR_NUM_MAP[inner.Custom];
    }
  }

  // --- 2. AnchorError nativo ---
  if (err instanceof AnchorError) {
    const name = err.error.errorCode.code;
    if (ANCHOR_ERROR_MAP[name]) return ANCHOR_ERROR_MAP[name];

    const num = err.error.errorCode.number;
    if (ANCHOR_NUM_MAP[num]) return ANCHOR_NUM_MAP[num];

    return { code: "ERROR", detail: err.error.errorMessage };
  }

  // --- 3. SendTransactionError con transactionLogs ---
  const txLogs: string =
    (err as { transactionLogs?: string[] })?.transactionLogs?.join(" ") ?? "";
  const message = err instanceof Error ? err.message : JSON.stringify(err);
  const raw = `${message} ${txLogs}`;

  // 3a. Match por nombre de error en logs
  for (const name of Object.keys(ANCHOR_ERROR_MAP)) {
    if (raw.includes(name)) return ANCHOR_ERROR_MAP[name];
  }

  // 3b. Match por hex code: "custom program error: 0x1773"
  const hexMatch = raw.match(/custom program error: 0x([0-9a-fA-F]+)/i);
  if (hexMatch) {
    const num = parseInt(hexMatch[1], 16);
    if (ANCHOR_NUM_MAP[num]) return ANCHOR_NUM_MAP[num];
  }

  // --- 4. InstructionError serializado como string JSON ---
  const instrStr = JSON.stringify(
    (err as { InstructionError?: unknown })?.InstructionError ?? ""
  );
  const customMatch = instrStr.match(/"Custom":(\d+)/);
  if (customMatch) {
    const num = parseInt(customMatch[1], 10);
    if (ANCHOR_NUM_MAP[num]) return ANCHOR_NUM_MAP[num];
  }

  // --- Casos especiales ---
  if (raw.includes("User rejected")) {
    return {
      code: "REJECT",
      detail: "Transacción rechazada por el usuario en Phantom",
    };
  }

  // --- Fallback genérico ---
  const cleanDetail = message
    .replace(/\[object Object\]/g, "")
    .replace(/Unknown action '\w*'\.?/g, "")
    .trim();

  // Si no extrajimos nada limpio, vamos a mostrar lo más útil posible:
  // primero los logs (si hay), luego el error stringifeado.
  let fallback = cleanDetail;
  if (!fallback && txLogs) fallback = txLogs.slice(0, 200);
  if (!fallback) fallback = String(err).slice(0, 200);
  if (!fallback || fallback === "[object Object]") {
    try {
      fallback = JSON.stringify(err).slice(0, 200);
    } catch {
      fallback = "Error sin mensaje (revisa la consola del navegador)";
    }
  }

  // Loguear siempre para debugging — la UI solo verá el detail limpio
  // pero el dev en la consola tiene el objeto completo.
  if (typeof window !== "undefined") {
    // eslint-disable-next-line no-console
    console.error("[BlackBox] error sin parsear:", err);
  }

  return {
    code: "ERROR",
    detail: fallback.slice(0, 200),
  };
}

/**
 * Error tipado que el service y los hooks lanzan cuando algo falla.
 * Permite hacer `error instanceof BlackboxError` en la UI y leer `error.info`.
 */
export class BlackboxError extends Error {
  public readonly info: ErrorInfo;

  constructor(info: ErrorInfo, options?: { cause?: unknown }) {
    super(info.detail, options);
    this.name = "BlackboxError";
    this.info = info;
  }

  static from(err: unknown): BlackboxError {
    if (err instanceof BlackboxError) return err;
    return new BlackboxError(parseAnchorError(err), { cause: err });
  }
}
