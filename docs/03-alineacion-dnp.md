# Alineación del banco con la metodología del DNP

**Versión 0.1 · 30 de noviembre de 2026 · documento para el equipo de ingeniería**

El banco debe hablar el mismo idioma que el DNP: ciclo del proyecto, cadena de valor, MGA y PIIP. Este documento contrasta el código actual (`src/db.js`, `src/proyectos.js`, `src/cadena.js`, `src/vobo.js`) con ese marco y deja un backlog priorizado. Las referencias normativas son orientativas y deben validarse con planeación y jurídica antes de implementarlas, como ya advierte `01-arquitectura-y-plan.md`.

---

## 1. Marco de referencia (resumen)

| Concepto DNP | Qué dice | Fuente |
|---|---|---|
| **Banco Único de Proyectos** | Conjunto de proyectos **viables**, identificados con **BPIN** y registrados en la PIIP. Integra el banco nacional, la Red Nacional de Bancos territoriales, el banco del SGR y otros. El registro es la sistematización de la decisión favorable de viabilidad. | Decreto 1082 de 2015, art. 2.2.6.1.9 y 2.2.6.2.5 (texto del Decreto 2104 de 2023) |
| **Ciclo del proyecto** | **Preinversión** (planeación y gestión de recursos), **inversión** (ejecución hasta el cierre financiero) y **operación**. La terminación se registra con el reporte final de indicadores de producto, y el ordenador del gasto certifica el cierre financiero. | Art. 2.2.6.1.11, 2.2.6.4.1 a 2.2.6.4.3 |
| **Fases de maduración** | En preinversión: perfil (I), prefactibilidad (II) y factibilidad (III). El proyecto puede entrar por cualquiera de ellas. | Art. 2.2.6.2.3 |
| **Viabilidad** | Tres pasos: verificación de requisitos, concepto sectorial y concepto definitivo (PGN). La Gobernación del Valle usa los formatos FO-M1-P1-04 (verificación) y FO-M1-P1-03 (viabilidad). | Art. 2.2.6.7.2 a 2.2.6.7.4 |
| **Vencimiento** | Los proyectos que siguen sin concepto de viabilidad dos años después de ingresar se eliminan. | Art. 2.2.6.2.6 |
| **Cadena de valor** | Insumos → actividades → **productos** (bienes y servicios) → resultados → impactos. Los productos se estandarizan con el **Catálogo de productos de la MGA**. | DNP, *Guía para la construcción y estandarización de la cadena de valor* (v6, 2019); catálogos DNP |
| **Seguimiento** | Avance **físico y financiero** de actividades e **indicadores de producto**, más **focalización** en políticas transversales y **regionalización**. Busca detectar desviaciones de tiempo, alcance, costo o calidad. Antes de reportar se crea una **línea base mensual**. El reporte es **mensual** (avance del mes anterior) hasta el cierre. | Art. 2.2.6.5.2 a 2.2.6.5.4 |
| **Fórmulas habituales (SPI/PIIP)** | % avance financiero = obligaciones / apropiación vigente. % avance físico de producto = Σ (avance del indicador / meta vigente × peso del producto según su costo). | Instructivos SPI y PIIP de entidades nacionales |
| **Calidad de la información** | La entidad responde por la completitud, precisión y actualización de lo que registra, y debe usar la MGA. | Art. 2.2.6.1.4 y 2.2.6.2.2 |

---

## 2. Qué ya está bien alineado

- **Cadena de valor MGA**: `proyecto_productos` → `proyecto_actividades` → `actividad_fuentes`, con la importación del XML de la MGA (`src/mga.js`) y el código del catálogo (`codigo_catalogo`).
- **Árbol de problemas** (`arbol_json`), población afectada y población objetivo.
- **Ejecución financiera mensual acumulada** (definitivo, compromisos, obligaciones, pagos) por actividad × fuente, alimentada desde SAP Z080. Esto cumple la periodicidad mensual que exige el decreto.
- **Visto bueno mensual del viabilizador** (`vobos`): es un buen control de calidad de la información.
- **Homologación** producto ↔ meta del plan de desarrollo (PDM/PDD), con transcripción literal.
- **Auditoría de solo inserción** y trazabilidad del archivo de origen (SHA-256). Esto responde al principio de responsabilidad sobre la información.

---

## 3. Brechas y backlog priorizado

### P1. Ciclo y estados del proyecto (alto impacto, esfuerzo bajo)

**Hoy:** `ESTADOS = ['En formulación', 'Registrado', 'Viabilizado', 'Aprobado', 'En ejecución', 'Terminado']`, guardados como texto libre en `proyectos.estado` y sin historial propio. Además, el orden "Registrado → Viabilizado" contradice al DNP, para quien el registro **es** la consecuencia de la viabilidad.

**Propuesta:**
- Separar **etapa** (`preinversion | inversion | operacion`) y **estado** dentro de la etapa:
  - Preinversión: `formulacion → verificacion_requisitos → viabilidad_sectorial → viable_registrado → programado` (POAI), con `devuelto` posible desde cualquier paso de revisión.
  - Inversión: `en_ejecucion → terminado` (exige el reporte final de indicadores de producto) `→ cierre_financiero` (exige certificación del ordenador del gasto).
  - Operación: `en_operacion`.
  - Otros: `vencido` (dos años sin viabilidad) y `eliminado`.
- Añadir `fase_maduracion` (`perfil | prefactibilidad | factibilidad`).
- Crear la tabla `proyecto_estados` (historial: estado anterior, estado nuevo, usuario, fecha, observación, soporte) y validar las **transiciones permitidas** en `cambiarEstado` según el rol.
- Programar una **alerta de vencimiento** para proyectos con más de 22 meses sin viabilidad.
- Migración: mapear los estados actuales (`Registrado` → `formulacion` o `verificacion_requisitos`, según el caso; `Aprobado` → `programado`).

### P2. Trámites y lista de requisitos (alto impacto: es el dolor operativo actual)

**Hoy:** el banco no modela los trámites. La Secretaría de Educación los controla en una hoja de Google con columnas DOC 3 a DOC 14 y observaciones en texto libre.

**Propuesta:**
- Tabla `tramites` (proyecto, tipo: `radicacion_inicial | actualizacion | ajuste_con_tramite | ajuste_sin_tramite | traslado | adicion | reduccion`, vigencia, valor, estado, fechas, radicado).
- Tabla `tramite_requisitos`: una lista configurable por entidad y tipo de trámite (carta de presentación FO-M1-P1-11, verificación de requisitos FO-M1-P1-04, viabilidad FO-M1-P1-03, documento técnico FO-M1-P1-29, presupuesto FO-M1-P1-24, MGA, etc.). Cada requisito tiene `cumple | no_cumple | no_aplica | pendiente`, su archivo con SHA-256, el revisor y la observación.
- Bandeja de revisión con la **observación estructurada** (categoría + texto), para medir qué falla más.
- Cuando todos los requisitos están en `cumple`, se habilita el paso al siguiente estado de P1.

### P3. Avance físico de productos y línea base mensual (alto impacto, esfuerzo medio)

**Hoy:** `proyecto_productos.meta` es un único número para todo el proyecto. El avance físico solo llega importado (`producto_ejecucion.avance_fisico`, `meta_vigencia`) y no hay programación mensual contra la cual comparar.

**Propuesta:**
- `producto_metas (producto_id, vigencia, meta)`: meta por vigencia del cuatrienio.
- `producto_avance (producto_id, vigencia, mes, cantidad_acumulada, soporte, origen)`: reporte mensual del indicador de producto.
- `linea_base_mensual (fuente_id | producto_id, vigencia, mes, valor_programado)`: se congela al iniciar la ejecución. Cualquier cambio posterior queda versionado como **ajuste**.
- Calcular en `src/matriz.js` y en los tableros:
  - % avance financiero = obligaciones / definitivo (apropiación vigente).
  - % avance físico = Σ (avance / meta vigente × peso), con peso = costo del producto / costo total del proyecto.
  - Desviación = programado − ejecutado (en tiempo y costo), con semáforo ≥90 / 80–90 / <80, igual que los rangos de los informes de seguimiento.
- El visto bueno mensual (`vobos` tipo `mes`) debería cubrir el avance financiero y el físico.

### P4. Regionalización y focalización (impacto medio; alto para gobernaciones)

**Hoy:** `proyectos.territorio` solo admite "Urbano / Rural / Municipal". En la Gobernación, los proyectos atienden a los 34 municipios no certificados y no hay forma de saber cuánto va a cada uno.

**Propuesta:**
- `regionalizacion (fuente_id | producto_id, vigencia, codigo_dane_municipio, valor, cantidad)`, cargada desde la MGA o a mano. La suma debe cuadrar con el definitivo.
- `focalizacion (proyecto_id | actividad_id, politica_transversal, categoria, subcategoria, valor)`, usando el **Catálogo de Políticas Transversales** del DNP (víctimas, equidad de la mujer, grupos étnicos, construcción de paz, etc.).
- Tablero por municipio. Para las entidades del sector educación, cruzar con la matrícula o las sedes cuando el dato exista.

### P5. Catálogos como tablas de referencia (impacto medio, esfuerzo bajo)

**Hoy:** sector, programa, unidad e indicador son texto libre, y `codigo_catalogo` no se valida contra nada.

**Propuesta:**
- Tablas `cat_sector`, `cat_programa` (programa presupuestal), `cat_producto` (código, nombre, unidad, indicador) y `cat_politica_transversal`, cargadas desde los catálogos publicados por el DNP y versionadas por fecha de publicación.
- Validar al importar la MGA y al homologar. Si un código no existe en el catálogo, se marca como alerta, no como error.

### P6. Limpieza del modelo (esfuerzo bajo)

- `proyectos.productos_json` duplica `proyecto_productos`. La migración de `db.js` ya lo traslada, así que se puede marcar como obsoleta y eliminarla en la siguiente versión del esquema.
- `proyectos.costo_total` debería calcularse a partir de las actividades × fuente (o guardarse como "costo MGA") para que no se desincronice del definitivo.

### P7. Fuera del alcance de la v1, pero conviene dejar previsto

- **Cofinanciación entre entidades** (un proyecto con aportes de varias entidades territoriales: art. 2.2.6.3.4).
- **Reglas del SGR**, que tienen su propio ciclo y sus propios requisitos (Ley 2056 de 2020).
- **Evaluación posterior** en la etapa de operación.
- **Vista pública de consulta**, por transparencia (art. 2.2.6.5.5). El "Banco en HTML de consulta" ya es un buen punto de partida.

---

## 4. Orden sugerido de implementación

1. **P1 + P6**: estados, fases, historial y limpieza. Es la base de todo lo demás.
2. **P2**: trámites y lista de requisitos, que reemplaza la hoja de revisión documental.
3. **P3**: metas por vigencia, avance físico y línea base. Con esto, el seguimiento queda completo según el decreto.
4. **P5**: catálogos.
5. **P4**: regionalización y focalización.

Cada punto debe llegar con su migración en `db.js` (idempotente, como las actuales), sus pruebas en `test/` y su reflejo en el prototipo si afecta a `core.cjs` (`npm run sync-core`).

---

## Referencias

- Decreto 1082 de 2015, Título 6 de la Parte 2 del Libro 2, sustituido por el Decreto 2104 de 2023 (Sistema Unificado de Inversión Pública y PIIP).
- Decreto 1607 de 2024 (modifica el Decreto 1082 de 2015 en lo relativo a la PIIP).
- Ley 152 de 1994, art. 27 y 49 (bancos de programas y proyectos).
- DNP, *Guía para la construcción y estandarización de la cadena de valor*, versión 6.0, 2019.
- DNP, Catálogos de productos, de la EDT y de políticas transversales: <https://dnp.gov.co/LaEntidad_/subdireccion-general-inversiones-seguimiento-evaluacion/direccion-proyectos-informacion-para-inversion-publica/Paginas/catalagos.aspx>
- PIIP: <https://piip.dnp.gov.co> · Manuales MGA: <https://mgaayuda.dnp.gov.co>
