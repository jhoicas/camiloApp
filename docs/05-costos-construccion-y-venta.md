# Banco de Proyectos — Cómo construimos, cuánto cuesta crear y cuánto cuesta vender

**Versión 0.1 · diciembre de 2026 · estimados para validar**

Complementa `02-precios-y-paquetes.md` (qué se cobra) y `04-dimensionamiento.md` (tamaño técnico). Valores en COP de 2026; SMMLV 2026 = $1.750.905. La hoja de cálculo con fórmulas vive como artefacto ("Presupuesto de arranque – Banco de Proyectos"); estas cifras salen de ahí.

---

## 1. Cómo construimos juntos

| Quién | Responde por |
|---|---|
| **Dueño del producto** (experto en planeación / DNP) | Qué se construye y en qué orden, validar con formatos y reportes reales (SAP, V6, PIIP, SisPT, CUIPO), probar cada entrega, vender e implementar en los primeros municipios. |
| **Yoiner** (ingeniero líder) | Cómo se construye: arquitectura, código, pruebas, seguridad, despliegue, respaldos. |

Forma de trabajo:

1. **Ciclos de 2 semanas.** Al inicio se acuerdan 3–5 entregables; al final hay una demostración con datos reales del dueño del producto.
2. **Todo pedido queda como issue en GitHub** con un ejemplo real (Excel, PDF o captura). Sin ejemplo real no se construye: así evitamos rehacer.
3. **Nada entra a `main` sin pruebas en verde** (CI ya corre `npm test` en Node 22 y 24) y sin que el dueño del producto lo haya visto en el ambiente de pruebas.
4. **Dos ambientes**: pruebas (datos demo) y producción (datos de entidades). Nunca datos reales en el repositorio.
5. **Un solo canal de decisiones** (los PR y issues), para que quede trazabilidad de qué se pidió y por qué.

Orden recomendado de trabajo:

1. Fusionar PR #1 y luego PR #2.
2. Migrar a PostgreSQL + respaldos automáticos + documentos en almacenamiento aparte (fase 1–2 de `04-dimensionamiento.md`).
3. Módulo de seguimiento (con un reporte de ejecución y uno de PIIP reales del mismo mes).
4. Traslado interno sobre valores registrados (alimenta el concepto favorable).
5. Prueba de penetración externa.
6. Piloto con 1–3 municipios.

---

## 2. Costo de crear (año 1, fase piloto)

| Concepto | Valor | Año 1 |
|---|---|---:|
| Ingeniero líder, prestación de servicios | $10 M/mes × 12 | $120 M |
| Desarrollador de apoyo, desde el mes 5 | $6 M/mes × 8 | $48 M |
| Prueba de penetración externa | único | $12 M |
| Portátil de desarrollo (si hace falta) | único | $5 M |
| Herramientas (GitHub, correo, diseño) | $0,3 M/mes | $3,6 M |
| **Subtotal crear** | | **$188,6 M** |

## 3. Costo de operar

| Concepto | Valor | Año 1 |
|---|---|---:|
| Servidor + PostgreSQL gestionado + respaldos | $1,2 M/mes | $14,4 M |
| Almacenamiento de documentos | $0,2 M/mes | $2,4 M |
| Dominio, correo transaccional, monitoreo | $0,25 M/mes | $3 M |
| API de IA (contratación) | $0,6 M/mes | $7,2 M |
| **Subtotal operar** | | **$27 M** |

Con 100 entidades la infraestructura sube a unos $8–15 M/mes; sigue siendo una parte menor frente a las personas.

## 4. Costo de vender

| Concepto | Valor | Año 1 |
|---|---|---:|
| Profesional de implementación y soporte (perfil planeación), desde el mes 4 | $5 M/mes × 9 | $45 M |
| Viajes y visitas a municipios | $2 M/mes | $24 M |
| Material comercial y demo | único | $2 M |
| Pólizas de cumplimiento | ~$0,3 M por contrato × 10 | $3 M |
| Inscripción RUP | único | $0,7 M |
| **Subtotal vender** | | **$74,7 M** |

Empresa (SAS, abogado para contrato modelo y política de datos Ley 1581, contador, registro de software ante la DNDA) + 10 % de imprevistos: **$46,7 M**.

**Total año 1: ≈ $337 M (≈ 192 SMMLV), unos $28 M al mes en promedio.**

---

## 5. Costo de venta por cliente (municipio de 6ª categoría, año 1)

| Concepto | Valor |
|---|---:|
| Ingreso: suscripción 10 SMMLV + implementación 4 SMMLV | **$24,5 M** |
| Horas de implementación (60 h) | $1,9 M |
| Viajes (2 visitas) | $1,6 M |
| Póliza de cumplimiento | $0,3 M |
| Soporte del año (un profesional atiende ~40 entidades) | $1,5 M |
| Infraestructura por entidad (piloto de 10) | $2,7 M |
| Comisión comercial 10 % (si vende un tercero) | $2,5 M |
| Estampillas y retenciones municipales (~6 %, varía) | $1,5 M |
| **Costo de venta y servicio** | **$11,9 M** |
| **Margen por cliente** | **$12,6 M (51 %)** |

Desde el segundo año no hay implementación ni la mayoría de viajes: el margen por cliente sube.

**Punto de equilibrio aproximado:** el año 1 se cubre con unos 14 municipios de 6ª categoría, o con menos si entra un paquete departamental. Con el piloto de 10 entidades el año 1 cierra con un déficit cercano a $60 M, que hay que financiar.

---

## 6. Recomendaciones

1. **Ajustar `02-precios-y-paquetes.md`**: expresar las tarifas en SMMLV (se indexan solas) y dejar usuarios ilimitados por entidad; los paquetes Esencial/Profesional/Integral se mantienen. El orden de magnitud ya coincide (tramo A Esencial $14 M ≈ 8 SMMLV).
2. **Mantener el contrato de un municipio de 6ª por debajo del tope de mínima cuantía** de esa entidad, para que contrate rápido (confirmar con abogado de contratación).
3. **Contratar al desarrollador de apoyo y al profesional de implementación solo cuando haya contratos firmados**; hasta entonces el gasto fijo es el ingeniero líder + infraestructura.
4. **Hacer la prueba de penetración antes del primer contrato**: es requisito frecuente y argumento de venta.
5. **Abrir un centro de costos por cliente** desde el primer contrato (horas, viajes, soporte) para reemplazar estas estimaciones por datos reales.
6. **Confirmar con el contador** el tratamiento de IVA de servicios en la nube, retenciones y estampillas por municipio.
