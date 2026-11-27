# Banco de Proyectos — Borrador de precios y paquetes

**Versión 0.1 · hipótesis para validar con 3–5 municipios antes de publicar**

> Todos los valores son **propuestas comerciales del proveedor**, no cifras de ningún municipio. Deben ajustarse tras conversar con jefes de planeación y revisar los presupuestos de software de los municipios objetivo. Valores en pesos colombianos (COP), anuales, antes de impuestos.

---

## 1. Base: categoría municipal

La tarifa se escala según la **categoría del municipio** (Ley 617 de 2000, modificada por la Ley 1551 de 2012), porque refleja tamaño de población, ingresos corrientes de libre destinación y número de dependencias/usuarios. La gran mayoría de municipios del país está en 5ª y 6ª categoría, así que ese tramo debe ser asequible: es el volumen del negocio.

| Tramo | Categorías | Usuarios incluidos | Suscripción anual **Esencial** | **Profesional** | **Integral** |
|---|---|---|---|---|---|
| A | 6ª | 15 | $14.000.000 | $22.000.000 | $32.000.000 |
| B | 5ª y 4ª | 25 | $20.000.000 | $32.000.000 | $45.000.000 |
| C | 3ª y 2ª | 50 | $32.000.000 | $50.000.000 | $70.000.000 |
| D | 1ª | 100 | $48.000.000 | $75.000.000 | $105.000.000 |
| E | Especial / distritos / gobernaciones | a convenir | cotización | cotización | cotización |

Usuarios adicionales: paquetes de 10 por $1.500.000/año. Usuarios del rol **Concejo / consulta**: ilimitados y sin costo (favorece la transparencia y la venta).

---

## 2. Qué incluye cada paquete

| Funcionalidad | Esencial | Profesional | Integral |
|---|:-:|:-:|:-:|
| Plan de desarrollo (import Anexo 1, metas, líneas, ODS) | ✔ | ✔ | ✔ |
| Seguimiento PIIP por BPIN (import mensual) | ✔ | ✔ | ✔ |
| Informes CSV/Excel: Plan de Acción, Plan Indicativo, seguimiento, ODS | ✔ | ✔ | ✔ |
| Roles, bitácora de auditoría, respaldos diarios | ✔ | ✔ | ✔ |
| Proyectos: ficha + árbol de problemas, import MGA | — | ✔ | ✔ |
| Ejecución presupuestal (import sistema financiero / SAP) | — | ✔ | ✔ |
| Fuentes de financiación y contratación (enlace SECOP) | — | ✔ | ✔ |
| Formulación asistida con IA (con revisión humana) | — | — | ✔ |
| Inicio de sesión institucional (Google / Microsoft) y 2FA para todos | — | — | ✔ |
| Tablero público ciudadano | — | — | ✔ |
| Soporte | Correo, 2 días hábiles | Correo + chat, 1 día hábil | Prioritario, 4 h hábiles + gestor asignado |
| Capacitaciones incluidas por año | 1 (virtual) | 2 (virtual) | 4 (1 presencial) |

---

## 3. Cobros únicos

| Concepto | Valor sugerido |
|---|---|
| Implementación y carga inicial (PDM vigente + último corte PIIP + configuración de usuarios) | 20 % de la suscripción del primer año (mínimo $3.000.000) |
| Migración de históricos (cuatrienios anteriores) | por cotización |
| Capacitación presencial adicional | $1.800.000 por jornada + viáticos |

---

## 4. Estrategia de entrada

- **Piloto**: 3 meses a costo de implementación solamente para 1–3 municipios, a cambio de caso de éxito y retroalimentación.
- **Descuento por contrato plurianual** (sujeto a vigencias futuras): 10 % por 2 años.
- **Paquete subregional**: 5+ municipios del mismo departamento o asociación de municipios → 15 % de descuento y un tablero consolidado para la gobernación/asociación.
- **Calendario**: vender en el segundo semestre para entrar al presupuesto de la vigencia siguiente; renovar antes de la Ley de Garantías en años electorales.

---

## 5. Costos aproximados del proveedor (para validar el margen)

| Concepto | Estimación mensual |
|---|---|
| Infraestructura compartida (app + Postgres administrado + respaldos + almacenamiento), primeros 20 municipios | USD 150–400 |
| Dominio, correo transaccional, monitoreo | USD 30–60 |
| Consumo de IA (solo plan Integral) | variable; poner un tope de uso por municipio |
| Soporte y desarrollo | el costo principal: personas |

Con 10 municipios de tramo A en Esencial (~$140 millones/año) se cubre infraestructura y una persona de soporte/desarrollo; el margen aparece desde el tramo B o con paquetes Profesional.

---

## 6. Pendiente de validar

1. Disposición a pagar: preguntar a 3–5 jefes de planeación cuánto pagan hoy por software similar o consultorías de seguimiento al PDM.
2. Tratamiento tributario (IVA, retenciones, facturación electrónica): **consultar con contador** — algunos servicios de computación en la nube tienen tratamiento especial de IVA en el Estatuto Tributario.
3. Modalidad de contratación más común en el municipio objetivo (mínima cuantía, contratación directa, Tienda Virtual del Estado).
