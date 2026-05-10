/**
 * Barrel principal de la capa de servicios.
 *
 * Importa todo desde aquí cuando necesites varias piezas:
 *   import { logVitals, parseAnchorError, BlackboxError } from "@/services";
 *
 * Importa de submódulos cuando solo necesitas uno (mejor tree-shaking):
 *   import { useLogVitals } from "@/hooks/use-medical-record";
 */
export * from "./errors";
export * from "./medical-record";
