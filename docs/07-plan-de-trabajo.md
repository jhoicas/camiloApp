# Plan de trabajo — qué hacemos y en qué orden

**Diciembre de 2026.** Cada tarea es un issue en GitHub. Ciclos de 2 semanas con demostración final usando datos reales; nada entra a `main` sin pruebas en verde.

## Lanzamiento: enero de 2027

Se sale al mercado con **tres módulos**: creación de proyectos en **Aurora**, **registro y actualización de proyectos** y **seguimiento**. Todo lo demás va después (etiqueta `despues-del-lanzamiento`). Las tareas del lanzamiento tienen la etiqueta `lanzamiento-enero`.

| Semana | Qué | Tareas |
|---|---|---|
| 1–6 dic | Fusionar PR #1 y #2; confirmar código PI; el dueño del producto entrega reportes reales y acceso a Aurora; montar producción y respaldos | #8, #4, #16 |
| 9–20 dic | Módulo de seguimiento | #6 |
| 21–27 dic | Integración mínima Aurora → banco | #15 |
| 28 dic – 9 ene | Pruebas con datos reales, revisión de seguridad interna, manual y capacitación | #16 |
| Desde 12 ene | Salida al mercado y primeros pilotos | — |

Decisiones para llegar:
- **SQLite se queda para el lanzamiento** (sirve para pocas entidades, `04-dimensionamiento.md`), con respaldos diarios probados. La migración a PostgreSQL (#3) se hace en febrero–marzo, antes de pasar de 10 entidades.
- **La prueba de seguridad externa (#12)** se agenda para el primer trimestre; para enero, revisión interna.
- **Sin cobro por módulos todavía (#5):** se vende un paquete único con los tres módulos.
- **Ventana de venta:** enero a junio de 2027, antes de las restricciones de contratación por la ley de garantías de las elecciones de octubre.

### Quién hace qué (para no saturar a Yoiner)

| Dueño del producto + Claude (`producto-y-claude`) | Yoiner (`yoiner`) |
|---|---|
| #6 Seguimiento (Claude programa en ramas con PR; Yoiner revisa y fusiona) | #4 Respaldos y ambientes |
| #8 Código PI | #16 Producción con HTTPS y revisión de seguridad interna |
| #15 Integración Aurora → banco | Revisar y fusionar los PR |
| #17 Manual, capacitación, material comercial y borradores legales | #3 PostgreSQL (febrero–marzo) |
| #9, #10, #11 Contratación con IA: SECOP, cerebro, plantillas y flujo (diseño y prototipo; Yoiner integra después) | |

Riesgo principal: el calendario depende de que esta semana lleguen los reportes reales (ejecución y PIIP del mismo mes), la confirmación del código PI y el acceso a Aurora.

## Fase 0 — Cerrar lo hecho
- Revisar y fusionar PR #1 y después PR #2.

## Fase 1 — Base para vender (antes de más módulos)
- #3 Migrar a PostgreSQL con aislamiento por entidad (RLS por `tenant_id`, pgvector listo).
- #4 Respaldos automáticos, documentos en almacenamiento aparte, ambientes de pruebas y producción, monitoreo.
- #5 Activar módulos por entidad (el arriendo se cobra por módulos).

## Fase 2 — Proyectos y seguimiento
- #6 Módulo de seguimiento (metas, plan de acción, plan indicativo, avance físico).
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
