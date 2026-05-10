"use client";

import { useMemo } from "react";
import { useAnchorWallet } from "@solana/wallet-adapter-react";
import { getMedicalRecordPDA, getProgram } from "@/lib/anchor";
import { buildProvider, getSessionActors } from "@/services/medical-record";

/**
 * Adaptador React → capa de servicios para todo lo relacionado con Anchor.
 *
 * Expone:
 *  - `actors`   : keypairs de los 4 roles (singleton de sesión, ver keypairs.ts)
 *  - `provider` : AnchorProvider construido desde la wallet conectada (o null)
 *  - `program`  : instancia del programa Anchor (o null si no hay wallet)
 *  - `pda`      : PDA del MedicalRecord para el patient actual
 *  - `isReady`  : true cuando wallet está conectada y program existe
 *
 * Si la wallet no está conectada, provider y program son null.
 * El consumidor debe verificar `isReady` antes de hacer mutaciones.
 *
 * IMPORTANTE: este hook se llama desde varios hooks (useMedicalRecord,
 * useInitializeRecord, etc.). Por eso `actors` viene de un singleton de
 * módulo en vez de un useRef local — todas las invocaciones deben compartir
 * los MISMOS keypairs para que el PDA del query coincida con el PDA de la
 * mutation.
 */
export function useAnchorProgram() {
  const anchorWallet = useAnchorWallet();

  // Singleton de sesión: garantiza que TODOS los consumidores del hook
  // ven los mismos keypairs (y por tanto el mismo PDA).
  const actors = getSessionActors();

  const pda = useMemo(
    () => getMedicalRecordPDA(actors.patient.publicKey),
    [actors]
  );

  const provider = useMemo(() => {
    if (!anchorWallet) return null;
    return buildProvider(anchorWallet);
  }, [anchorWallet]);

  const program = useMemo(() => {
    if (!provider) return null;
    return getProgram(provider);
  }, [provider]);

  return {
    actors,
    provider,
    program,
    pda,
    isReady: !!provider && !!program,
  };
}
