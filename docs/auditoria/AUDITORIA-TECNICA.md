# Auditoría técnica (2026-12-13)

Next 16 + TS estricto + PGlite (demo/pruebas) y Postgres/Supabase (producción). Reglas de negocio en lib/ puras y con pruebas (1960 pruebas). tsc limpio. Riesgo: estado global en memoria de la demo y de los conectores simulados; no escala a serverless (ver docs de demo). Sin auditoría de rendimiento ni de accesibilidad automatizada en esta sesión (no medido).
