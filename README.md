# Cine Teatro Colón · Baradero — butacas en 3D (concepto)

Concepto de diseño: elegí tu butaca en una sala 3D, mirá la vista real desde tu
lugar y obtené una entrada de demostración. **No es un sistema de venta
oficial**: la sala, las funciones y los precios son de ejemplo.

- `index.html` + `assets/`: la página lista para publicar (sitio estático).
- `source/`: código fuente (`main.js`, `index.html`, `build.mjs`).

## Compilar

```bash
cd source
npm i three postprocessing n8ao gsap esbuild
node build.mjs   # genera ../index.html
```

## Créditos

- [three.js](https://threejs.org/), [postprocessing](https://github.com/pmndrs/postprocessing),
  [N8AO](https://github.com/N8python/n8ao), [GSAP](https://gsap.com/).
- Modelos animados `Michelle.glb` y `Xbot.glb` de los ejemplos de three.js
  (animaciones de Mixamo), comprimidos con glTF-Transform.
- Fuentes Instrument Serif e Inter (Google Fonts, licencia OFL).
