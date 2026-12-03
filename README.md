# Banco de Proyectos — plataforma multi-municipio (esqueleto)

Esqueleto funcional del producto comercial derivado del prototipo `prototype/banco-proyectos.html`.

- `docs/01-arquitectura-y-plan.md`: arquitectura, multi-tenant, roles, seguridad, Ley 1581 y Gobierno Digital.
- `docs/02-precios-y-paquetes.md`: borrador de precios por categoría municipal.
- `docs/04-dimensionamiento.md`: tamaño del sistema para vender a muchas entidades (escenarios piloto, regional y nacional) y hoja de ruta técnica.
- `docs/05-costos-construccion-y-venta.md`: cómo construimos juntos, presupuesto del año 1 (crear, operar, vender) y costo de venta por cliente.
- `docs/06-contratacion-ia-y-modulos.md`: cerebro general de contratación con IA, manual de contratación de cada entidad, datos de SECOP (`scripts/secop-descargar.js`) y venta por módulos.
- `docs/07-plan-de-trabajo.md`: plan de trabajo por fases con los issues de GitHub y lo que entrega el dueño del producto.
- `docs/03-alineacion-dnp.md`: contraste con la metodología del DNP (ciclo, cadena de valor, MGA, PIIP) y backlog priorizado.
- `prototype/`: prototipo de una página (`banco-proyectos.html`, fuente del núcleo compartido) y páginas de apoyo (guías y simuladores de reporte de avance, seguimiento PIIP).

## Abrir el banco desde el navegador (sin instalar nada)

[![Abrir en GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/jhoicas/camiloApp?ref=feature/actualizacion-proyectos)

Crea un ambiente en la nube con datos **ficticios** de demostración, arranca el servidor y abre el puerto 3000. Usuario `admin@demo.test`, contraseña `Demo-local-2026` (solo demo). Configuración en `.devcontainer/` y `scripts/codespace-iniciar.sh`.

## Requisitos

Node.js 22.13 o superior (usa la base SQLite integrada `node:sqlite`; no hay que instalar una base de datos).

## Arranque local

```powershell
npm install
npm run seed          # crea la base local con el municipio DEMO (ficticio) y usuarios por rol
npm start             # http://localhost:3000
npm run cargar-demo   # (en otra terminal) importa archivos FICTICIOS de Anexo 1 y PIIP
npm test
```

Usuarios y contraseña de desarrollo: ver `scripts/seed-demo.js` (solo para uso local).
`npm run seed -- --reset` borra la base local y la vuelve a crear.

## Qué hace hoy

- **Plataforma (proveedor)**: crear municipios (tenant por código DANE) con su administrador y contraseña temporal.
- **Ingreso**: contraseñas scrypt, bloqueo tras 5 intentos, sesión con cookie HttpOnly + token CSRF, expiración por inactividad, cambio obligatorio de contraseña temporal, aceptación de la política de datos.
- **Roles**: administrador, planeación, secretaría sectorial, hacienda, control interno, concejo/consulta (`src/permisos.js`).
- **Importación** en dos pasos (leer → guardar) del *Anexo 1 – Matriz de seguimiento del PDM* y del reporte PIIP *Proyecto seguimiento actividades acumulado*; se conserva el archivo original con su SHA-256 y avisos (DANE distinto, mes ya cargado, archivo repetido).
- **Tableros**: avance por línea, por ODS, metas, y seguimiento PIIP por BPIN con lo obligado en el mes.
- **Proyectos**: registro manual, desde la hoja Proyectos del Anexo 1, o desde el **XML de la MGA** (ProjectSummary.xml: ficha, árbol de problemas con causas/efectos indirectos y productos; no se leen los documentos de los formuladores). Ficha con datos básicos, árbol de problemas, metas del PDM y seguimiento PIIP vinculados por BPIN, bitácora y estados. La Secretaría sectorial solo registra/edita lo de su dependencia y no viabiliza; cada cambio queda en la auditoría con valor anterior y nuevo.
- **Registro y actualización de proyectos** (módulo de la barra lateral): registrar desde la MGA o a mano y, por proyecto, el **nombre**, el **objetivo general**, los **objetivos específicos**, los **productos (metas)** con cantidad, unidad e indicador, al lado de cada producto la **meta del plan de desarrollo que homologa** (código de producto, texto, línea, programa e indicador; avisa si el código no coincide y sugiere las metas con el mismo código), y las **actividades**, cada una **repetida por fuente de financiación** con su valor definitivo de la vigencia, compromisos, obligaciones y pagos del último corte. Se actualiza solo con las cargas (presupuesto detallado, ejecución presupuestal, XML de la MGA) o a mano: crear, editar o quitar objetivos, productos, actividades y fuentes (no se puede quitar lo que tiene fuentes o ejecución). Cada cambio va a la auditoría con valor anterior y nuevo y reabre el visto bueno del registro (`src/actualizacion.js`).
- **Productos y actividades** (pestaña de la ficha): cada producto de la MGA es una meta (cantidad, unidad, objetivo específico) que se **homologa** con la meta del PDM y guarda su **transcripción** literal. Cada actividad tiene **fuentes de financiación** (fondo + elemento PEP) con **valor definitivo, obligaciones y pagos acumulados por mes**.
- **Ejecución presupuestal automática**: en «Cargar datos» se sube el reporte SAP Z080 (o equivalente por elemento PEP). Al guardarlo, las fuentes vinculadas a ese PEP + fondo se llenan solas con el corte del mes; los meses se pueden registrar a mano mientras tanto. El reporte también sugiere la transcripción (columna Meta Producto).
- **Actividad × fuente**: cada actividad se registra una vez por fuente de financiación (sirve para regionalizar), con **definitivo, compromisos, obligaciones y pagos** acumulados por mes.
- **Ejecución presupuestal, dos formatos**: (1) **por producto** (formato del municipio, con cruce SPI): llena cada producto por **BPIN + código de catálogo MGA** y da el valor definitivo del proyecto; (2) **por elemento PEP** (SAP Z080 de la gobernación): llena las actividades × fuente vinculadas a PEP + fondo.
- **Presupuesto detallado del proyecto** (formato FO-M1-P1-24): identifica el proyecto por BPIN, empareja cada actividad con la de la ficha (MGA) y crea un registro actividad × fuente por fila (la actividad se repite si cambia la fuente) con su **valor definitivo**, cuenta **CCPET**, unidad y cantidad; compromisos/obligaciones/pagos del mes se conservan. Lee solo hasta el subtotal (no lee firmas ni nombres). El CCPET llega al Plan de Acción.
- **Ejecución por proyecto × fuente** (hoja «Proyecto x Fuente» del cruce Z080 vs PIIP): cruza por BPIN y máscara de fondo y **prorratea compromisos, obligaciones y pagos** de cada fuente entre sus actividades según el **valor definitivo** de cada una (mayor residuo, la suma da exacta); quedan marcados «prorrateo». Si el BPIN no tiene ficha, el presupuesto detallado puede crearla.
- **Entidades separadas**: cada alcaldía o gobernación es un espacio aislado (usuarios, proyectos, PI, cargas). `npm run seed -- --entidades` crea localmente la Alcaldía de Guacarí y la Gobernación del Valle (sin datos; usuarios en `scripts/seed-demo.js`).
- **Formato del municipio**: PIIP en Excel o **CSV** (repara el BPIN dañado por Excel con el ProyectoId) que **crea o completa las fichas**; **egresos de inversión por rubro** (BPIN + producto + fuente: el definitivo va al proyecto por actividad × fuente y compromisos/obligaciones/pagos al seguimiento, repartido por el costo vigente PIIP de cada actividad); **PDT** (base de metas) con **homologación automática** producto ↔ meta y transcripción literal.
- **PI del banco**: cada proyecto recibe al crearse (a mano, desde el Anexo, el XML de la MGA o el presupuesto) un código propio consecutivo por municipio y año, `PI-AAAA-NNNN`, que no se reutiliza. El PI de SAP queda como «PI externo» de referencia.
- **Registro actividad × fuente = elemento del banco**: cada registro tiene un **código de elemento propio y permanente** (`<código PI o BP-BPIN>/<objetivo>/<producto>/<actividad>/<fuente>`), el **valor definitivo actualizado del proyecto** (del presupuesto detallado o editado a mano) y, como referencia, el **PEP de SAP**. El **seguimiento mensual** guarda compromisos, obligaciones y pagos.
- **Z080 (Sheet1) se vincula solo**: por BPIN + «Desc. PEP» (actividad, igual o la más parecida) + máscara del fondo (fuente) cada elemento PEP queda unido a su registro y carga el seguimiento real; donde llega lo real se retira el prorrateo de ese mes. Compromisos = **RPC ejecutado** (no CDP).
- **XML de la MGA después del presupuesto**: empareja actividades aunque cambie la redacción, las ubica en el producto de la MGA y fusiona duplicados conservando fuentes, códigos y seguimiento.
- **Roles formulador y viabilizador**: el formulador actualiza; el viabilizador marca **idóneo** el registro inicial y cada mes (o lo devuelve). Bandeja «Visto bueno» y pestaña en la ficha.
- **Matriz de indicadores actualizada**: Excel del Anexo 1 original con definitivo, compromisos, obligaciones y pagos por meta, solo con meses idóneos (Informes).
- **Contratación** (contratos por proyecto/actividad, enlace SECOP; NIT reservado para consulta) y **Plan de Acción** en el formato municipal de 53 columnas.
- **Banco en HTML** (Informes): un solo archivo autocontenido, sin servidor ni ingreso, con resumen, proyectos y su ficha (productos, actividades × fuente, definitivo, seguimiento, homologación) y metas del PDM. No incluye usuarios, bitácora ni datos personales.
  - **De consulta**: solo lectura.
  - **De formulador** (roles que editan proyectos): se edita sin conexión —datos básicos, homologación y transcripción, definitivo, compromisos/obligaciones/pagos del mes elegido y fuentes nuevas por actividad—; lo editado queda en el navegador del equipo y se descarga como **archivo de cambios (.json)**. En **Cargar datos → Cambios del archivo HTML** se ve una vista previa (valor al generar el archivo, valor de hoy en el banco y nuevo; marca lo que cambió en el banco mientras tanto) y al guardar se aplica con los permisos de quien lo sube, queda en la auditoría con origen «archivo-html» y el visto bueno vuelve a pendiente (`src/exportar.js`, `src/cambiosHtml.js`).
- **Plan de Desarrollo Departamental** (gobernación): en «Cargar datos → Plan de desarrollo» se acepta el Excel del PDD con la hoja **Catálogo MP** (metas de producto: redacción final, código MP, línea, programa, meta de resultado, producto MGA, indicador, cantidad, dependencia) y **DATA** (sector, ODS e inversión 2024–2027 por LLAVE). Queda como plan vigente de la entidad y homologa los productos por código del catálogo MGA; si dos metas comparten producto, desempata por la dependencia del proyecto (`src/pdd.js`). Como el plan departamental no trae ejecución, el **Inicio**, el avance financiero por línea y la pestaña **Metas del plan** de la ficha toman del banco la ejecución de los productos homologados (último corte: SAP Z080, presupuesto o registro manual), indicando si el mes tiene visto bueno.
- **Cuatrienio (varias vigencias)**: selector de **vigencia 2024–2027** junto a la entidad (se recuerda por entidad). Cada registro actividad × fuente tiene un **valor definitivo por vigencia** (tabla `fuente_definitivo`; las cargas lo guardan en la vigencia de su corte y el registro manual en la vigencia elegida) y el seguimiento mensual ya era por vigencia. Inicio, plan de desarrollo (programación e inversión de esa vigencia), ficha, matriz, Plan de Acción y HTML usan la vigencia elegida. Los datos anteriores pasaron a la vigencia de su seguimiento (`src/vigencias.js`).
- **Gobernaciones**: se pueden crear entidades con código DANE de 2 dígitos.
- **Barra lateral** igual al prototipo: Inicio, Formulación IA, Proyectos, Plan de desarrollo, Fuentes, Seguimiento, Contratación (en construcción), Informes (CSV), Cargar datos y, para administradores, Historial, Usuarios y Auditoría.
- **Bitácora de auditoría** de solo inserción (triggers impiden modificarla).

## Reglas de lectura compartidas con el prototipo

`src/core/core.cjs` es una **copia generada** del bloque `/*CORE-START*/…/*CORE-END*/` del prototipo.
Si cambia el prototipo, ejecute `npm run sync-core`; una prueba falla si quedan desincronizados.

## Datos reales

`data/`, los `.xlsx` y `demo/` están en `.gitignore`. **No suba archivos reales de municipios al repositorio.**
Los archivos de `demo/` son ficticios y se generan con `npm run demo-files`.
