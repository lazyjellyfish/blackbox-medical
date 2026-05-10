import { z } from "zod";

/**
 * Tipo de evento para el feed forense local (BLACKBOX panel).
 */
export const logEntryTypeSchema = z.enum(["success", "blocked", "paused"]);

/**
 * Resultado de la última acción mostrada en la UI.
 */
export const lastResultTypeSchema = z.enum(["success", "blocked", "paused"]);

/**
 * Una entrada del log forense local.
 */
export const logEntrySchema = z.object({
  type: logEntryTypeSchema,
  glucose: z.number(),
  insulin: z.number(),
  errorCode: z.string().optional(),
  errorDetail: z.string().optional(),
  txHash: z.string().optional(),
  timestamp: z.string(),
});

/**
 * Input validado para registrar un signo vital.
 *
 * Estos rangos son límites de UI (lo que permite el input HTML).
 * Los rangos clínicos reales los enforza el contrato Solana, que devuelve
 * CLN-001/CLN-002/CLN-003 si se violan.
 */
export const logVitalsInputSchema = z.object({
  glucose: z.number().int().min(20).max(600),
  insulin: z.number().int().min(1).max(100),
  /** Etiqueta opcional para marcar simulaciones de ataque en el log. */
  attackLabel: z.string().optional(),
});

export type LogEntryType = z.infer<typeof logEntryTypeSchema>;
export type LastResultType = z.infer<typeof lastResultTypeSchema>;
export type LogEntry = z.infer<typeof logEntrySchema>;
export type LogVitalsInput = z.infer<typeof logVitalsInputSchema>;
