---
tags: [mnemo, decision]
numero: "0015"
estado: aceptada
fecha: 2026-10-23
---

# 0015 · TypeScript nativo de Node, `tsc` solo para chequear y Vitest para tests

**Estado:** aceptada · **Fecha:** 2026-10-23

## Contexto
Para correr TypeScript en Node lo habitual era compilar o usar `tsx`. Node 24 ya ejecuta `.ts` directamente, sin advertencias, si el código usa solo sintaxis "borrable" (sin `enum` ni `namespace`).

## Decisión
- El servidor y la CLI corren con `node src/archivo.ts`, sin paso de compilación.
- `tsc --noEmit` (TypeScript 7) solo chequea tipos: `npm run typecheck`. El `tsconfig` usa `erasableSyntaxOnly` para que no se cuele sintaxis que Node no soporta.
- Los imports llevan extensión `.ts` (`allowImportingTsExtensions` y `rewriteRelativeImportExtensions`, por si algún día hace falta compilar).
- Tests con Vitest: `npm test`.

## Consecuencias
- Una dependencia menos (`tsx`) y nada que compilar para correr.
- No se pueden usar `enum` ni propiedades de parámetro en constructores; se usan uniones de strings.
- La interfaz web (etapa 2) sí pasa por Vite, que compila por su cuenta.

## Alternativas descartadas
`tsx` (funciona, pero ya no hace falta); compilar con `tsc` a `dist/` (paso extra sin beneficio en desarrollo).
