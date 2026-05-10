import { Keypair } from "@solana/web3.js";

/**
 * Roles del sistema BlackBox M1.
 * Cada rol tiene su propio keypair que firma transacciones según su capacidad
 * (definida en el contrato Solana).
 */
export type ActorRole = "patient" | "doctor" | "imdDevice" | "auditor";

export type ActorKeypairs = Record<ActorRole, Keypair>;

/**
 * Genera un set fresco de keypairs para los 4 actores.
 * Solo úsalo si necesitas un set independiente (tests, multi-paciente, etc.).
 * Para el flujo normal de la app, usa `getSessionActors()`.
 */
export function generateActorKeypairs(): ActorKeypairs {
  return {
    patient: Keypair.generate(),
    doctor: Keypair.generate(),
    imdDevice: Keypair.generate(),
    auditor: Keypair.generate(),
  };
}

// ===================================================================
// Singleton de sesión
// ===================================================================
//
// Los hooks de React Query (useMedicalRecord, useInitializeRecord, etc.)
// se llaman cada uno por separado en el componente. Si cada hook tuviera
// su propio useRef(generateActorKeypairs()), TENDRÍAN KEYPAIRS DISTINTOS
// — y por tanto PDAs distintos. Eso rompía todo: el query leía un PDA y
// la mutation escribía en otro.
//
// Solución: un singleton a nivel de módulo. Todos los hooks que llamen
// `getSessionActors()` reciben las MISMAS instancias de Keypair durante
// toda la sesión del browser.
//
// En refresh de página el módulo se re-evalúa y se generan keypairs
// nuevos (mismo comportamiento que antes, pero ahora consistente entre
// hooks).
//
// Para producción: reemplaza esto por wallets reales / servicio HSM y
// elimina el singleton.

let _sessionActors: ActorKeypairs | null = null;

/**
 * Devuelve los keypairs de la sesión actual.
 * Genera el set en la primera llamada y lo cachea para todas las siguientes.
 */
export function getSessionActors(): ActorKeypairs {
  if (!_sessionActors) {
    _sessionActors = generateActorKeypairs();
  }
  return _sessionActors;
}

/**
 * Borra el set de la sesión. Útil en tests o si quisieras "rotar" la
 * identidad del paciente (no se usa en el flujo normal todavía).
 */
export function resetSessionActors(): void {
  _sessionActors = null;
}
