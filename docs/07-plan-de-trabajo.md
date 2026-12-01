# Plan de trabajo — qué hacemos y en qué orden

**Diciembre de 2026.** Cada tarea es un issue en GitHub. Ciclos de 2 semanas con demostración final usando datos reales; nada entra a `main` sin pruebas en verde.

## Fase 0 — Cerrar lo hecho
- Revisar y fusionar PR #1 y después PR #2.

## Fase 1 — Base para vender (antes de más módulos)
- #3 Migrar a PostgreSQL con aislamiento por entidad (RLS por `tenant_id`, pgvector listo).
- #4 Respaldos automáticos, documentos en almacenamiento aparte, ambientes de pruebas y producción, monitoreo.
- #5 Activar módulos por entidad (el arriendo se cobra por módulos).

## Fase 2 — Proyectos y seguimiento
- #6 Módulo de seguimiento (metas, plan de acción, plan indicativo, avance físico).
- #7 Traslado interno sobre valores registrados → concepto favorable.
- #8 Confirmar formato del código PI / elemento PEP.

## Fase 3 — Contratación con IA (amarrada al proyecto)
- #9 Descarga de SECOP II e índice de precios de referencia.
- #10 Cerebro general y gaveta por entidad con su manual de contratación.
- #11 Flujo de contratación: cada contrato nace del proyecto (producto → actividad → fuente/PEP → PAA), no supera el saldo disponible y su ejecución alimenta el avance físico.

## Fase 4 — Salir a vender
- #12 Prueba de penetración externa antes del primer contrato.
- #13 Tablero CUIPO + PIIP + SisPT.
- Piloto con 1–3 municipios.

## Fase 5 — Formulación de planes de desarrollo
- #14 Formular el plan (diagnóstico, parte estratégica, plan plurianual de inversiones, participación, trámite CTP → Concejo/Asamblea) y cargarlo al banco ya aprobado.
- **Fecha límite:** listo a finales de 2027, para los mandatarios que se posesionan en enero de 2028.

## El ciclo completo del producto
Plan de desarrollo → proyectos (registro y actualización) → plan de acción y PAA → contratación con IA → ejecución vs PIIP → seguimiento y rendición (SisPT, CUIPO) → ajustes al plan.

## Lo que entrega el dueño del producto
| Para | Entrega |
|---|---|
| #6 Seguimiento | Un reporte de ejecución y uno de PIIP reales del mismo mes |
| #8 Código PI | Confirmar el orden de segmentos (ejemplo `PI32-102596/1/3/01/16`) |
| #9 SECOP | PC encendido con Node 18+ para la primera descarga real |
| #10 Cerebro | Un manual de contratación real y 30–50 contratos modelo por tipo |
| #13 Tablero | Muestras reales de CUIPO y SisPT |
| #14 Planes | Un plan de desarrollo aprobado de ejemplo y la metodología del DNP vigente |
| Venta | Validar precios con 3–5 jefes de planeación |

## Documentos de referencia
`03-alineacion-dnp.md` · `04-dimensionamiento.md` · `05-costos-construccion-y-venta.md` · `06-contratacion-ia-y-modulos.md`
