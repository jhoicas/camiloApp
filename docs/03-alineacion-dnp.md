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

### P0. Ejecución presupuestal → la misma información que se rinde en PIIP (prioridad máxima)

**Objetivo:** al subir la ejecución presupuestal del mes (SAP Z080, egresos por rubro o el formato del municipio), el banco se actualiza solo y deja listo, proyecto por proyecto, **exactamente lo que se registra en PIIP** ese mes. Hay que digitarlo una sola vez y conciliarlo después.

**Hoy existen las dos puntas, pero no están unidas:**
- *Entrada financiera*: Z080 / rubros / presupuesto detallado → `fuente_ejecucion` (compromisos, obligaciones y pagos por actividad × fuente). ✅
- *Entrada PIIP*: el export «Proyecto seguimiento actividades acumulado» (`ProyectoId`, `ProductoId`, `ActividadId`, `CodigoIndicador`, `CostoVigente`, `ObligadoVigente`, `ObligadoReserva`, `MetaVigencia`, `AvanceEjecutado`) → solo alimenta un tablero aparte (`piip_catalogo`, `piip_periodos`). ✅
- *Falta*: (a) guardar los **IDs de PIIP** en el proyecto, el producto y la actividad del banco; (b) **generar** el reporte del mes con la estructura de PIIP; (c) **conciliar** lo rendido contra lo que tiene el banco.

**Propuesta:**
1. **Llaves PIIP en el modelo.** Agregar `piip_proyecto_id` a `proyectos`, `piip_producto_id` y `piip_codigo_indicador` a `proyecto_productos` y `piip_actividad_id` a `proyecto_actividades`. Se llenan solas la primera vez que se sube el export de PIIP, emparejando por BPIN + producto (código de catálogo) + nombre de actividad. Se puede reutilizar el emparejamiento por similitud que ya existe en `src/cadena.js`. Lo que no empareje queda en una bandeja para resolverlo a mano.
2. **Reporte PIIP del mes** (nuevo, en *Informes* y en la ficha del proyecto). Para cada proyecto, en el orden de PIIP:
   - *Financiero por actividad × fuente*: apropiación vigente (definitivo), compromisos, obligaciones, pagos y obligado de reserva, acumulados al corte. Sale de lo que ya cargó la ejecución presupuestal.
   - *Indicadores de producto*: meta de la vigencia, avance cuantitativo del mes y **observación cualitativa** (P3).
   - *Regionalización* por municipio y *focalización* por política transversal (P4), cuando aplique.
   - Exportación en Excel con **las mismas columnas del export de PIIP**, para que quien rinde copie campo por campo y para que la conciliación compare columna contra columna. Si el DNP habilita en algún momento un cargue masivo o una API para entidades territoriales, este mismo reporte sería la carga.
3. **Validaciones antes del visto bueno del mes** (se bloquea el «listo para rendir» si fallan):
   - pagos ≤ obligaciones ≤ compromisos ≤ apropiación vigente, por actividad × fuente;
   - los acumulados no bajan de un mes al siguiente (si bajan, debe existir un ajuste o una reducción registrada);
   - si un indicador de producto avanza, la actividad debe tener ejecución financiera (y viceversa: si hay obligaciones sin avance físico, se pide una justificación);
   - la observación cualitativa es obligatoria cuando hay avance o cuando hay rezago frente a la línea base;
   - la regionalización suma el total.
4. **Estado de rendición por proyecto y mes:** `pendiente → listo_para_rendir` (visto bueno del viabilizador) `→ rendido` (quien rinde marca la fecha) `→ conciliado | con_diferencias`.
5. **Conciliación automática:** cuando se sube el export de PIIP del mes, el banco compara por `ActividadId` el costo vigente y el obligado contra sus propios datos. Muestra las diferencias (en pesos y en %) y marca el proyecto como `conciliado` o `con_diferencias`. Así se detecta lo que quedó mal digitado en PIIP o lo que cambió en SAP después de rendir.
6. **Plazo:** el decreto exige reporte mensual del mes anterior. El inicio del banco debería mostrar el semáforo de rendición del mes (cuántos proyectos están listos, rendidos o con diferencias) y avisar antes del corte.

**El banco se actualiza solo con los reportes de otros sistemas (SAP, V6, PIIP).** El principio es que nadie digita lo que ya existe en otro sistema: se descarga el reporte de ese sistema y se sube. El flujo va en los dos sentidos: lo que se descarga de PIIP también actualiza el banco.

- **Un adaptador por sistema y por reporte** (`src/fuentes/<sistema>-<reporte>.js`), todos con la misma salida: un modelo canónico de *movimientos* `{bpin, piip_ids?, producto, actividad, fuente/fondo, pep?, rubro?, vigencia, mes, definitivo, compromisos, obligaciones, pagos, avance_fisico?, origen}`. Hoy esta lógica está repartida entre `importar.js`, `cadena.js`, `rubros.js`, `presupuesto.js` y `piipfichas.js`. Conviene llevarla a esa interfaz común antes de agregar más formatos.
  - SAP Z080 (gobernación) y el cruce Z080 vs. PIIP: ya existen.
  - PIIP «Proyecto seguimiento actividades acumulado»: ya existe. Pasaría a **actualizar también** la ficha (IDs, costo vigente, meta y avance del indicador), no solo el tablero.
  - **V6**: pendiente. Hace falta una muestra real del reporte para escribir el adaptador.
  - Formatos que no se conocen todavía: un **asistente de mapeo de columnas** por entidad (qué columna es el BPIN, cuál el fondo, cuál la obligación…), guardado como plantilla y reutilizable cada mes.
- **Reglas de precedencia** cuando dos fuentes traen el mismo dato del mismo mes: el sistema financiero (SAP/V6) manda en lo financiero; PIIP manda en sus IDs, en la meta y en el avance del indicador ya rendido; lo manual solo llena vacíos y queda marcado. Cada valor guarda su `origen`, como ya ocurre con `fuente_ejecucion.origen`.
- **Idempotencia:** subir dos veces el mismo archivo no duplica nada (el SHA-256 ya se guarda), y subir una versión corregida del mes reemplaza el corte con su rastro en la auditoría.
- **Vista previa obligatoria** antes de guardar, que ya existe en dos pasos: filas leídas, proyectos afectados, qué cambia frente al banco y avisos (BPIN sin ficha, actividad sin emparejar, mes ya cargado).

**SisPT (Sistema de Planeación Territorial del DNP) y CUIPO: los otros dos lados del triángulo.** El DNP mide la **eficacia del plan de desarrollo** (avance físico ponderado) cruzando lo que la entidad reporta en **SisPT** (el plan y sus metas de producto), en **PIIP** (los proyectos) y en **CUIPO** (la ejecución presupuestal reportada por CHIP). Por eso el banco debe quedar consistente con los tres:

| Sistema | Qué contiene | Rol en el banco |
|---|---|---|
| **SisPT** (sispt.dnp.gov.co) | El PDT formulado (líneas, programas, metas de resultado y de producto, indicadores, vínculo con el PND) y su seguimiento, con cargues masivos | **Entrada:** importar la estructura del plan desde el export de SisPT para armar el árbol del plan (§4) con los mismos códigos de meta. **Salida:** generar el avance de las metas de producto en la plantilla de cargue masivo de SisPT, calculado desde los proyectos homologados. |
| **PIIP** | Proyectos (BPIN), productos, actividades, indicadores y seguimiento mensual | Entrada y salida, como se describe arriba. |
| **CUIPO** (CHIP) | Ejecución presupuestal de ingresos y gastos, codificada en CCPET, con fuente, programa MGA y BPIN | **Entrada:** adaptador para el reporte CUIPO de gastos de inversión. **Validación:** comparar CUIPO contra SAP/V6 y contra PIIP por BPIN y fuente; las diferencias afectan directamente la medición de eficacia. El banco ya guarda la cuenta CCPET en `actividad_fuentes`. |

Consecuencias para el modelo:
- El código de cada meta de producto en el árbol del plan debe ser **el mismo de SisPT**, y el producto MGA homologado el mismo de PIIP. Esa llave doble es la que permite que la eficacia calculada en el banco coincida con la del DNP.
- El inicio debería mostrar, por meta y por entidad, si los tres sistemas cuadran: avance en SisPT, proyectos y ejecución en PIIP, y presupuesto en CUIPO.
- Hacen falta muestras reales de los exports y las plantillas de cargue masivo de SisPT y CUIPO para escribir los adaptadores. Los formatos no están documentados públicamente en detalle, así que no conviene suponerlos.

**Fórmulas** (las mismas del seguimiento PIIP/SPI, para que los porcentajes coincidan con lo que ve el DNP):
- % avance financiero = obligaciones / apropiación vigente × 100.
- % avance físico del proyecto = Σ (avance del indicador / meta vigente × peso), con peso del producto = costo de sus actividades / costo total del proyecto.

### SAP PPM de la Gobernación: la misma estructura (capturas del 30-nov-2026)

En SAP (Portafolio y Proyectos, `sappro-ci.valledelcauca.gov.co/nwbc`) cada proyecto de inversión ya está registrado con **la misma jerarquía** del módulo *Registro y actualización*:

```
Proyecto            «Fortalecimiento de los proyectos pedagógicos productivos…»
 └─ Objetivo general «Fortalecer los proyectos pedagógicos productivos…»
     └─ Objetivo específico «Promover la articulación interinstitucional…»
         └─ Producto  «Servicio de articulación entre la educación…»
             └─ Actividad (tarea) «Orientar a 32 Asociaciones de Futuros Agricultores-AFA-…»
```

Cada elemento (tarea) tiene: **Denominación** (cortada a 40 caracteres), **Número** de 20 dígitos (p. ej. `00000000000000043882`), **Tipo de tarea** («Clase de tarea Proy. Inv. VC»), **Descripción** (texto completo), **Nº de clasificación** (orden: `00030`, `00040`…), fechas (inicio y fin más temprano y más tardío), **Status** («Creado», …) y una carpeta de **Documentos** por vigencia: `POAI 2024 / 1 CARTA · 2 VERIFICACIÓN · 3 VIABILIDAD · 4 DOCUMENTO TÉCNICO · 5 PRESUPUESTO · 6 MGA · 7 ANEXOS`.

Consecuencias para el banco:
1. **Llave SAP en cada nivel.** Agregar `sap_numero` y `sap_clasificacion` al proyecto, al objetivo (cuando sea entidad propia, ver P1/P6), al producto y a la actividad. Con eso, el banco y SAP se reconocen elemento por elemento, y la ejecución por PEP (Z080) se cuelga de la actividad correcta sin emparejar por nombre.
2. **Emparejar por la descripción, no por la denominación.** La denominación está cortada a 40 caracteres («Orientar a 32 Asociaciones de Futuros Ag»). El nombre largo está en *Descripción*, que es la que coincide con la MGA.
3. **Objetivo general como nivel propio.** SAP lo trata como un nodo entre el proyecto y los objetivos específicos. Hoy el banco lo guarda como texto del proyecto, y los objetivos específicos como texto repetido en cada producto. Conviene una tabla `proyecto_objetivos (proyecto_id, tipo: general|especifico, padre_id, texto, orden, sap_numero)`, y que `proyecto_productos` apunte a su objetivo por id.
4. **Importador de la estructura SAP.** Si desde SAP se puede exportar a Excel el árbol del proyecto (elemento, nivel, número, denominación, descripción, clasificación, status), un adaptador `sap-ppm-estructura` crearía o actualizaría la estructura completa con un solo archivo. **Hace falta una exportación de muestra.**
5. **Carpetas de documentos = requisitos del trámite (P2).** Las 7 carpetas de SAP son exactamente la lista de requisitos de la radicación. El trámite del banco debería usar la misma numeración, para que lo revisado en el banco y lo archivado en SAP coincidan.
6. **Status SAP ↔ estado del banco.** Mapear los status de SAP («Creado», «Liberado», «Cerrado técnicamente», etc.) a los estados del ciclo (P1), mostrarlos al lado del estado del banco y avisar si no coinciden.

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

## 4. La cadena completa: del plan de desarrollo al seguimiento del contrato

Esta es la visión del producto. Cada eslabón debe heredar los datos del anterior, de modo que nadie vuelva a digitar lo que ya existe y siempre se pueda rastrear la cadena hacia atrás: contrato → actividad → producto → proyecto → meta del plan.

```
Plan de desarrollo ─► Proyectos (MGA/BPIN) ─► Plan indicativo ─► Plan de acción ─► PAA
   ─► Contratación (necesidad → estudio de mercado → análisis del sector → estudio previo
      → pliego definitivo → objeto del contrato) ─► Seguimiento (contrato, proyecto, plan)
```

| Eslabón | Base normativa (orientativa) | Estado en el repo | Qué falta |
|---|---|---|---|
| **Plan de desarrollo** (PDM/PDD) | Ley 152 de 1994 | ✅ Importa el Anexo 1, el PDT y el PDD (`src/pdd.js`, `src/pdt.js`). | Versionar el plan: los ajustes aprobados por el Concejo o la Asamblea crean una versión nueva. |
| **Proyectos** | Decreto 1082 de 2015, Título 6 (sección 3) | ✅ Ficha, MGA, cadena de valor y homologación. | P1 a P6 de este documento. |
| **Plan indicativo** | Ley 152 de 1994, art. 29 (cuatrienal, con planes de acción anuales) y Kit de Planeación Territorial / KITfinanciero del DNP | ⚠️ Aparece en Informes como «Próximamente». | Tabla `plan_indicativo (meta, linea_base, meta_cuatrienio, meta_vigencia × 4, recursos_vigencia × 4, ponderación)`, generada a partir del plan de desarrollo y editable por planeación. Depende de P3 (metas por vigencia). |
| **Plan de acción** | Ley 152 de 1994, art. 41 | ✅ Formato municipal de 53 columnas (`src/informes.js`). | Que lea la vigencia del plan indicativo y marque las actividades que **requieren contratación**, porque estas alimentan el PAA. |
| **PAA** (Plan Anual de Adquisiciones) | Decreto 1082 de 2015, art. 2.2.1.1.1.4.1 a 2.2.1.1.1.4.4; formato de Colombia Compra Eficiente para SECOP II | ❌ No existe. | Tabla `paa_lineas` (código UNSPSC, descripción, fecha estimada de inicio, duración, modalidad, fuente, valor estimado y valor de la vigencia, responsable) **vinculada a actividad × fuente**. Exportar en el formato de cargue de SECOP II. Registrar las versiones del PAA, porque se actualiza durante el año. |
| **Necesidad** | Decreto 1082 de 2015, art. 2.2.1.1.2.1.1 (num. 1) | ❌ | Ver §5. |
| **Estudio de mercado** | Parte del análisis del sector y de los estudios previos | ❌ | Ver §5. |
| **Análisis del sector** | Decreto 1082 de 2015, art. 2.2.1.1.1.6.1 (perspectiva legal, comercial, financiera, organizacional, técnica y de riesgo) y guía de Colombia Compra Eficiente | ❌ | Ver §5. |
| **Estudio previo** | Decreto 1082 de 2015, art. 2.2.1.1.2.1.1 | ❌ | Ver §5. |
| **Pliego definitivo** | Ley 2022 de 2020 y Documentos Tipo de Colombia Compra Eficiente (obligatorios e inalterables en sus condiciones habilitantes y de escogencia) | ❌ | Ver §5. Si existe Documento Tipo para la modalidad y el sector, el sistema **parte de él** y bloquea las secciones inalterables. |
| **Objeto del contrato / contrato** | Estatuto General de Contratación | ⚠️ La tabla `contratos` es un registro manual con enlace a SECOP. | Vincular el contrato a su línea del PAA y a su proceso, y heredar el objeto, el valor, el plazo y la fuente. |
| **Seguimiento** | Decreto 1082 de 2015, art. 2.2.6.5.x (proyecto) y supervisión e interventoría (contrato) | ⚠️ Financiero sí; físico parcial. | P3, más el avance del contrato (informes de supervisión, pagos y actas), que alimenta el avance de la actividad y del producto. |

### Estructura del plan y seguimiento por niveles

El seguimiento debe poder leerse en cualquier nivel del plan de desarrollo, no solo por proyecto:

```
Línea estratégica
 └─ Meta de resultado (indicador de resultado)
     └─ Programa (programa presupuestal / sector)
         └─ Subprograma            ← p. ej. «2401001 Construyendo y Mejorando la Educación» (PDD Valle)
             └─ Meta de producto (indicador, línea base, meta cuatrienio, meta por vigencia)
                 └─ Producto MGA (catálogo) ── Proyecto (BPIN) ── Actividad × fuente ── Línea PAA ── Contrato
 ODS: etiqueta transversal (n:m) sobre la meta de resultado o de producto
```

**Hoy:** el Anexo 1, el PDT y el PDD se guardan como **filas planas** (`pdt_metas`, o el plan parseado del import), con la línea, el programa, la meta de resultado y el ODS repetidos en cada fila. El nivel **subprograma no se lee**, aunque el PDD del Valle lo usa (aparece en los documentos técnicos FO-M1-P1-29). La homologación une el producto del proyecto con la meta de producto por código de catálogo; esa parte está bien.

**Propuesta:**
- `plan_versiones (tenant, tipo: pdm|pdd|pdt, periodo, acto_aprobacion, vigente)`: los ajustes al plan crean una versión nueva y la anterior se conserva.
- `plan_nodos (version_id, nivel: linea|meta_resultado|programa|subprograma|meta_producto, padre_id, codigo, nombre, indicador, unidad, linea_base, meta_cuatrienio, sentido: incremento|reduccion|mantenimiento, ponderacion, dependencia)`: un árbol en lugar de filas planas. Los importadores (`pdd.js`, `pdt.js` y el Anexo 1) arman el árbol a partir de los códigos.
- `plan_nodo_metas (nodo_id, vigencia, meta, recursos_programados)`: es la misma información del **plan indicativo**, que deja de ser un informe aparte y se convierte en una vista de este árbol.
- `plan_nodo_ods (nodo_id, ods, meta_ods)`.
- `proyecto_productos.meta_key` pasa a ser `plan_nodo_id` (FK a la meta de producto).

**Cómo se agrega el avance (todo calculado en código, nunca escrito a mano):**

| Nivel | Avance físico | Avance financiero |
|---|---|---|
| Meta de producto | Ejecutado / meta de la vigencia (o del cuatrienio), según su `sentido`, con tope en 100 %. El ejecutado sale de `producto_avance` (P3) de los productos MGA homologados. | Σ obligaciones de las actividades × fuente de esos productos / Σ definitivo. |
| Subprograma, programa, línea | Promedio ponderado de los hijos (ponderación del plan; si no hay, partes iguales o peso por recursos, configurable). | Suma de los hijos. |
| Meta de resultado | **Su propio indicador de resultado**, reportado con su fuente (DANE, ministerio, ICFES, SIMAT, etc.). No se calcula sumando productos: así lo plantea la cadena de valor, donde los productos *contribuyen* al resultado pero no lo miden. Se muestra al lado el avance agregado de sus metas de producto como referencia. | Suma de los hijos. |
| ODS | Vista filtrada: las mismas metas agrupadas por ODS. | Suma de lo marcado. |

Con esto, un mismo tablero responde «¿cómo va la línea Educación?», «¿qué contratos están moviendo la meta X?» y «¿cuánto llevamos invertido en el ODS 4?», siempre con el corte mensual y el visto bueno ya existentes. Además, deja preparada la información para la **medición de eficacia del plan de desarrollo** que hace el DNP.

### Modelo de datos sugerido para el tramo contractual

```
paa_lineas ─┬─ actividad_fuentes (de dónde sale la plata)
            └─ procesos_contratacion (1 línea PAA → 0..n procesos)
                 ├─ proceso_documentos (tipo: necesidad | estudio_mercado | analisis_sector
                 │                      | estudio_previo | matriz_riesgos | proyecto_pliego
                 │                      | pliego_definitivo; versión, estado, autor, revisor, sha256)
                 ├─ cotizaciones (proveedor, fecha, valor, soporte)  ← base del estudio de mercado
                 └─ contratos (ya existe; agregar proceso_id y paa_linea_id)
                      └─ contrato_seguimiento (mes, avance físico, pagos, informe de supervisión)
```

---

## 5. Contratación asistida por IA: cómo hacerla bien

Hoy, «Formulación IA» solo enlaza a AuroraApp e importa el XML de la MGA. La propuesta es un **asistente de documentos precontractuales** dentro del banco. Su ventaja frente a una IA genérica es que ya conoce el proyecto, la meta, el producto, la actividad, la fuente y el valor, y redacta a partir de esos datos.

**Qué hace la IA en cada documento:**

| Documento | Lo que la IA redacta | Lo que pone el sistema (no la IA) | Lo que firma o decide una persona |
|---|---|---|---|
| Necesidad | Descripción de la necesidad y su relación con la meta del plan y el producto MGA | Meta, producto, BPIN y actividad (del banco) | Área técnica solicitante |
| Estudio de mercado | Resumen y análisis de las cotizaciones | **Cotizaciones reales** cargadas, precios históricos de SECOP II, promedio y dispersión calculados en código | Área técnica |
| Análisis del sector | Borrador de las seis perspectivas (legal, comercial, financiera, organizacional, técnica y de riesgo) | Datos de SECOP II / Datos Abiertos (contratos similares, oferentes, valores) | Área técnica y jurídica |
| Estudio previo | Borrador completo con la estructura del art. 2.2.1.1.2.1.1 | Valor (del estudio de mercado), CDP, fuente, línea del PAA y código UNSPSC | Ordenador del gasto |
| Pliego definitivo | Solo las secciones **editables** del Documento Tipo, o el pliego completo si no hay Documento Tipo | Plantilla del Documento Tipo vigente con sus secciones inalterables bloqueadas | Comité evaluador y jurídica |
| Objeto del contrato | Redacción precisa del objeto, coherente con el estudio previo | — | Jurídica |

**Reglas no negociables** (coherentes con el principio de `01-arquitectura-y-plan.md`: «la plataforma nunca inventa cifras municipales»):

1. **La IA no inventa cifras.** Valores, cantidades, precios y presupuesto salen de datos cargados o calculados en código. Si falta un dato, el borrador deja un marcador `[FALTA: …]` y no se puede aprobar mientras exista.
2. **Documentos Tipo:** la IA no toca las condiciones habilitantes, los factores de escogencia ni la ponderación. El sistema valida que esas secciones coincidan, carácter por carácter, con la plantilla oficial.
3. **Toda salida es un borrador.** Pasa por estados `borrador_ia → en_revision → aprobado` con un responsable humano, y la auditoría registra qué escribió la IA y qué cambió la persona (diff).
4. **Trazabilidad del prompt:** se guarda el modelo, la versión de la plantilla y los datos de entrada que se usaron, para poder responder a control interno o a un órgano de control.
5. **Datos personales (Ley 1581):** no se envían a la IA nombres, cédulas ni NIT de personas naturales. Se seudonimizan antes y se restituyen después.
6. **Revisión normativa:** las plantillas y la lista de verificación de cada documento las aprueba el área jurídica de cada entidad (por tenant), no el proveedor.

**Implementación técnica sugerida:**
- Módulo `src/ia/` con un adaptador al proveedor del modelo, para no amarrarse a uno solo. La clave de API va por tenant o por plataforma, en variable de entorno, nunca en el repo.
- Plantillas versionadas por tipo de documento y modalidad (`plantillas/estudio_previo/minima_cuantia/v1.md`), con campos `{{proyecto.bpin}}` que se llenan desde el banco **antes** de llamar a la IA.
- Salida estructurada en JSON por secciones, validada contra un esquema y renderizada a Word o PDF.
- Las pruebas no llaman a la IA real: usan respuestas grabadas y verifican que no aparezcan cifras ausentes de los datos de entrada.

---

## 6. Orden sugerido de implementación

0. **P0**: llaves PIIP, reporte PIIP del mes generado desde la ejecución presupuestal, validaciones y conciliación. Es lo que más trabajo ahorra cada mes y se apoya casi por completo en datos que el banco ya tiene.
1. **P1 + P6**: estados, fases, historial y limpieza. Es la base de todo lo demás.
2. **P2**: trámites y lista de requisitos, que reemplaza la hoja de revisión documental.
3. **P3**: metas por vigencia, avance físico y línea base. Con esto, el seguimiento queda completo según el decreto.
4. **Árbol del plan** (línea → meta de resultado → programa → subprograma → meta de producto, con ODS) y **plan indicativo** como vista de ese árbol (§4). Se apoya en P3.
5. **PAA** vinculado a actividad × fuente, con exportación a SECOP II.
6. **Procesos de contratación y documentos precontractuales**, primero sin IA (plantillas y flujo de aprobación) y **después** con el asistente de IA (§5).
7. **P5**: catálogos (y el código UNSPSC para el PAA).
8. **P4**: regionalización y focalización.
9. **Seguimiento del contrato**, que alimenta el avance físico de la actividad.

Cada punto debe llegar con su migración en `db.js` (idempotente, como las actuales), sus pruebas en `test/` y su reflejo en el prototipo si afecta a `core.cjs` (`npm run sync-core`).

---

## Referencias

- Decreto 1082 de 2015, Título 6 de la Parte 2 del Libro 2, sustituido por el Decreto 2104 de 2023 (Sistema Unificado de Inversión Pública y PIIP).
- Decreto 1607 de 2024 (modifica el Decreto 1082 de 2015 en lo relativo a la PIIP).
- Ley 152 de 1994, art. 27 y 49 (bancos de programas y proyectos).
- DNP, *Guía para la construcción y estandarización de la cadena de valor*, versión 6.0, 2019.
- DNP, Catálogos de productos, de la EDT y de políticas transversales: <https://dnp.gov.co/LaEntidad_/subdireccion-general-inversiones-seguimiento-evaluacion/direccion-proyectos-informacion-para-inversion-publica/Paginas/catalagos.aspx>
- PIIP: <https://piip.dnp.gov.co> · Manuales MGA: <https://mgaayuda.dnp.gov.co>
- Decreto 1082 de 2015, Parte 2, Título 1 (contratación): art. 2.2.1.1.1.4.1 y ss. (PAA), 2.2.1.1.1.6.1 (análisis del sector), 2.2.1.1.2.1.1 (estudios y documentos previos).
- Ley 2022 de 2020 y resoluciones de Documentos Tipo de Colombia Compra Eficiente (verificar las versiones vigentes antes de cada implementación).
- Ley 152 de 1994, art. 29 (plan indicativo) y art. 41 (planes de acción territoriales); DNP, KITfinanciero, *Plan Indicativo*.
- DNP, Sistema de Planeación Territorial (SisPT): <https://sispt.dnp.gov.co> · Metodología de eficacia de los PDT (julio de 2026), que usa SisPT, PIIP y CUIPO: <https://dnp.gov.co/Prensa_/Noticias/Paginas/dnp-metodologia-eficacia-pdt.aspx>
