# Contratación con IA: cerebro general, manual de cada entidad y venta por módulos

**Versión 0.1 · diciembre de 2026 · diseño para iniciar; se ajusta con datos reales**

Complementa `03-alineacion-dnp.md` §5 (reglas de contratación), `04-dimensionamiento.md` y `05-costos-construccion-y-venta.md`.

---

## 1. Un solo cerebro, no uno por entidad

No se construye un cerebro por cliente. Hay **un cerebro general** que se construye una vez y una **gaveta por entidad** que se llena sola.

| Capa | Qué contiene | Quién la alimenta | Visible para |
|---|---|---|---|
| **Cerebro general** | Ley 80/1993, Ley 1150/2007, Decreto 1082/2015, Ley 2022/2020 y Documentos Tipo; plantillas propias (necesidad, análisis del sector, estudio de mercado, estudio previo); contratos de SECOP II de todo el país | Nosotros, una vez, y actualización mensual de SECOP | Todas las entidades |
| **Gaveta de la entidad** | Manual de contratación, resolución de delegación, formatos propios, contratos y estudios anteriores | La entidad, al subir documentos | Solo esa entidad |
| **Aprobados** | Estudios que un abogado de la entidad aprobó | Automático al aprobar | Solo esa entidad |

**Técnico:** una sola base de búsqueda por significado en la misma PostgreSQL de la migración (por ejemplo, la extensión pgvector). Cada fragmento lleva `tenant_id`; `NULL` = general. Toda consulta filtra `tenant_id IS NULL OR tenant_id = :entidad`. Un desarrollo y un costo, sean 10 o 1.000 entidades.

## 2. El manual de contratación: lo único que pedimos a cada entidad

Toda entidad estatal debe tener manual de contratación (Decreto 1082/2015). En la implementación se piden: **manual vigente, resolución de delegación y formatos propios**.

1. El sistema extrae una **ficha de reglas**: quién aprueba según monto (delegaciones, ordenador del gasto), comités de contratación y evaluadores, plazos internos, orden de pasos, formatos y lista de requisitos por modalidad.
2. El jefe de contratación **confirma la ficha** antes de usarla (no se confía a ciegas en la extracción).
3. Cada versión del manual queda guardada con su vigencia; cada contrato registra con qué versión se preparó.

**Orden de prioridad de la IA:** ley y decretos → Documentos Tipo → manual de la entidad → contratos anteriores de la entidad → precios y ejemplos de SECOP. Si el manual contradice la norma, prevalece la norma y el sistema lo señala.

## 3. Flujo del módulo

**El contrato nace del proyecto y guarda su lógica.** Todo proceso se crea desde un proyecto registrado y queda amarrado a su cadena: proyecto → objetivo → producto (meta) → actividad → fuente (elemento PEP) → línea del PAA → contrato.

- El valor del contrato no puede superar el saldo disponible de la actividad y la fuente (definitivo menos lo ya comprometido); si usa varias, se reparte por elemento PEP.
- El objeto y las obligaciones se proponen a partir del producto y la actividad, para que lo contratado sirva a la meta.
- Los compromisos, obligaciones y pagos del contrato alimentan la ejecución por actividad y, con ella, el avance físico del producto y el comparativo con PIIP.
- Si el proyecto cambia (por ejemplo, una adición), el sistema avisa qué contratos quedan afectados.


1. Necesidad: parte del proyecto registrado y del PAA; propone objeto del contrato y código del clasificador de bienes y servicios.
2. Análisis del sector y estudio de mercado: precios de contratos similares (mismo código, tipo, categoría de municipio, año), cada cifra con el contrato de origen citado.
3. Estudio previo y borrador de pliego sobre el Documento Tipo aplicable y el formato de la entidad.
4. Revisión y firma humana: la IA prepara borradores, no decide.

**Reglas:** citas obligatorias en cada precio o cláusula; quitar cédulas y datos personales de contratistas antes de indexar (Ley 1581/2012); tope de consumo de IA por entidad.

**Primera fase:** prestación de servicios, suministro y obra pública. Luego consultoría e interventoría.

## 4. Datos de SECOP

- **Datos estructurados** (objeto, valor, tipo, modalidad, código del clasificador, entidad, fechas, enlace al proceso): conjunto abierto *SECOP II – Contratos Electrónicos* (`jbjy-vk9h`) en datos.gov.co. Descarga masiva por API, sin clave. Script: `scripts/secop-descargar.js`, que deja `SECOP/<departamento>/<año>/<tipo de contrato>.csv`:

  ```
  node scripts/secop-descargar.js --departamento "Valle del Cauca" --desde 2023 --hasta 2025
  ```

  Un token gratuito de datos.gov.co en `SOCRATA_TOKEN` acelera descargas grandes. Validar los nombres de columnas con la primera descarga real.
- **Documentos (PDF de estudios previos, pliegos):** no están en los datos abiertos; están en la página de cada proceso. No automatizar la descarga masiva desde el portal de SECOP. Escoger 30–50 contratos modelo por tipo, bajarlos a mano y sumar los que entreguen las entidades.

## 5. Venta por módulos (arriendo mensual)

| Módulo | Estado |
|---|---|
| Base: plan de desarrollo, registro y actualización de proyectos, documentos, concepto favorable | Hecho |
| Ejecución vs PIIP | Hecho |
| Seguimiento (metas, plan de acción, plan indicativo) | Siguiente |
| Tablero CUIPO + PIIP + SisPT | Pendiente |
| Contratación con IA | Pendiente (este documento) |
| Tablero para Concejo y ciudadanía | Pendiente |

Propuesta para validar: base ≈ $5 M/mes; con módulos hasta $7–10 M/mes. Argumento: reemplaza trabajo de 1–2 contratistas que consolidan reportes, reduce diferencias entre lo ejecutado y lo rendido, y acorta la preparación de estudios previos con precios soportados. Un año a $7–10 M/mes supera la mínima cuantía: confirmar modalidad con abogado de contratación (no fraccionar).
