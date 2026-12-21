# Cine Teatro Colón · Baradero — la sala nueva en 3D (concepto)

Concepto de diseño: recorré en 3D la sala de cine nueva (inaugurada el 16/12/2026),
tocá cualquier butaca y mirá la pantalla desde ese lugar, con la función andando.
Las entradas son generales (la butaca se elige al llegar), así que el botón
"Sacar entrada" lleva a la página oficial: https://www.cinecolon.com.ar
**No es un sistema de venta oficial.**

- Sala hecha según la foto oficial del Instagram @cineteatrocolon.baradero:
  gradas tipo estadio, butacas reclinables negras con posavasos, cortinado rojo,
  apliques dorados, paneles de luz en el techo y cabina de proyección.
- Vista desde cada butaca: puntaje de vista, distancia, cuánto ocupa la pantalla,
  cambiar de butaca con flechas, reclinar y "función" (luces que bajan, cuenta 3-2-1).
- Mapa de vista y botón "Mejor vista".
- La cartelera está escrita a mano en `source/main.js` (`CARTELERA`): cambiarla ahí.

## Compilar

```bash
cd source
npm i three postprocessing n8ao gsap esbuild
node build.mjs   # genera ../index.html
```

## Créditos

- [three.js](https://threejs.org/), [postprocessing](https://github.com/pmndrs/postprocessing),
  [N8AO](https://github.com/N8python/n8ao), [GSAP](https://gsap.com/).
- Fuente Inter (Google Fonts, licencia OFL).
- La imagen de la pantalla se dibuja con código (no usa imágenes de películas).

## Voz guía

Las frases están grabadas en `voz/` (voz neuronal es-US-AlonsoNeural, generadas con edge-tts). Si se cambia un texto en `main.js`, hay que volver a grabar ese mp3.
