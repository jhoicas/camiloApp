# Banco de Proyectos — Plataforma multi-municipio (SaaS)

**Documento de arquitectura y plan · versión 0.1 (borrador para aprobación)**
Fecha: 26 de noviembre de 2026

> Este documento describe cómo pasar del prototipo `banco-proyectos.html` (artefacto privado de una sola página) a un producto alojado y vendible a municipios colombianos. Las referencias normativas son orientativas: **deben ser validadas por un abogado** antes de firmar contratos con entidades.

---

## 1. Objetivo y alcance

Ofrecer a cada municipio un **Banco de Programas y Proyectos** en la nube, con:

- Cuentas de usuario por funcionario, roles y permisos.
- Aislamiento total de los datos de cada municipio (un *tenant* por municipio).
- Importación de los formatos oficiales que el municipio ya produce (Anexo 1 – Matriz de seguimiento del PDM, export PIIP «Proyecto seguimiento actividades acumulado», ejecución presupuestal del sistema financiero/SAP, MGA).
- Bitácora de auditoría, copias de respaldo y cumplimiento de la Ley 1581 de 2012 y de la Política de Gobierno Digital.

**Fuera de alcance de la v1:** firma digital, integración en línea con PIIP/SUIFP/SECOP (solo enlaces e importación de archivos), app móvil nativa.

**Principio no negociable:** la plataforma **nunca inventa cifras municipales**. Todo valor mostrado proviene de un archivo importado o de un registro hecho por un usuario, con trazabilidad (quién, cuándo, desde qué archivo).

---

## 2. Módulos (heredados del prototipo)

| # | Módulo | v1 (MVP) | Fuente de datos |
|---|---|---|---|
| 1 | Inicio / tablero | ✔ | Calculado de imports |
| 2 | **Plan de desarrollo** (metas, líneas, ODS) | ✔ **primer módulo** | Anexo 1 – Matriz de seguimiento del PDM |
| 3 | **Seguimiento PIIP por BPIN** | ✔ **primer módulo** | Export PIIP «Proyecto seguimiento actividades acumulado» |
| 4 | Proyectos (ficha + árbol de problemas) | v1.1 | Captura + import MGA |
| 5 | Ejecución presupuestal | v1.1 | Export sistema financiero / SAP |
| 6 | Fuentes de financiación | v1.1 | Captura |
| 7 | Contratación (enlace SECOP) | v1.2 | Enlaces / import |
| 8 | Formulación IA (enlace AuroraApp + import MGA PDF/Excel) | v1.2 | IA con revisión humana obligatoria |
| 9 | Informes (Plan de Acción, Plan Indicativo, seguimiento, ODS) | v1.1 (CSV/Excel) | Calculado |

Las reglas de lectura ya probadas en el prototipo (`parseAnexo`, `metaCalc`, `resumenLineas`, `resumenODS`, `readPiip`, `piipByBpin`, `parseEjecucion`, bloque `/*CORE-START*/`) se **reutilizan sin reescribir** como un paquete compartido (`src/core/`), que corre en el servidor y puede correr en el navegador para vista previa.

---

## 3. Stack tecnológico

| Capa | Elección | Por qué |
|---|---|---|
| Lenguaje | **JavaScript/TypeScript sobre Node.js (LTS)** | El núcleo de parsers del prototipo ya está en JS; un solo lenguaje de punta a punta. |
| Servidor web | **Fastify** | Ligero, rápido, validación de esquemas integrada. |
| Base de datos | **PostgreSQL 16+** en producción, con *Row-Level Security*. El esqueleto local usa **SQLite integrado en Node** (`node:sqlite`) para arrancar sin instalar nada. | Postgres: estándar, económico, RLS para aislamiento por municipio. |
| Lectura de Excel | **SheetJS (xlsx)** (misma librería del prototipo; se usa la distribución oficial de cdn.sheetjs.com) | Compatibilidad con lo ya probado. |
| Interfaz | HTML + JS sin framework pesado en la v1 (se reutiliza el estilo del prototipo); migrable a un framework si crece. | Entrega rápida, fácil de mantener. |
| Autenticación | Sesiones en servidor (cookie `HttpOnly`, `Secure`, `SameSite=Lax`), contraseñas con **scrypt**, 2FA TOTP para administradores (v1.1). Opción futura: SSO con cuentas institucionales (Google Workspace / Microsoft 365) vía OIDC. | Sin dependencias externas para el MVP. |
| Archivos | Almacenamiento de objetos (S3 o compatible) con cifrado en reposo. Local: carpeta `data/uploads/`. | |
| IA (Formulación) | API de un proveedor de IA vía servidor (nunca desde el navegador), con registro de qué se envió. Solo datos de proyecto, **no datos personales**. | Control y trazabilidad. |

---

## 4. Alojamiento (hosting)

**Recomendación:** nube pública con contrato empresarial, región en **EE. UU.** (país con nivel adecuado de protección según la Circular Externa 005 de 2017 de la SIC) o en un país de la misma lista; alternativa: proveedor de nube con centro de datos en Colombia si un cliente lo exige.

- **Producción:** 1 servidor de aplicación administrado (contenedor) + PostgreSQL administrado con réplica y respaldo automático + almacenamiento de objetos cifrado.
- **Ambientes:** `desarrollo` (local), `pruebas` (datos ficticios) y `producción`.
- **Dominio:** `app.<dominio-del-producto>.co`, cada municipio entra por `app.../m/<codigo-dane>` o subdominio `guacari.<dominio>.co`.
- **TLS** obligatorio (HTTPS), cabeceras de seguridad (HSTS, CSP), WAF básico del proveedor.
- **Compra pública:** verificar si el municipio puede adquirir vía Tienda Virtual del Estado Colombiano (Colombia Compra Eficiente) o contratación directa / mínima cuantía según su manual de contratación.

Costo estimado de infraestructura para los primeros 10–20 municipios: un solo despliegue compartido (multi-tenant) — se dimensiona en el documento de precios.

---

## 5. Modelo de datos multi-tenant (un tenant por municipio)

**Estrategia:** base de datos compartida, **columna `tenant_id` en cada tabla** de negocio + Row-Level Security en Postgres. Cada petición fija el tenant en la sesión de la BD (`SET app.tenant_id = ...`) y las políticas RLS impiden leer o escribir filas de otro municipio, aunque haya un error en el código.

```
tenants            (id, codigo_dane, nombre, departamento, categoria_ley617,
                    estado, plan_comercial, creado_en)
users              (id, tenant_id, email, nombre, cargo, dependencia,
                    password_hash, mfa_secret, activo, ultimo_acceso)
roles              (codigo, nombre)                      -- catálogo fijo
user_roles         (user_id, tenant_id, rol_codigo, dependencia?)
sessions           (id, user_id, tenant_id, expira_en, ip, user_agent)

imports            (id, tenant_id, tipo, archivo_nombre, archivo_sha256,
                    filas, advertencias, importado_por, importado_en, estado)
pdm_metas          (id, tenant_id, import_id, linea, sector, programa,
                    codigo_meta, meta, indicador, linea_base, meta_cuatrienio,
                    avance_* , ods, dependencia, ...)        -- campos de parseAnexo
piip_actividades   (id, tenant_id, import_id, bpin, proyecto, producto,
                    actividad, periodo, valores ...)         -- campos de readPiip
proyectos          (id, tenant_id, bpin, nombre, dependencia, estado, ...)  -- v1.1
arbol_problemas    (id, tenant_id, proyecto_id, tipo [problema|causa|efecto],
                    padre_id, texto)                         -- v1.1
ejecucion_pptal    (id, tenant_id, import_id, rubro, fuente, bpin, ...) -- v1.1

audit_log          (id, tenant_id, user_id, accion, entidad, entidad_id,
                    detalle_json, ip, creado_en)             -- solo inserción
consentimientos    (id, tenant_id, user_id, version_politica, aceptado_en, ip)
```

Reglas:

- Cada importación es **inmutable y versionada**: se guarda el archivo original (hash SHA-256), quién lo subió y cuándo; los datos derivados apuntan a `import_id`. Se puede ver «el PDM según el corte de septiembre».
- La plataforma tiene un **súper-administrador del proveedor** (fuera de los tenants) que crea municipios; su acceso a datos de un tenant queda registrado en la bitácora y requiere autorización del municipio (soporte).

---

## 6. Roles y permisos

| Rol | Quién | Puede |
|---|---|---|
| **Administrador del municipio** | Jefe de Planeación o delegado | Crear/inactivar usuarios y asignar roles en su municipio; todo lo de Planeación. |
| **Planeación** | Secretaría de Planeación | Importar Anexo 1, PIIP, MGA; editar proyectos y árbol de problemas; generar todos los informes; viabilizar proyectos. |
| **Formulador** | Profesional que mantiene la plataforma al día | Cargar archivos (Anexo 1, PIIP, ejecución presupuestal, MGA) y hacer cambios manuales en cualquier proyecto: ficha, productos, actividades × fuente, valores mensuales, contratos. No da visto bueno. |
| **Viabilizador** | Revisor del banco | Da el **visto bueno «idóneo»** (o devuelve con observación) al registro inicial de cada proyecto y a la ejecución de cada mes; cambia el estado a Viabilizado/Aprobado. No edita datos ni aprueba cambios propios; si algo cambia después, vuelve a quedar pendiente. |
| **Secretaría sectorial** | Educación, Salud, Gobierno, Infraestructura, etc. | Ver todo el PDM; **editar solo proyectos y reportes de avance de su dependencia**; formular proyectos. |
| **Hacienda** | Secretaría de Hacienda / presupuesto | Importar ejecución presupuestal (SAP/sistema financiero); editar fuentes de financiación; ver todo. |
| **Control interno** | Oficina de Control Interno | **Solo lectura total**, incluida la bitácora de auditoría y el historial de importaciones. |
| **Concejo / consulta** | Concejales, veedurías, ciudadanía invitada | Solo lectura de tableros e informes consolidados; sin datos personales ni bitácora. |

Implementación: permisos por acción (`pdm.importar`, `piip.importar`, `proyecto.editar`, `usuarios.administrar`, `auditoria.ver`, …) mapeados a roles; un usuario puede tener varios roles. Las secretarías quedan restringidas por `dependencia`.

---

## 7. Inicio de sesión y seguridad

- Usuario = correo institucional; contraseña mínima de 12 caracteres; hash **scrypt**; bloqueo temporal tras 5 intentos fallidos.
- Sesión con cookie `HttpOnly` + `Secure`, expiración por inactividad (30 min) y absoluta (12 h); protección CSRF.
- 2FA (TOTP) obligatorio para Administrador y Hacienda (v1.1).
- Recuperación de contraseña por correo con token de un solo uso (15 min).
- Cifrado en tránsito (TLS 1.2+) y en reposo (disco y respaldos del proveedor).
- Principio de mínimo privilegio; revisión trimestral de usuarios activos por el administrador del municipio.

---

## 8. Bitácora de auditoría

- Tabla `audit_log` **solo inserción** (sin UPDATE ni DELETE para el usuario de la aplicación; en Postgres se refuerza con permisos y *trigger*).
- Se registra: inicio/cierre de sesión, intentos fallidos, creación/cambio de usuarios y roles, cada importación (archivo, hash, filas, advertencias), cada edición (valor anterior → nuevo), exportación de informes y accesos de soporte del proveedor.
- Consulta y exportación para Control Interno; retención mínima de **5 años** (ajustable según tablas de retención documental del municipio, Ley 594 de 2000).

---

## 9. Copias de respaldo y continuidad

- Respaldo automático diario de la BD con recuperación a un punto en el tiempo (7–35 días) + copia semanal cifrada en otra región/cuenta, retenida 12 meses.
- Archivos importados versionados en almacenamiento de objetos con bloqueo contra borrado accidental.
- **Prueba de restauración trimestral** documentada.
- Objetivos: RPO ≤ 24 h (≤ 5 min con PITR), RTO ≤ 8 h.
- **Exportación completa por municipio** (Excel/CSV + archivos originales) a solicitud y al terminar el contrato: el municipio es dueño de sus datos; tras la entrega se eliminan en un plazo pactado (p. ej., 30 días) con acta.

---

## 10. Protección de datos personales — Ley 1581 de 2012

| Tema | Cómo lo cumple la plataforma |
|---|---|
| Roles legales | El **municipio es Responsable** del tratamiento; el proveedor es **Encargado** (Decreto 1377 de 2013, compilado en el Decreto 1074 de 2015). Se firma **contrato de transmisión de datos** con el municipio. |
| Datos tratados | Mínimos: nombre, correo, cargo y dependencia de funcionarios; nombres de contratistas o responsables que aparezcan en los archivos importados. No se tratan datos sensibles ni de niños en la v1. |
| Finalidad | Única: gestión del banco de proyectos y seguimiento del plan de desarrollo. Prohibido usarlos para otros fines (incluido entrenar modelos de IA). |
| Autorización / aviso | Aviso de privacidad y aceptación de la política al primer ingreso (tabla `consentimientos`, con versión). |
| Derechos (conocer, actualizar, rectificar, suprimir) | El administrador del municipio atiende solicitudes desde la plataforma; el proveedor apoya dentro de los plazos legales (consultas 10 días hábiles, reclamos 15 días hábiles). |
| Seguridad | Secciones 7–9 de este documento. |
| Transferencia internacional | Alojamiento en país con nivel adecuado (Circular SIC 005 de 2017) o con cláusulas contractuales; se informa en el contrato. |
| Incidentes | Procedimiento de respuesta; aviso al municipio en ≤ 24 h para que reporte a la SIC. |
| Política de tratamiento | El proveedor publica su política como encargado; el municipio conserva la suya. Revisar obligación de inscripción en el **RNBD** de la SIC según el tamaño de la empresa proveedora. |

Datos públicos (metas, presupuestos, proyectos) son información pública según la **Ley 1712 de 2014 (Transparencia)**; el rol «Concejo / consulta» y los tableros públicos (futuro) facilitan su publicación.

---

## 11. Gobierno Digital y lineamientos MinTIC

- **Política de Gobierno Digital (Decreto 767 de 2022)**: la plataforma apoya los habilitadores de seguridad y privacidad, arquitectura y servicios ciudadanos digitales; aporta a la toma de decisiones basada en datos.
- **Modelo de Seguridad y Privacidad de la Información (MSPI) — Resolución 500 de 2021 de MinTIC**: se entrega al municipio un anexo con los controles aplicados (gestión de accesos, bitácoras, respaldos, cifrado, gestión de incidentes) alineados con ISO/IEC 27001.
- **Accesibilidad y transparencia web — Resolución 1519 de 2020 de MinTIC**: interfaz con criterios WCAG 2.1 AA (contraste, teclado, etiquetas), formatos abiertos para descarga (CSV/Excel).
- **Datos abiertos**: exportaciones en formatos reutilizables, compatibles con publicación en datos.gov.co.
- **Interoperabilidad** (futuro): servicios de intercambio compatibles con el marco de interoperabilidad del Estado (X-ROAD / Servicios Ciudadanos Digitales).

---

## 12. Plan de trabajo

| Fase | Entregable | Duración estimada |
|---|---|---|
| 0. Esqueleto (este repositorio) | Crear municipios, login, roles, bitácora, import Anexo 1 + PIIP con un municipio demo ficticio | hecho en esta sesión |
| 1. MVP piloto | Postgres + RLS, despliegue en pruebas, tableros PDM/PIIP, informes CSV, 2FA admin, política de datos | 4–6 semanas |
| 2. Piloto con 1 municipio | Guacarí u otro municipio piloto con convenio y contrato de transmisión de datos; ajustes | 2–3 meses |
| 3. Comercial | Proyectos + árbol de problemas, ejecución presupuestal, contratación, IA; panel del proveedor; facturación | 3–4 meses |
| 4. Escala | SSO institucional, tablero público ciudadano, interoperabilidad | continuo |

**Riesgos principales:** cambios de formato de PIIP/Anexo 1 por parte de DNP (mitigación: parsers versionados con pruebas por versión de formato); ciclos de contratación pública lentos (mitigación: piloto gratuito o a bajo costo, venta antes de diciembre para incluir en presupuesto); dependencia de una sola persona técnica (mitigación: documentación y pruebas automáticas).

---

## 13. Formatos de importación: estado

| Formato | Estado en el esqueleto | Notas |
|---|---|---|
| Anexo 1 – Matriz de seguimiento del PDM | ✔ importa (reglas `parseAnexo` del prototipo) | Probado con el Anexo 1 real de Guacarí *en local, sin copiarlo al proyecto*: 141 metas, 4 líneas, 76 proyectos, 58 fuentes. |
| PIIP – Proyecto seguimiento actividades acumulado | ✔ importa (`readPiip` / `piipByBpin`) | Probado con un reporte real en local: 79 BPIN, 317 actividades. |
| Ejecución presupuestal SAP / sistema financiero | regla lista (`parseEjecucion`), falta pantalla | v1.1 |
| **Reporte Plan de Acción por actividades** (formato con 53 columnas: línea, sector y programa del manual programático, producto MGA, indicador, meta, proyecto, estado SUIFP, BPIN, valor, actividades previa/ejecución/cierre, cantidad, entregable, requiere contrato, CCPET, CPC, programación **física y financiera de enero a diciembre**, monto total en miles de pesos, fuente, dependencia responsable) | nuevo parser por escribir | Recibido de ejemplo (Plan de Acción 2025). Permitiría generar y hacer seguimiento al Plan de Acción mensual por actividad. Siguiente importador recomendado. |

---

## 14. Decisiones pendientes para el usuario

1. Proveedor de nube y región (recomendado: región EE. UU. de un proveedor grande, con contrato empresarial).
2. Nombre comercial y dominio.
3. Forma jurídica del proveedor (persona natural / SAS) — impacta facturación electrónica, RNBD y contratación con el Estado.
4. Municipio piloto y condiciones del piloto.
