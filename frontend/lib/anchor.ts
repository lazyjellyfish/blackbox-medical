import { Connection, PublicKey, clusterApiUrl } from "@solana/web3.js";
import { Program, AnchorProvider, Idl } from "@coral-xyz/anchor";
import idl from "./idl.json";

export const PROGRAM_ID = new PublicKey(
  "9hopPdzQVBaLqjD8mRYToYKHkdMrszGSCAnYTCowbGJ6"
);

export const connection = new Connection(
  clusterApiUrl("devnet"),
  "confirmed"
);

export function getMedicalRecordPDA(patientPublicKey: PublicKey): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("blackbox"), patientPublicKey.toBuffer()],
    PROGRAM_ID
  );
  return pda;
}

export function getProgram(provider: AnchorProvider): Program {
  return new Program(
    idl as unknown as Idl,
    PROGRAM_ID,
    provider
  );
}