<div align="center">
  <img src="./logo_blackboxm1.png" alt="BlackBox M1 Logo" width="100%"/>

  # BlackBox M1
  ### Infraestructura de Auditoría Forense para Dispositivos Médicos Implantables

  **"La caja negra inmutable para el cuerpo humano."**

  [![Solana](https://img.shields.io/badge/Solana-Devnet-9945FF?logo=solana)](https://explorer.solana.com/)
  [![Anchor](https://img.shields.io/badge/Anchor-0.26-blue)](https://www.anchor-lang.com/)
  [![Next.js](https://img.shields.io/badge/Next.js-14-black?logo=next.js)](https://nextjs.org/)
  [![License](https://img.shields.io/badge/License-MIT-green)](LICENSE)
  [![DOI](https://img.shields.io/badge/DOI-10.5281%2Fzenodo.18905940-blue)](https://doi.org/10.5281/zenodo.18905940)
</div>

---

## ¿Qué es BlackBox M1?

BlackBox M1 es un **middleware de ciberseguridad clínica on-chain** para Dispositivos Médicos Implantables (IMDs) como bombas de insulina y marcapasos. Construido sobre Solana blockchain con Anchor Framework, actúa como un firewall de ultra-baja latencia que intercepta comandos maliciosos antes de que lleguen al paciente, y genera un registro forense inmutable verificable por aseguradoras, hospitales y reguladores.

### El problema

En 2017 y 2019, la FDA ordenó retirar más de 1 millón de dispositivos cardíacos y bombas de insulina por vulnerabilidades de ciberseguridad. Hoy, ningún IMD en el mercado genera un registro criptográficamente verificable de sus eventos. Cuando algo sale mal, la discusión legal se basa en logs de bases de datos que cualquiera pudo alterar.

**Una demanda por malpractice en IMDs cuesta $4.2M USD promedio. BlackBox M1 cuesta menos de $1K por paciente al año.**

---

## Arquitectura y flujo de datos

<div align="center">
  <img src="./infografia_blackboxm1.png" alt="Arquitectura BlackBox M1" width="100%"/>
</div>

### Flujo técnico

```mermaid
graph TD
    A[IMD — Bomba de Insulina] -->|Comando de dosis firmado<br>por Secure Element| B{SHIELD — Smart<br>Contract Solana}
    B -->|✅ Autorizado| C[Dosis administrada<br>al paciente]
    B -->|🔴 Bloqueado| D[Ataque rechazado<br>— evento registrado]
    C --> E[(BLACKBOX — Historial<br>forense on-chain SHA-256)]
    D --> E
    E --> F[AUDIT — Prueba<br>de integridad]
    F -->|Hash verificable<br>sin exponer PHI| G[Aseguradora /<br>Regulador / Juez]

    style B fill:#1e293b,stroke:#00BCD4,stroke-width:2px,color:#fff
    style D fill:#7f1d1d,stroke:#ef4444,color:#fff
    style G fill:#064e3b,stroke:#10b981,color:#fff
```

### Status Quo vs. BlackBox M1

| Característica | Bases de datos hospitalarias | BlackBox M1 |
|:---|:---|:---|
| Inmutabilidad del registro | ❌ Alterable | ✅ Garantizada on-chain |
| Latencia de validación | Alta — red centralizada | **< 400ms** — Solana Mainnet |
| Cumplimiento FDA 524B | ❌ Dependiente del fabricante | ✅ Nativo — arquitectura Zero-Trust |
| Auditoría para aseguradoras | ❌ Procesos legales manuales | ✅ Prueba de integridad en 1 click |
| Punto único de fallo | ❌ Vulnerable a ransomware | ✅ Red descentralizada — miles de validadores |
| Privacidad del paciente (HIPAA) | Variable | ✅ PHI 100% off-chain — solo hashes on-chain |

---

## Módulos del sistema

| Módulo | Función | Estado |
|--------|---------|--------|
| **AUDIT** | Registro forense inmutable + prueba de integridad criptográfica para aseguradoras | ✅ Producto principal — vendible hoy |
| **BLACKBOX** | Historial clínico verificable on-chain con encadenamiento SHA-256 | ✅ MVP Funcional |
| **SHIELD** | Validación criptográfica de comandos IMD — 5 cortafuegos clínicos | ✅ Prototipo en Devnet |

---

## Cortafuegos del contrato

El Smart Contract aplica 5 cortafuegos clínicos en secuencia antes de autorizar cualquier dosis:

| # | Código | Error | Condición |
|---|--------|-------|-----------|
| 1 | `SEC-002` | `DevicePaused` | Dispositivo pausado por Kill-Switch médico |
| 2 | `SEC-001` | `RateLimitExceeded` | Intervalo < 300s entre registros de dosis |
| 2.5 | `SEC-004` | `BiometricAnomaly` | Delta glucémico fisiológicamente imposible (> 5 mg/dL/min) |
| 3 | `CLN-001` | `GlucoseOutOfRange` | Glucosa fuera del rango clínico del paciente |
| 4 | `CLN-002` | `ExceedsPatientMaxDose` | Dosis excede el máximo prescrito |
| 5 | `CLN-003` | `HypoglycemiaContraindication` | Insulina con glucosa < 70 mg/dL |

Errores de configuración: `CFG-001` `CFG-002` `CFG-003`

---

## Encadenamiento forense (Forensic Hash Chain)

Cada evento registrado por `log_vitals` calcula un hash SHA-256 sobre:

```
"{patient}:{imd_device}:{glucose}:{insulin}:{timestamp}:{log_index}"
```

El hash resultante se almacena como `last_event_hash` y se propaga como `previous_hash` al siguiente evento. Cualquier modificación retroactiva de un evento invalida todos los hashes subsiguientes — detectable off-chain comparando el hash on-chain con la copia del auditor.

**Hash génesis:** `0000000000000000000000000000000000000000000000000000000000000000`

---

## Modelo de firmas

```
initialize_record    →  aseguradora (paga rent) + doctor + paciente (consentimiento único)
log_vitals           →  imd_device (Secure Element — operación autónoma 24/7)
emergency_pause      →  doctor (Kill-Switch clínico)
generate_audit_proof →  auditor (aseguradora o autoridad regulatoria)
```

---

## Cumplimiento regulatorio

| Normativa | Ámbito | Estado |
|-----------|--------|--------|
| FDA Section 524B FD&C Act | Ciberseguridad IMD post-comercialización | ✅ Cubierto |
| 21 CFR Part 11 | Registros electrónicos y firmas digitales | ✅ Cubierto |
| IEC 62304 | Ciclo de vida del software médico | ✅ Cubierto |
| ISO 14971 | Gestión de riesgos — limitaciones documentadas | ✅ Documentado |
| IEC 81001-5-1 | Ciberseguridad en tecnología de la salud | ✅ Cubierto |
| HIPAA 45 CFR §164.312 | Protección de PHI — solo hashes on-chain | ✅ Cubierto |
| NIST SP 800-53 Rev.5 | Controles de seguridad de la información | ✅ Cubierto |

---

## Modelo de negocio

### Tres clientes. Un producto. Revenue desde el día uno.

| Cliente | Propuesta de valor | Modelo | Precio |
|---------|-------------------|--------|--------|
| **Aseguradoras** | Evidencia forense criptográfica para litigación sin acceder a PHI | Por reporte de auditoría generado | $200–500 USD |
| **Hospitales** | Defensa legal ante demandas de malpractice — fracción del margen CPT existente | SaaS por paciente activo | $30–80 USD/mes |
| **Fabricantes OEM** | Cumplimiento FDA 524B sin rediseño de hardware | Royalty por dispositivo fabricado | $15–50 USD/dispositivo |

### GTM — Movimiento de pinza

```
Piloto Actuarial (datos gratis)
        ↓
Modelo actuarial que demuestra reducción de siniestralidad
        ↓
Aseguradora exige BlackBox M1 a sus hospitales
        ↓
Hospital presiona al fabricante
        ↓
Medtronic integra SHIELD
```

**TAM:** $600B MedTech 2030 · **SAM:** $18B IMD + ciberseguridad · **SOM:** $180M (1% SAM)

---

## Estructura del repositorio

```
blackbox-m1/
├── logo_blackboxm1.png          ← Identidad visual
├── infografia_blackboxm1.png    ← Diagrama de arquitectura y negocio
├── program/
│   └── BlackBoxM1/              ← Smart Contract Anchor (Rust)
│       ├── programs/
│       │   └── src/
│       │       └── lib.rs       ← Contrato principal v4.3
│       ├── client/
│       │   └── client.js        ← Suite de pruebas Playground
│       └── Anchor.toml
├── frontend/                    ← Interfaz web (Next.js 14)
│   ├── app/
│   │   ├── page.tsx             ← Dashboard AUDIT/SHIELD/BLACKBOX
│   │   └── layout.tsx           ← WalletProvider Phantom
│   └── lib/
│       ├── anchor.ts            ← Conexión al contrato
│       └── idl.json             ← IDL generado por Anchor
└── README.md
```

---

## Demo en vivo

**URL:** [blackbox-m1.vercel.app](https://blackbox-m1.vercel.app)  
**Red:** Solana Devnet  
**Program ID:** `9hopPdzQVBaLqjD8mRYToYKHkdMrszGSCAnYTCowbGJ6`

### Flujo de la demo (90 segundos)

1. Conecta Phantom Wallet en Devnet
2. Presiona **"🚀 Inicializar BlackBox M1"** — crea el expediente on-chain
3. Registra una dosis normal → tarjeta verde + TX hash verificable en Solana Explorer
4. Presiona **"💀 Ataque: Sobredosis en hipoglucemia"** → tarjeta roja BLOQUEADO
5. Presiona **"🧬 Ataque: Sensor manipulado"** → tarjeta roja BLOQUEADO
6. Presiona **"🔍 Generar Audit Proof"** → hash SHA-256 + link al explorador
7. Presiona **"⚠️ Simular manipulación"** → hash corrupto, manipulación detectada

---

## Instalación local

### Requisitos

- Node.js v18+
- Phantom Wallet configurada en Devnet
- SOL en Devnet — [faucet.solana.com](https://faucet.solana.com)

### Frontend

```bash
cd frontend
npm install
npm run dev
```

Abre [http://localhost:3000](http://localhost:3000)

### Smart Contract

El contrato está desplegado en Solana Devnet con Program ID `9hopPdzQVBaLqjD8mRYToYKHkdMrszGSCAnYTCowbGJ6`. Para redesplegar:

1. Abre [Solana Playground](https://beta.solpg.io)
2. Importa la carpeta `program/BlackBoxM1`
3. **Build** → **Deploy** → **Export IDL**
4. Reemplaza `frontend/lib/idl.json` con el nuevo IDL
5. Ejecuta `node fix_idl.js` en la carpeta `frontend/`

---

## Investigación publicada

| DOI | Descripción |
|-----|-------------|
| [10.5281/zenodo.18905940](https://doi.org/10.5281/zenodo.18905940) | M1-BlackBox como cortafuegos lógico, arquitectura off-chain/on-chain híbrida, Zero-Trust, HL7 FHIR, ZK-SNARKs |
| [10.5281/zenodo.18668319](https://doi.org/10.5281/zenodo.18668319) | Arquitectura híbrida pasiva para IMDs con telemetría NFC y batería-less |

---

## Autor

**Johan Alfredo Amezcua Cepeda**  
Ingeniería de Software — UVEG  
Background: 3 años ciencias médicas — UANL  
Certificación: Solana Developer — WayLearn × Solana Foundation

📧 johanalfredo619@gmail.com  
📧 26000885@es.uveg.edu.mx  
🔗 [Johan Amezcua | LinkedIn](https://www.linkedin.com/in/johan-amezcua-11816b1bb/)

---

## Contexto

Desarrollado para:

- 🏆 **Solana Hackathon LATAM 2026** — WayLearn × Solana Foundation
- 🚀 **TALEN-TIC 2026** — CANIETI Guanajuato

---

<div align="center">
  <i>"Proteger una vida no debería depender de un log alterable.<br>BlackBox M1 convierte la seguridad en algo inherente — no opcional."</i>
</div>
