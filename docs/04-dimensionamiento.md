# Dimensionamiento: de un piloto a todo el país

**Versión 0.1 · 1 de diciembre de 2026 · documento para ingeniería y para la decisión comercial**

El banco se venderá a muchas entidades territoriales (alcaldías y gobernaciones), cada una con varios usuarios. Este documento estima el tamaño del sistema en tres escenarios, señala qué de la arquitectura actual no aguanta ese tamaño y propone el camino para llegar. Las cifras de uso son **supuestos de trabajo**: deben recalibrarse con los primeros clientes.

---

## 1. Mercado y escenarios

Colombia tiene 1.104 municipios y 32 gobernaciones: 1.136 entidades territoriales, las mismas que el DNP evalúa en la medición de eficacia de los planes de desarrollo.

| Escenario | Entidades | Usuarios (supuesto) | Usuarios simultáneos en hora pico* |
|---|---:|---:|---:|
| **Piloto** (Valle) | 10 | 300 | 30–60 |
| **Regional** (uno o dos departamentos completos) | 100 | 3.000 | 300–600 |
| **Nacional** | 1.136 | 30.000 | 3.000–6.000 |

\* Hora pico: primeros días hábiles del mes (reporte mensual en PIIP) y cierres de vigencia y radicación del POAI. Se supone que el 10–20 % de los usuarios está activo a la vez.

Supuestos por entidad, a validar:

| Tipo | Usuarios | Proyectos activos | Actividad × fuente por proyecto | Documentos por proyecto y vigencia |
|---|---:|---:|---:|---:|
| Municipio de 6ª categoría | 10–15 | 20–60 | 15–30 | 7–20 (≈ 30 MB) |
| Municipio de 1ª a 5ª | 25–100 | 60–200 | 20–40 | 10–30 (≈ 60 MB) |
| Gobernación | 100–300 | 300–800 | 30–60 | 15–40 (≈ 100 MB) |

---

## 2. Volumen de datos estimado (escenario nacional)

| Dato | Cálculo aproximado | Volumen |
|---|---|---|
| Proyectos | 1.136 entidades × ≈ 80 | ≈ 90.000 |
| Registros actividad × fuente | 90.000 × ≈ 30 | ≈ 2,7 millones |
| Ejecución mensual (compromisos, obligaciones, pagos) | 2,7 M × 12 meses | ≈ 32 millones de filas/año |
| Seguimiento PIIP por actividad | similar | ≈ 15–30 millones de filas/año |
| Bitácora de auditoría | cada cambio y carga | ≈ 50–100 millones de filas/año |
| Documentos del trámite (PDF, Excel, MGA) | 90.000 × ≈ 40 MB | **≈ 3–4 TB/año** |
| Archivos de carga (ejecución, PIIP, presupuesto) | 1.136 × ≈ 30 archivos/mes × 2 MB | ≈ 0,8 TB/año |

La base de datos transaccional cabe holgadamente en un PostgreSQL gestionado (decenas de GB). Lo que crece rápido son los **archivos**, que deben ir a almacenamiento de objetos, no al disco del servidor.

---

## 3. Qué tiene hoy el código y dónde se rompe

| Componente | Hoy | Límite | Riesgo |
|---|---|---|---|
| Base de datos | SQLite integrado (`node:sqlite`, modo WAL), un solo archivo | Un solo proceso escribe a la vez; no se reparte entre servidores; el módulo es experimental en Node | **Alto** desde el escenario regional |
| Aislamiento entre entidades | `tenant_id` en cada tabla y consulta (≈ 250 usos) | Correcto, pero depende de que ninguna consulta olvide el filtro | Medio: conviene una segunda barrera en la base |
| Archivos | Disco local (`data/uploads`) | No se comparte entre servidores; respaldo manual | **Alto** |
| Sesiones | Tabla en la misma base | Funciona; con varios servidores debe estar en la base compartida o en Redis | Bajo |
| Cargas de Excel | Se procesan dentro de la petición web (hasta 25 MB) | Archivos grandes bloquean el proceso para todos | Medio-alto en hora pico |
| Pantalla | Un solo `app.js` de ≈ 130 KB | Mantenimiento difícil, no rendimiento | Medio |
| Operación | Sin métricas, alertas ni respaldos automáticos documentados | — | **Alto** para vender con SLA |

---

## 4. Arquitectura objetivo

```
                Usuarios (navegador)
                        │  HTTPS
              ┌─────────┴─────────┐
              │  Balanceador / CDN │  (estáticos en caché; WAF; límite de peticiones)
              └─────────┬─────────┘
          ┌─────────────┼─────────────┐
     App Node (N)   App Node (N)   App Node (N)     ← sin estado; escala horizontal
          └─────────────┼─────────────┘
     ┌──────────────┬───┴──────────┬────────────────┐
 PostgreSQL     Redis (cola,     Almacenamiento    Trabajadores
 gestionado     sesiones,        de objetos        (cargas de Excel,
 + réplica de   caché)           (documentos,      conceptos PDF,
 lectura                         cargas)           reportes, correos)
```

Decisiones clave:

1. **PostgreSQL gestionado** en lugar de SQLite. Mismo modelo de datos, con *Row Level Security* por `tenant_id` como segunda barrera de aislamiento, réplica de lectura para tableros e informes, respaldos automáticos con restauración a un punto en el tiempo y particionamiento por vigencia de las tablas de ejecución y auditoría.
2. **Almacenamiento de objetos** compatible con S3 para documentos y archivos cargados, con carpetas por entidad, cifrado y URLs firmadas de corta duración para descargar. El SHA-256 que ya se calcula sirve de llave.
3. **Cola de trabajos.** Las cargas de Excel, el concepto favorable en PDF y los informes pesados se procesan en segundo plano; el usuario ve el avance y recibe aviso al terminar.
4. **App sin estado** detrás de un balanceador, con escalado automático por CPU y peticiones.
5. **Una sola instalación multientidad** (multi-tenant) para municipios. Opción de **instancia dedicada** para gobernaciones o clientes que lo exijan por contrato, con el mismo código.
6. **Hospedaje.** Proveedor de nube con región en Colombia o en la región, contrato de transmisión de datos y política de tratamiento conforme a la Ley 1581 de 2012. Validarlo con jurídica (ver `01-arquitectura-y-plan.md`).

Capacidad de referencia para el escenario nacional (orden de magnitud, a confirmar con pruebas de carga):

| Pieza | Piloto | Regional | Nacional |
|---|---|---|---|
| App Node | 1 instancia (2 vCPU) | 2–3 instancias | 6–12 instancias con autoescalado |
| PostgreSQL | 2 vCPU / 8 GB | 4 vCPU / 16 GB + réplica | 8–16 vCPU / 64 GB + 1–2 réplicas |
| Trabajadores | en la misma instancia | 1–2 | 3–6 |
| Almacenamiento de objetos | < 100 GB | ≈ 0,5 TB | 4–5 TB/año, con ciclo de vida a almacenamiento frío |

---

## 5. Funciones que exige vender a muchas entidades

- **Alta de entidades autoservicio:** crear una entidad con su código DANE, cargar su plan de desarrollo y su catálogo de fuentes, e invitar usuarios. Ya existe el módulo de plataforma; falta el flujo guiado.
- **Planes y límites por paquete** (ver `02-precios-y-paquetes.md`): usuarios incluidos, módulos habilitados y espacio de documentos, aplicados por el sistema.
- **Inicio de sesión institucional** (Microsoft o Google del dominio .gov.co) y segundo factor para los roles que aprueban.
- **Vista departamental:** la gobernación ve, en solo lectura y agregado, los proyectos y la eficacia de sus municipios, con el permiso de cada municipio.
- **Plantillas por entidad:** formatos (FO-M1-…), carpetas del trámite, encabezado del concepto favorable y numeración del PI configurables por entidad. Hoy están pensados para la Gobernación del Valle.
- **Soporte y operación:** mesa de ayuda, base de conocimiento, registro de incidentes, página de estado y monitoreo con alertas (errores, latencia, cola de trabajos, espacio).
- **Seguridad:** prueba de penetración antes del primer contrato, gestión de vulnerabilidades de dependencias (la CI ya corre pruebas; agregar `npm audit` y análisis estático), cifrado en reposo y en tránsito, y bitácora inalterable (ya existe la de solo inserción).

---

## 6. Hoja de ruta técnica sugerida

| Fase | Cuándo | Qué | Cierra el riesgo de |
|---|---|---|---|
| **0. Endurecer el piloto** | Antes del primer cliente | Respaldos automáticos y probados, monitoreo y alertas, carpeta de documentos fuera del servidor (almacenamiento de objetos), `npm audit` en la CI | Perder datos; no enterarse de caídas |
| **1. Base escalable** | Antes de 10 entidades | Migrar a PostgreSQL (capa de acceso a datos, migraciones versionadas, RLS por `tenant_id`) y sesiones compartidas | El techo de SQLite |
| **2. Trabajo en segundo plano** | Antes de 30 entidades | Cola (Redis) y trabajadores para cargas, PDF e informes; límites de peticiones por entidad | Lentitud en hora pico |
| **3. Escala horizontal** | Antes de 100 entidades | App sin estado en 2+ instancias con balanceador, réplica de lectura, particionamiento de ejecución y auditoría | Un solo punto de falla |
| **4. Producto multientidad** | En paralelo | Alta guiada, planes y límites, plantillas por entidad, vista departamental, SSO | Costo de vender y operar |
| **5. Pruebas de carga** | Antes de cada salto de escenario | Simular la hora pico del escenario siguiente (5–10 % de usuarios concurrentes con cargas de Excel) | Sorpresas en producción |

Recomendación: hacer **la fase 1 (PostgreSQL) cuanto antes**, mientras el modelo de datos todavía es pequeño. Cada módulo nuevo construido sobre SQLite aumenta el costo de migrar.

---

## Referencias
- DNP, metodología de eficacia de los PDT (1.136 entidades: 1.104 municipios y 32 gobernaciones): <https://dnp.gov.co/Prensa_/Noticias/Paginas/dnp-metodologia-eficacia-pdt.aspx>
- `docs/01-arquitectura-y-plan.md` (seguridad, roles, Ley 1581) y `docs/02-precios-y-paquetes.md` (paquetes por categoría municipal).
